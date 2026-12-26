import { randomUUID } from 'node:crypto';

import { AlbumMemberRole, MediaItemStatus, MediaKind } from '@packages/contracts';
import type { InAppNotification } from '@packages/media-core';
import type { AwilixContainer } from 'awilix';
import type { Knex } from 'knex';

import type { AppCradle } from '../di/generated/ioc-composed.js';
import { setupGraphqlIntegrationTests } from './graphqlIntegrationTestSetup';
import type { IntegrationTestMediaStorage } from './integrationTestMediaStorage';
import { resetIntegrationTestDb } from './resetDb';
import { createTestScope } from './testScope';
import { TEST_VIEWER_1_ID, TEST_VIEWER_A_ID, TEST_VIEWER_B_ID } from './testViewerIds';

/**
 * The bell's read side: what getLatest / getUnseen show a viewer, and what the mark-seen
 * operations touch. Visibility rules under test (HR-136 item 9):
 *  a. album usable (real album, viewer can open it now, photo still in it) → row carries it
 *  b. album not usable, photo visible → row kept, no album
 *  c. photo not visible or not READY → row left out
 * `grant` rows are written by hand the way reconciliation fans them out (one per photo of
 * an album grant; deleted on revoke, kept on expiry).
 */
describe('InAppNotificationRepository', () => {
  const viewerId = TEST_VIEWER_1_ID;
  const ownerId = TEST_VIEWER_A_ID; // owns the photos and is the actor on every row

  let container: AwilixContainer<AppCradle>;
  let database: Knex;
  let integrationTestMediaStorage: IntegrationTestMediaStorage;

  beforeAll(async () => {
    const setup = await setupGraphqlIntegrationTests();
    container = setup.container;
    database = container.resolve('database');
    integrationTestMediaStorage = setup.integrationTestMediaStorage;
  });

  afterEach(async () => {
    await resetIntegrationTestDb(database, undefined, () => integrationTestMediaStorage.clear());
  });

  /** Repositories must come from a scope, inside a transaction (uow.db() throws otherwise). */
  const inScope = async <T>(fn: (cradle: AppCradle) => Promise<T>): Promise<T> => {
    const scope = createTestScope(container, { accessMode: 'authRead', viewerId });
    try {
      return await scope.resolve('uow').inTransaction(() => fn(scope.cradle));
    } finally {
      await scope.dispose();
    }
  };

  const audit = { createdBy: ownerId, updatedBy: ownerId };

  const insertPhoto = async (
    opts: { owner?: string; status?: MediaItemStatus } = {},
  ): Promise<string> => {
    const id = randomUUID();
    await database('mediaItem').insert({
      id,
      ownerId: opts.owner ?? ownerId,
      kind: MediaKind.photo.value,
      mimeType: 'image/jpeg',
      sizeBytes: 1,
      status: (opts.status ?? MediaItemStatus.ready).value,
      ...audit,
    });
    return id;
  };

  const insertAlbum = async (opts: {
    title: string;
    shadow?: boolean;
    photos?: string[];
  }): Promise<string> => {
    const id = randomUUID();
    await database('album').insert({
      id,
      title: opts.title,
      isShadowAlbum: opts.shadow ?? false,
      ...audit,
    });
    for (const [i, mediaItemId] of (opts.photos ?? []).entries()) {
      await database('albumItem').insert({
        id: randomUUID(),
        albumId: id,
        mediaItemId,
        orderIndex: i,
        ...audit,
      });
    }
    return id;
  };

  const addMember = async (albumId: string, userId = viewerId): Promise<void> => {
    await database('albumMember').insert({
      id: randomUUID(),
      albumId,
      userId,
      role: AlbumMemberRole.contributor.value,
      ...audit,
    });
  };

  /** An album grant to the viewer, plus the materialized `grant` rows for `photos`. */
  const addAlbumGrant = async (
    albumId: string,
    opts: { revokedAt?: Date; expiresAt?: Date; photos?: string[] } = {},
  ): Promise<void> => {
    const accessGrantId = randomUUID();
    await database('accessGrant').insert({
      id: accessGrantId,
      albumId,
      grantedBy: ownerId,
      grantedToUser: viewerId,
      operations: ['COMMENT'],
      revokedAt: opts.revokedAt ?? null,
      expiresAt: opts.expiresAt ?? null,
      kind: 'USER',
      origin: 'OWNER',
      ...audit,
    });
    for (const mediaItemId of opts.photos ?? []) {
      await database('grant').insert({
        id: randomUUID(),
        mediaItemId,
        accessGrantId,
        grantedToUser: viewerId,
      });
    }
  };

  let minutesAgo = 0;
  const insertNotification = async (row: {
    kind: 'ITEM_ADDED' | 'ALBUM_SHARED' | 'REACTION_ADDED';
    albumId?: string;
    mediaItemId?: string;
    seen?: boolean;
    forViewer?: string;
  }): Promise<string> => {
    const id = randomUUID();
    minutesAgo += 1; // strictly decreasing created_at, so getLatest order is predictable
    await database('inAppNotification').insert({
      id,
      viewerId: row.forViewer ?? viewerId,
      kind: row.kind,
      actorId: ownerId,
      createdAt: new Date(Date.now() - minutesAgo * 60_000),
      seenAt: row.seen ? new Date() : null,
      eventId: randomUUID(),
      correlationId: randomUUID(),
      albumId: row.albumId ?? null,
      mediaItemId: row.mediaItemId ?? null,
      reactionKind: row.kind === 'REACTION_ADDED' ? 'HEART' : null,
    });
    return id;
  };

  const byId = (rows: InAppNotification[]) => new Map(rows.map((r) => [r.id, r]));

  describe('When getLatest applies the visibility rules', () => {
    it('should keep, strip or drop each row by album usability and photo visibility', async () => {
      const day = 24 * 60 * 60_000;

      // a. member of a real album holding the photo
      const p1 = await insertPhoto();
      const memberAlbum = await insertAlbum({ title: 'Member album', photos: [p1] });
      await addMember(memberAlbum);
      const memberItem = await insertNotification({
        kind: 'ITEM_ADDED',
        albumId: memberAlbum,
        mediaItemId: p1,
      });

      // a. live album grant (with its grant row)
      const p2 = await insertPhoto();
      const grantAlbum = await insertAlbum({ title: 'Grant album', photos: [p2] });
      await addAlbumGrant(grantAlbum, { photos: [p2] });
      const grantItem = await insertNotification({
        kind: 'ITEM_ADDED',
        albumId: grantAlbum,
        mediaItemId: p2,
      });

      // c. grant revoked: reconciliation deleted the grant rows
      const p3 = await insertPhoto();
      const revokedAlbum = await insertAlbum({ title: 'Revoked album', photos: [p3] });
      await addAlbumGrant(revokedAlbum, { revokedAt: new Date() });
      const revokedItem = await insertNotification({
        kind: 'ITEM_ADDED',
        albumId: revokedAlbum,
        mediaItemId: p3,
      });

      // b. shadow album: photo visible through membership, album never shown
      const p4 = await insertPhoto();
      const shadowAlbum = await insertAlbum({ title: 'Shadow', shadow: true, photos: [p4] });
      await addMember(shadowAlbum);
      const shadowItem = await insertNotification({
        kind: 'ITEM_ADDED',
        albumId: shadowAlbum,
        mediaItemId: p4,
      });

      // c. still a member, but the photo was removed from the album
      const p5 = await insertPhoto();
      const removedFromAlbum = await insertAlbum({ title: 'Removed from' });
      await addMember(removedFromAlbum);
      const removedItem = await insertNotification({
        kind: 'ITEM_ADDED',
        albumId: removedFromAlbum,
        mediaItemId: p5,
      });

      // c. grant expired: grant rows remain, the live filter must reject them
      const p6 = await insertPhoto();
      const expiredAlbum = await insertAlbum({ title: 'Expired album', photos: [p6] });
      await addAlbumGrant(expiredAlbum, { expiresAt: new Date(Date.now() - day), photos: [p6] });
      const expiredItem = await insertNotification({
        kind: 'ITEM_ADDED',
        albumId: expiredAlbum,
        mediaItemId: p6,
      });

      // a. album-only row, viewer is a member
      const albumSharedOk = await insertNotification({
        kind: 'ALBUM_SHARED',
        albumId: memberAlbum,
      });

      // album-only row, no access: kept with no album (open decision, see HR-136)
      const noAccessAlbum = await insertAlbum({ title: 'No access' });
      const albumSharedNoAccess = await insertNotification({
        kind: 'ALBUM_SHARED',
        albumId: noAccessAlbum,
      });

      // b. reaction on a visible photo, no album on the row
      const reactionVisible = await insertNotification({ kind: 'REACTION_ADDED', mediaItemId: p1 });

      // b. photo the viewer owns, no grant or album
      const ownPhoto = await insertPhoto({ owner: viewerId });
      const reactionOwn = await insertNotification({
        kind: 'REACTION_ADDED',
        mediaItemId: ownPhoto,
      });

      // c. photo not READY, even though the viewer is a member of its album
      const processing = await insertPhoto({ status: MediaItemStatus.processing });
      const processingAlbum = await insertAlbum({ title: 'Processing', photos: [processing] });
      await addMember(processingAlbum);
      const processingItem = await insertNotification({
        kind: 'ITEM_ADDED',
        albumId: processingAlbum,
        mediaItemId: processing,
      });

      // c. someone else's photo, no access at all
      const hidden = await insertPhoto();
      const reactionHidden = await insertNotification({
        kind: 'REACTION_ADDED',
        mediaItemId: hidden,
      });

      const rows = await inScope((c) => c.inAppNotificationRepository.getLatest(viewerId, 100));
      const got = byId(rows);

      expect(rows.map((r) => r.id)).toEqual([
        memberItem,
        grantItem,
        shadowItem,
        albumSharedOk,
        albumSharedNoAccess,
        reactionVisible,
        reactionOwn,
      ]);
      for (const dropped of [
        revokedItem,
        removedItem,
        expiredItem,
        processingItem,
        reactionHidden,
      ]) {
        expect(got.has(dropped)).toBe(false);
      }

      expect(got.get(memberItem)?.album).toEqual({ id: memberAlbum, name: 'Member album' });
      expect(got.get(grantItem)?.album).toEqual({ id: grantAlbum, name: 'Grant album' });
      expect(got.get(albumSharedOk)?.album).toEqual({ id: memberAlbum, name: 'Member album' });
      expect(got.get(shadowItem)?.album).toBeUndefined();
      expect(got.get(albumSharedNoAccess)?.album).toBeUndefined();
      expect(got.get(reactionVisible)?.album).toBeUndefined();

      expect(got.get(shadowItem)?.mediaItem).toEqual({ id: p4, kind: MediaKind.photo });
      expect(got.get(reactionOwn)?.reactionKind?.value).toBe('HEART');
      expect(got.get(memberItem)?.actor).toEqual(expect.objectContaining({ id: ownerId }));
    });

    it('should cap the result at limit, newest first', async () => {
      const own = await insertPhoto({ owner: viewerId });
      const newest = await insertNotification({ kind: 'REACTION_ADDED', mediaItemId: own });
      const second = await insertNotification({ kind: 'REACTION_ADDED', mediaItemId: own });
      await insertNotification({ kind: 'REACTION_ADDED', mediaItemId: own });

      const rows = await inScope((c) => c.inAppNotificationRepository.getLatest(viewerId, 2));

      expect(rows.map((r) => r.id)).toEqual([newest, second]);
    });
  });

  describe('When getUnseen runs', () => {
    it('should return only unseen rows, through the same visibility filter', async () => {
      const own = await insertPhoto({ owner: viewerId });
      const hidden = await insertPhoto();
      const unseen = await insertNotification({ kind: 'REACTION_ADDED', mediaItemId: own });
      await insertNotification({ kind: 'REACTION_ADDED', mediaItemId: own, seen: true });
      await insertNotification({ kind: 'REACTION_ADDED', mediaItemId: hidden });

      const rows = await inScope((c) => c.inAppNotificationRepository.getUnseen(viewerId));

      expect(rows.map((r) => r.id)).toEqual([unseen]);
      expect(rows[0]?.seen).toBe(false);
    });
  });

  describe('When notifications are marked seen', () => {
    const seenIds = async (forViewer = viewerId): Promise<string[]> =>
      (await database('inAppNotification').where({ viewerId: forViewer }).whereNotNull('seenAt'))
        .map((r: { id: string }) => r.id)
        .sort();

    const seed = async () => {
      const photo = await insertPhoto({ owner: viewerId });
      const otherPhoto = await insertPhoto({ owner: viewerId });
      const album = await insertAlbum({ title: 'Seen album', photos: [photo] });
      await addMember(album);
      return {
        photo,
        album,
        onPhoto: await insertNotification({ kind: 'REACTION_ADDED', mediaItemId: photo }),
        onOtherPhoto: await insertNotification({ kind: 'REACTION_ADDED', mediaItemId: otherPhoto }),
        onAlbum: await insertNotification({ kind: 'ALBUM_SHARED', albumId: album }),
        otherViewer: await insertNotification({
          kind: 'REACTION_ADDED',
          mediaItemId: photo,
          forViewer: TEST_VIEWER_B_ID,
        }),
      };
    };

    it('should mark only the viewer’s rows for that photo', async () => {
      const s = await seed();
      await inScope((c) =>
        c.inAppNotificationRepository.markSeenWhere({ viewerId, mediaItemId: s.photo }),
      );
      expect(await seenIds()).toEqual([s.onPhoto]);
      expect(await seenIds(TEST_VIEWER_B_ID)).toEqual([]);
    });

    it('should mark only the viewer’s rows for that album', async () => {
      const s = await seed();
      await inScope((c) =>
        c.inAppNotificationRepository.markSeenWhere({ viewerId, albumId: s.album }),
      );
      expect(await seenIds()).toEqual([s.onAlbum]);
      expect(await seenIds(TEST_VIEWER_B_ID)).toEqual([]);
    });

    it('should mark all of the viewer’s rows and no one else’s', async () => {
      const s = await seed();
      await inScope((c) => c.inAppNotificationRepository.markAllSeen(viewerId));
      expect(await seenIds()).toEqual([s.onPhoto, s.onOtherPhoto, s.onAlbum].sort());
      expect(await seenIds(TEST_VIEWER_B_ID)).toEqual([]);
    });
  });
});
