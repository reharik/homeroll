import { AsyncNotificationKind, EmailKind } from '@packages/contracts';
import { dedupeIds, indexBy, Logger } from '@packages/infrastructure';
import {
  AsyncNotification,
  SystemAlbumRepository,
  SystemAuthorizationRepository,
  UserContact,
} from '@packages/worker-core';
import { Config } from '../../../../config';
import { splitByRequiredIds } from '../../splitByRequiredIds';
import { FastSweepNotificationStrategy, PayloadResult } from './types';

type AlbumSharedWithNonUserStrategyDeps = {
  systemAlbumRepository: SystemAlbumRepository;
  systemAuthorizationRepository: SystemAuthorizationRepository;
  config: Config;
  logger: Logger;
};

export const build__AlbumSharedWithNonUserStrategy = ({
  config,
  systemAlbumRepository,
  systemAuthorizationRepository,
  logger,
}: AlbumSharedWithNonUserStrategyDeps): FastSweepNotificationStrategy<'guestAlbumShared'> => ({
  kind: AsyncNotificationKind.guestAlbumShared,
  execute: async (
    rows: AsyncNotification[],
    userMap: Map<string, UserContact>,
  ): Promise<PayloadResult<'guestAlbumShared'>[]> => {
    const { complete, incomplete } = splitByRequiredIds(rows, ['accessGrantId', 'albumId'], logger);
    const albumIds = dedupeIds(complete.map((x) => x.albumId));
    const albums = await systemAlbumRepository.getAlbumTitlesById(albumIds);
    const albumMap = indexBy(albums);
    const results: PayloadResult<'guestAlbumShared'>[] = incomplete.map((x) => ({
      ...x,
      kind: 'skipped',
    }));
    for (const row of complete) {
      const recipientEmail = userMap.get(row.recipientId)?.email;
      const pendingUserAuthorization =
        await systemAuthorizationRepository.getPendingUserAuthorizationById(row.accessGrantId);
      // Revoked, expired, deleted, or the guest has already signed up (and so has access).
      if (!pendingUserAuthorization) {
        logger.warn('skipping notification: no live pending authorization', {
          notificationId: row.id,
          eventId: row.eventId,
          accessGrantId: row.accessGrantId,
          kind: row.kind.value,
        });
        results.push({
          row,
          kind: 'skipped',
          reason: `no live pending authorization, notificationId: ${row.id}, accessGrantId: ${row.accessGrantId}, kind: ${row.kind.value}`,
        });
        continue;
      }
      const token = pendingUserAuthorization.linkToken;
      if (!recipientEmail) {
        results.push({ row, kind: 'skipped', reason: 'no user row / email for recipient_id' });
        continue;
      }
      if (!token) {
        results.push({ row, kind: 'skipped', reason: 'authorization has no link_token' });
        continue;
      }
      const actor = row.actorId ? userMap.get(row.actorId) : undefined;
      const album = albumMap.get(row.albumId);
      // An empty share is an upstream bug, not an email — don't send, just record it.
      // Album-missing and album-empty are distinct failures; keep them distinguishable.
      if (!album) {
        results.push({ row, kind: 'skipped', reason: 'album row not found for album_id' });
        continue;
      }
      if ((album.itemCount ?? 0) === 0) {
        results.push({ row, kind: 'skipped', reason: 'album is empty (itemCount 0)' });
        continue;
      }
      results.push({
        row,
        kind: 'ready',
        emailKind: EmailKind.guestAlbumShared,
        recipientEmail,
        accessGrantId: row.accessGrantId,
        payload: {
          to: recipientEmail,
          template: 'guestAlbumShared',
          channels: ['email'],
          data: {
            inviterName: actor ? `${actor.firstName} ${actor.lastName}` : '',
            resourceName: album?.title ?? '',
            inviteUrl: `${config.clientUrl}/shared/${token}`,
            // Carry the banked email (prefills the field, still editable) and a returnTo
            // pointing at the album's authenticated detail route so a guest lands back on
            // it after signup. Both are percent-encoded; the FE validates returnTo
            // (safeReturnTo) and gates album visibility before navigating.
            signupUrl: `${config.clientUrl}/signup?email=${encodeURIComponent(
              recipientEmail,
            )}&returnTo=${encodeURIComponent(`/albums/${row.albumId}`)}`,
            inviterEmail: actor?.email ?? '',
            itemCount: album?.itemCount ?? 0,
          },
        },
      });
    }
    return results;
  },
});
