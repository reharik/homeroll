import { AsyncNotificationKind, EmailKind } from '@packages/contracts';
import { dedupeIds, indexBy, Logger } from '@packages/infrastructure';
import { AsyncNotification, SystemAlbumRepository, UserContact } from '@packages/worker-core';
import { Config } from '../../../../config';
import { splitByRequiredIds } from '../../splitByRequiredIds';
import { FastSweepNotificationStrategy, PayloadResult } from './types';

type AlbumSharedStrategyDeps = {
  systemAlbumRepository: SystemAlbumRepository;
  config: Config;
  logger: Logger;
};

export const build__AlbumSharedStrategy = ({
  config,
  systemAlbumRepository,
  logger,
}: AlbumSharedStrategyDeps): FastSweepNotificationStrategy<'memberAlbumShared'> => ({
  kind: AsyncNotificationKind.albumShared,
  execute: async (
    rows: AsyncNotification[],
    userMap: Map<string, UserContact>,
  ): Promise<PayloadResult<'memberAlbumShared'>[]> => {
    const { complete, incomplete } = splitByRequiredIds(rows, ['albumId'], logger);
    const skipped = incomplete.map((x) => ({ ...x, kind: 'skipped' as const }));
    const albumIds = dedupeIds(complete.map((x) => x.albumId));
    const albums = await systemAlbumRepository.getAlbumTitlesById(albumIds);
    const albumMap = indexBy(albums);
    const built = complete.map((row): PayloadResult<'memberAlbumShared'> => {
      const recipient = userMap.get(row.recipientId);
      if (!recipient?.email) {
        return { row, kind: 'skipped', reason: 'no user row / email for recipient_id' };
      }
      // if (recipient.userStatus.equals(UserStatus.pending)) {
      //   return { row, kind: 'skipped', reason: 'User is pending' };
      // }
      const actor = row.actorId ? userMap.get(row.actorId) : undefined;
      const album = albumMap.get(row.albumId);
      // An empty share is an upstream bug, not an email — don't send, just record it.
      // Album-missing and album-empty are distinct failures; keep them distinguishable.
      if (!album) {
        return { row, kind: 'skipped', reason: 'album row not found for album_id' };
      }
      if ((album.itemCount ?? 0) === 0) {
        return { row, kind: 'skipped', reason: 'album is empty (itemCount 0)' };
      }
      return {
        row,
        kind: 'ready',
        emailKind: EmailKind.albumShared,
        recipientEmail: recipient.email,
        accessGrantId: row.accessGrantId,
        payload: {
          to: recipient.email,
          template: 'memberAlbumShared',
          channels: ['email'],
          data: {
            inviterName: actor ? `${actor.firstName} ${actor.lastName}` : '',
            resourceName: album?.title ?? '',
            inviteUrl: `${config.clientUrl}/albums/${album?.id}`,
            itemCount: album?.itemCount ?? 0,
          },
        },
      };
    });
    return [...skipped, ...built];
  },
});
