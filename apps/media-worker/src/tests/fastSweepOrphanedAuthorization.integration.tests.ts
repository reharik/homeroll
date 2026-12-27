/**
 * GUARD: the guest-invite send sweep skips a queued row whose authorization is no longer
 * live instead of throwing. Before the strategy fix this was a TypeError that aborted
 * the whole pass, taking every other queued notification down with it. Observable
 * outcomes: the pass completes, the healthy row still sends, both rows are cleaned up.
 * Also covers the general rule: one row's throw is that row's failed send, nothing more.
 *
 * Moved here from apps/api's revokeAndReshare suite (scenario D) — the sweep is worker
 * code. The arrange is by direct insert (guest users, album + item, PENDING access_grant
 * rows with link tokens, async_notification rows) instead of driving api mutations and
 * the post-commit event bus: that bus writing these async_notification rows is pinned by
 * revokeAndReshare scenario B on the api side; this suite's subject is the sweep's
 * behavior once the rows exist.
 */
import { jest } from '@jest/globals';
import { AsyncNotificationKind, ok, Operation } from '@packages/contracts';
import type { NotificationService } from '@packages/notifications';
import type { AwilixContainer } from 'awilix';
import type { Knex } from 'knex';
import { randomUUID } from 'node:crypto';

import type { Config as WorkerConfig } from '../config.js';
import { createWorkerContainer } from '../container.js';
import type { AppCradle } from '../generated/ioc-composed.js';
import { build__HandleNotificationOutcomes } from '../tasks/schedule/handleNotificationOutcomes.js';
import { build__BuildFastSweepPayloads } from '../tasks/schedule/individualNotification/buildFastSweepPayloads.js';
import { build__FastSweepNotification } from '../tasks/schedule/individualNotification/fastSweepNotification.js';
import { build__AlbumSharedWithNonUserStrategy } from '../tasks/schedule/individualNotification/fastSweepNotificationStrategies/albumSharedWithNonUserStrategy.js';
import { build__PersistNotificationDelivery } from '../tasks/schedule/individualNotification/persistNotificationDelivery.js';
import { build__SendNotificationForPayload } from '../tasks/schedule/individualNotification/sendNotificationForPayload.js';
import { ensureTestViewerUsers } from './ensureTestViewerUsers';
import { resetIntegrationTestDb } from './resetDb';
import { TEST_VIEWER_1_ID } from './testViewerIds';

describe('fast sweep — orphaned authorization (integration)', () => {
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
    // The container is a plain factory now, with no module-global to tear down —
    // what still has to be released is the knex pool, or jest hangs on the open
    // handle.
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

  // ---- direct-insert arrange helpers (mirror what the api's share mutation persists) ----

  /** A guest the sharer invited: a PENDING user row, exactly as the share flow mints it. */
  const insertGuestUser = async (email: string): Promise<string> => {
    const id = randomUUID();
    await database('user').insert({
      id,
      email,
      firstName: 'Guest',
      lastName: 'Pending',
      userStatus: 'PENDING',
      emailVerified: false,
      createdBy: TEST_VIEWER_1_ID,
      updatedBy: TEST_VIEWER_1_ID,
    });
    return id;
  };

  /** The send strategy refuses empty albums, so the album gets one READY item. */
  const insertAlbumWithOneItem = async (title: string): Promise<string> => {
    const albumId = randomUUID();
    await database('album').insert({
      id: albumId,
      title,
      createdBy: TEST_VIEWER_1_ID,
      updatedBy: TEST_VIEWER_1_ID,
    });
    const mediaItemId = randomUUID();
    await database('mediaItem').insert({
      id: mediaItemId,
      ownerId: TEST_VIEWER_1_ID,
      kind: 'PHOTO',
      mimeType: 'image/png',
      sizeBytes: 67,
      status: 'READY',
      createdBy: TEST_VIEWER_1_ID,
      updatedBy: TEST_VIEWER_1_ID,
    });
    await database('albumItem').insert({
      id: randomUUID(),
      albumId,
      mediaItemId,
      orderIndex: 0,
      createdBy: TEST_VIEWER_1_ID,
      updatedBy: TEST_VIEWER_1_ID,
    });
    return albumId;
  };

  /** A live pending invite: kind PENDING = grantedToUser AND linkToken both set. */
  const insertPendingInvite = async (
    albumId: string,
    guestId: string,
  ): Promise<{ id: string; linkToken: string }> => {
    const id = randomUUID();
    const linkToken = randomUUID();
    await database('accessGrant').insert({
      id,
      albumId,
      grantedToUser: guestId,
      grantedBy: TEST_VIEWER_1_ID,
      // The guest-invite default set (PendingUserAuthorization.create); revived via the
      // Operation enum on read, so the wire values must be real members.
      operations: [Operation.download.value, Operation.comment.value],
      kind: 'PENDING',
      origin: 'OWNER',
      linkToken,
      createdBy: TEST_VIEWER_1_ID,
      updatedBy: TEST_VIEWER_1_ID,
    });
    return { id, linkToken };
  };

  /** A plain USER grant: no link token, so it can never be mailed as an invite. */
  const insertUserGrant = async (albumId: string, userId: string): Promise<string> => {
    const id = randomUUID();
    await database('accessGrant').insert({
      id,
      albumId,
      grantedToUser: userId,
      grantedBy: TEST_VIEWER_1_ID,
      operations: [Operation.download.value],
      kind: 'USER',
      origin: 'OWNER',
      createdBy: TEST_VIEWER_1_ID,
      updatedBy: TEST_VIEWER_1_ID,
    });
    return id;
  };

  /** The queued row the dispatcher's asyncWriter would have written for the invite. */
  const insertQueuedInviteNotification = async (
    albumId: string,
    guestId: string,
    accessGrantId: string,
  ): Promise<string> => {
    const id = randomUUID();
    await database('asyncNotification').insert({
      id,
      channel: 'email',
      kind: AsyncNotificationKind.guestAlbumShared.value,
      recipientId: guestId,
      actorId: TEST_VIEWER_1_ID,
      eventId: randomUUID(),
      correlationId: randomUUID(),
      albumId,
      accessGrantId,
      attempts: 0,
    });
    return id;
  };

  const queuedRow = async (id: string) =>
    database('asyncNotification').where({ id }).first<{ attempts: number } | undefined>();

  const buildSweep = () => {
    const notify = jest.fn<NotificationService['notify']>(async () => ok('sent-id'));
    const logger = createFakeLogger();
    const workerConfig = { clientUrl: 'http://sweep.test' } as WorkerConfig;
    // The sweep is an orchestrator over four injected units now. Only
    // `sendNotificationForPayload` needs hand-building — it is what owns the
    // NotificationService, and a fake `notify` is the whole point of this suite;
    // the rest take real repositories off the same container, so they share the
    // one uow whose boundaries the sweep opens.
    const uow = container.resolve('uow');
    const systemAsyncNotificationRepository = container.resolve(
      'systemAsyncNotificationRepository',
    );
    const emailDeliveryRepository = container.resolve('emailDeliveryRepository');
    const sweep = build__FastSweepNotification({
      logger,
      uow,
      systemAsyncNotificationRepository,
      buildFastSweepPayloads: build__BuildFastSweepPayloads({
        logger,
        uow,
        systemAsyncNotificationRepository,
        systemUserRepository: container.resolve('systemUserRepository'),
        config: workerConfig,
        fastSweepNotificationStrategies: [
          build__AlbumSharedWithNonUserStrategy({
            config: workerConfig,
            systemAlbumRepository: container.resolve('systemAlbumRepository'),
            systemAuthorizationRepository: container.resolve('systemAuthorizationRepository'),
            logger,
          }),
        ],
      }),
      sendNotificationForPayload: build__SendNotificationForPayload({
        logger,
        notificationService: { notify },
        uow,
        emailDeliveryRepository,
      }),
      persistNotificationDelivery: build__PersistNotificationDelivery({
        emailDeliveryRepository,
      }),
      handleNotificationOutcomes: build__HandleNotificationOutcomes({
        logger,
        systemAsyncNotificationRepository,
      }),
    });
    return { sweep, notify, logger };
  };

  /** Two guests invited to one album, each with a queued invite. */
  const arrangeTwoInvites = async (title: string) => {
    const guest1 = `guest1-${randomUUID()}@example.test`;
    const guest2 = `guest2-${randomUUID()}@example.test`;
    const albumId = await insertAlbumWithOneItem(title);
    const guest1Id = await insertGuestUser(guest1);
    const guest2Id = await insertGuestUser(guest2);
    const invite1 = await insertPendingInvite(albumId, guest1Id);
    const invite2 = await insertPendingInvite(albumId, guest2Id);
    // The unhealthy row (guest2) is queued FIRST, so the healthy one is built after it.
    const row2 = await insertQueuedInviteNotification(albumId, guest2Id, invite2.id);
    const row1 = await insertQueuedInviteNotification(albumId, guest1Id, invite1.id);
    return { guest1, invite1, invite2, row1, row2 };
  };

  /**
   * A guest-invite row pointing at a USER grant: the lookup throws "expected PENDING",
   * a real throw from the real code path. Queued before the healthy row.
   */
  const arrangeThrowingRow = async () => {
    const guest1 = `guest1-${randomUUID()}@example.test`;
    const albumId = await insertAlbumWithOneItem('sweep-survives-throw');
    const guest1Id = await insertGuestUser(guest1);
    const badGuestId = await insertGuestUser(`guest2-${randomUUID()}@example.test`);
    const invite1 = await insertPendingInvite(albumId, guest1Id);
    const userGrantId = await insertUserGrant(albumId, badGuestId);
    const badRow = await insertQueuedInviteNotification(albumId, badGuestId, userGrantId);
    const row1 = await insertQueuedInviteNotification(albumId, guest1Id, invite1.id);
    const { eventId } = await database('asyncNotification')
      .where({ id: badRow })
      .first<{ eventId: string }>('eventId');
    return { guest1, row1, badRow, eventId };
  };

  it('skips + cleans the orphaned row and still sends the healthy one in the same claim', async () => {
    const { guest1, invite1, invite2, row1, row2 } =
      await arrangeTwoInvites('sweep-survives-orphan');

    // Orphan guest2's queued row: its invite is revoked, so the lookup finds nothing.
    // (The grant row cannot simply be deleted: async_notification.access_grant_id is a
    // non-cascading FK.)
    await database('accessGrant').where({ id: invite2.id }).update({ revokedAt: new Date() });

    const { sweep, notify } = buildSweep();
    expect(await sweep()).toBe('processed');

    // The healthy row sent — with guest1's live invite link.
    expect(notify).toHaveBeenCalledTimes(1);
    const payload = notify.mock.calls[0][0];
    expect(payload.to).toBe(guest1);
    expect(payload.template).toBe('guestAlbumShared');
    const data = payload.data as { inviteUrl: string };
    expect(data.inviteUrl).toBe(`http://sweep.test/shared/${invite1.linkToken}`);

    // Both rows are gone from the queue: sent → deleted, skipped → deleted.
    expect(await queuedRow(row1)).toBeUndefined();
    expect(await queuedRow(row2)).toBeUndefined();
  });

  it('skips + cleans the row of a guest who signed up before the invite was sent', async () => {
    const { guest1, invite2, row1, row2 } = await arrangeTwoInvites('sweep-survives-conversion');

    // What activatePendingUserAuthorization persists: the invite's row becomes the
    // converted PUBLIC link, keeping its id and token.
    await database('accessGrant')
      .where({ id: invite2.id })
      .update({ kind: 'PUBLIC', origin: 'CONVERTED', grantedToUser: null });

    const { sweep, notify, logger } = buildSweep();
    expect(await sweep()).toBe('processed');

    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0].to).toBe(guest1);
    expect(await queuedRow(row1)).toBeUndefined();
    expect(await queuedRow(row2)).toBeUndefined();
    // Expected state, not a failure.
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('counts a row whose build throws as a failed send and still sends the healthy one', async () => {
    const { guest1, row1, eventId, badRow } = await arrangeThrowingRow();

    const { sweep, notify, logger } = buildSweep();
    expect(await sweep()).toBe('processed');

    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0].to).toBe(guest1);
    expect(await queuedRow(row1)).toBeUndefined();
    expect((await queuedRow(badRow))?.attempts).toBe(1);
    expect(logger.error).toHaveBeenCalledWith(
      expect.stringContaining('payload build threw'),
      expect.objectContaining({ message: expect.stringContaining('expected PENDING') }),
      expect.objectContaining({ eventId }),
    );
  });

  it('retries a row that keeps throwing up to the attempt limit, then deletes it', async () => {
    const { badRow } = await arrangeThrowingRow();
    const { sweep } = buildSweep();

    for (const attempts of [1, 2, 3, 4]) {
      await sweep();
      expect((await queuedRow(badRow))?.attempts).toBe(attempts);
    }
    await sweep();
    expect(await queuedRow(badRow)).toBeUndefined();
  });
});
