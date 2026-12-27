/**
 * The digest sweep against the real queue table: which ids end up in the email, and that
 * one recipient's throw costs that recipient only.
 */
import { jest } from '@jest/globals';
import { AsyncNotificationKind, BatchedPayloadKind, ok } from '@packages/contracts';
import type { NotificationPayload, NotificationService } from '@packages/notifications';
import type { AwilixContainer } from 'awilix';
import type { Knex } from 'knex';
import { randomUUID } from 'node:crypto';

import type { Config as WorkerConfig } from '../config.js';
import { createWorkerContainer } from '../container.js';
import type { AppCradle } from '../generated/ioc-composed.js';
import type { AlbumActivity } from '../tasks/schedule/batchNotification/batchedPayloads/albumActivity.js';
import { build__AlbumActivity } from '../tasks/schedule/batchNotification/batchedPayloads/albumActivity.js';
import { build__CommentActivity } from '../tasks/schedule/batchNotification/batchedPayloads/commentActivity.js';
import { build__ReactionActivity } from '../tasks/schedule/batchNotification/batchedPayloads/reactionActivity.js';
import { build__ClaimDigestBatch } from '../tasks/schedule/batchNotification/claimDigestBatch.js';
import { build__NotificationBatcher } from '../tasks/schedule/batchNotification/notificationBatcher.js';
import { build__SendBatchNotification } from '../tasks/schedule/batchNotification/sendBatchNotification.js';
import { build__HandleNotificationOutcomes } from '../tasks/schedule/handleNotificationOutcomes.js';
import { ensureTestViewerUsers } from './ensureTestViewerUsers';
import { resetIntegrationTestDb } from './resetDb';
import { TEST_VIEWER_1_ID, TEST_VIEWER_A_ID, TEST_VIEWER_B_ID } from './testViewerIds';

describe('activity digest sweep (integration)', () => {
  let container: AwilixContainer<AppCradle>;
  let database: Knex;

  beforeAll(async () => {
    container = createWorkerContainer();
    database = container.resolve('database');
    await ensureTestViewerUsers(database);
  });

  afterEach(async () => {
    await resetIntegrationTestDb(database);
  });

  afterAll(async () => {
    await database.destroy();
  });

  const createFakeLogger = () => {
    const logger = {
      error: jest.fn(),
      warn: jest.fn(),
      info: jest.fn(),
      http: jest.fn(),
      verbose: jest.fn(),
      debug: jest.fn(),
      child: () => logger,
    };
    return logger;
  };

  const audit = { createdBy: TEST_VIEWER_1_ID, updatedBy: TEST_VIEWER_1_ID };

  const insertAlbum = async (): Promise<string> => {
    const id = randomUUID();
    await database('album').insert({ id, title: 'digest album', ...audit });
    return id;
  };

  const insertMediaItem = async (): Promise<string> => {
    const id = randomUUID();
    await database('mediaItem').insert({
      id,
      ownerId: TEST_VIEWER_A_ID,
      kind: 'PHOTO',
      mimeType: 'image/png',
      sizeBytes: 67,
      status: 'READY',
      ...audit,
    });
    return id;
  };

  const insertComment = async (mediaItemId: string): Promise<string> => {
    const id = randomUUID();
    await database('comment').insert({
      id,
      targetType: 'MEDIA_ITEM',
      targetId: mediaItemId,
      authorId: TEST_VIEWER_1_ID,
      body: 'nice photo',
      displayName: 'Demo User',
      ...audit,
    });
    return id;
  };

  const queue = async (
    kind: AsyncNotificationKind,
    recipientId: string,
    ids: { albumId?: string; mediaItemId?: string; commentId?: string },
  ): Promise<string> => {
    const id = randomUUID();
    await database('asyncNotification').insert({
      id,
      channel: 'email',
      kind: kind.value,
      recipientId,
      actorId: TEST_VIEWER_1_ID,
      eventId: randomUUID(),
      correlationId: randomUUID(),
      attempts: 0,
      ...ids,
    });
    return id;
  };

  const queuedRow = async (id: string) =>
    database('asyncNotification').where({ id }).first<{ attempts: number } | undefined>();

  /** `throwFor`: this recipient's album section fails with a real SQL error. */
  const buildDigestSweep = ({ throwFor }: { throwFor?: string } = {}) => {
    const notify = jest.fn<NotificationService['notify']>(async () => ok('sent-id'));
    const logger = createFakeLogger();
    const config = {
      clientUrl: 'http://digest.test',
      digestQuietSeconds: 0,
      digestMaxWaitSeconds: 0,
    } as WorkerConfig;
    const uow = container.resolve('uow');
    const systemUserRepository = container.resolve('systemUserRepository');
    const systemCommentRepository = container.resolve('systemCommentRepository');
    const systemAsyncNotificationRepository = container.resolve(
      'systemAsyncNotificationRepository',
    );

    const realAlbumActivity = build__AlbumActivity({
      systemAlbumRepository: container.resolve('systemAlbumRepository'),
      logger,
    });
    const albumActivity: AlbumActivity = {
      execute: async (rows) => {
        if (rows.some((x) => x.recipientId === throwFor)) {
          await uow.db().raw('select 1/0');
        }
        return realAlbumActivity.execute(rows);
      },
    };

    const sweep = build__NotificationBatcher({
      logger,
      uow,
      emailDeliveryRepository: container.resolve('emailDeliveryRepository'),
      claimDigestBatch: build__ClaimDigestBatch({
        logger,
        uow,
        systemAsyncNotificationRepository,
        systemUserRepository,
        batchedEmailActivity: [
          albumActivity,
          build__CommentActivity({ systemUserRepository, systemCommentRepository, logger }),
          build__ReactionActivity({ systemUserRepository, logger }),
        ],
        config,
      }),
      sendBatchNotification: build__SendBatchNotification({
        notificationService: { notify },
        config,
        logger,
      }),
      handleNotificationOutcomes: build__HandleNotificationOutcomes({
        logger,
        systemAsyncNotificationRepository,
      }),
    });
    return { sweep, notify, logger };
  };

  it('links comments and reactions to the photo, not to the comment', async () => {
    const mediaItemId = await insertMediaItem();
    const commentId = await insertComment(mediaItemId);
    const rowIds = [
      await queue(AsyncNotificationKind.commentPosted, TEST_VIEWER_A_ID, {
        mediaItemId,
        commentId,
      }),
      await queue(AsyncNotificationKind.reactionAdded, TEST_VIEWER_A_ID, { mediaItemId }),
      await queue(AsyncNotificationKind.reactionAdded, TEST_VIEWER_A_ID, {
        mediaItemId,
        commentId,
      }),
    ];

    const { sweep, notify } = buildDigestSweep();
    expect(await sweep()).toBe('processed');

    expect(notify).toHaveBeenCalledTimes(1);
    const { data } = notify.mock.calls[0][0].data as NotificationPayload<'activityDigest'>['data'];
    expect(data.get(BatchedPayloadKind.comment)).toEqual([
      expect.objectContaining({ mediaItemId }),
    ]);
    expect(data.get(BatchedPayloadKind.reaction)).toEqual([
      expect.objectContaining({ targetId: mediaItemId, mediaId: mediaItemId }),
      expect.objectContaining({ targetId: commentId, mediaId: mediaItemId }),
    ]);
    for (const id of rowIds) {
      expect(await queuedRow(id)).toBeUndefined();
    }
  });

  it('skips a row missing the id it needs and still sends the rest of the digest', async () => {
    const albumId = await insertAlbum();
    const incomplete = await queue(AsyncNotificationKind.itemAdded, TEST_VIEWER_A_ID, {});
    const healthy = await queue(AsyncNotificationKind.itemAdded, TEST_VIEWER_A_ID, { albumId });

    const { sweep, notify, logger } = buildDigestSweep();
    await sweep();

    expect(notify).toHaveBeenCalledTimes(1);
    expect(await queuedRow(incomplete)).toBeUndefined();
    expect(await queuedRow(healthy)).toBeUndefined();
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('missing an id'),
      expect.objectContaining({ rowId: incomplete, eventId: expect.any(String) }),
    );
  });

  it('counts a recipient whose build throws as a failed send and still sends the others', async () => {
    const albumId = await insertAlbum();
    // The throwing recipient is queued first, so the healthy one is built after it.
    const bad1 = await queue(AsyncNotificationKind.itemAdded, TEST_VIEWER_A_ID, { albumId });
    const bad2 = await queue(AsyncNotificationKind.itemAdded, TEST_VIEWER_A_ID, { albumId });
    const healthy = await queue(AsyncNotificationKind.itemAdded, TEST_VIEWER_B_ID, { albumId });

    const { sweep, notify, logger } = buildDigestSweep({ throwFor: TEST_VIEWER_A_ID });
    expect(await sweep()).toBe('processed');

    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0].to).toBe('test-viewer-b@example.test');
    expect(await queuedRow(healthy)).toBeUndefined();
    expect((await queuedRow(bad1))?.attempts).toBe(1);
    expect((await queuedRow(bad2))?.attempts).toBe(1);
    expect(logger.error).toHaveBeenCalledWith(
      expect.stringContaining('digest build threw'),
      expect.objectContaining({ message: expect.stringContaining('division by zero') }),
      expect.objectContaining({ recipientId: TEST_VIEWER_A_ID }),
    );
  });
});
