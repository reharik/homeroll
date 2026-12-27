import { AsyncNotificationKind, BatchedPayloadKind, filterByMember } from '@packages/contracts';
import { dedupeIds, groupByMapping, indexBy, Logger } from '@packages/infrastructure';
import { AlbumSection } from '@packages/notifications';
import { AsyncNotification, SystemAlbumRepository } from '@packages/worker-core';
import { pickEnum } from '@reharik/smart-enum';
import { RowOutcome } from '../../outcomeCleanup';
import { splitByRequiredIds } from '../../splitByRequiredIds';
import { ActivityResult, BatchedEmailPayload, LivingRow } from './types';

export interface AlbumActivity extends BatchedEmailPayload {
  execute: (rows: AsyncNotification[]) => Promise<ActivityResult>;
}

type AlbumActivityDeps = {
  systemAlbumRepository: SystemAlbumRepository;
  logger: Logger;
};

export const build__AlbumActivity = ({
  systemAlbumRepository,
  logger,
}: AlbumActivityDeps): AlbumActivity => ({
  execute: async (rows): Promise<ActivityResult> => {
    const albumRowKind = pickEnum(AsyncNotificationKind, ['itemAdded']);
    const { complete: albumRows, incomplete } = splitByRequiredIds(
      filterByMember(rows, 'kind', albumRowKind),
      ['albumId'],
      logger,
    );
    const recipientMap = groupByMapping(albumRows, (x) => x.recipientId);

    const albumIds = dedupeIds(albumRows.map((x) => x.albumId));
    const titleMap = indexBy(await systemAlbumRepository.getAlbumTitlesById(albumIds));

    const deadRows: RowOutcome[] = incomplete.map((x) => ({ ...x, result: 'skipped' }));
    const livingRows: LivingRow[] = [];
    const albumActivity = new Map<string, AlbumSection>();
    for (const [recipientId, rowsForRecipient] of recipientMap) {
      const seenAlbums = new Set<string>();
      const sections: AlbumSection = [];
      for (const row of rowsForRecipient) {
        const album = titleMap.get(row.albumId);
        if (!album) {
          deadRows.push({
            row,
            result: 'skipped',
            reason: 'album missing — deleted since enqueue?',
          });
          continue;
        }
        livingRows.push(row); // represented in the email — dedupe survivor or not
        if (!seenAlbums.has(album.id)) {
          seenAlbums.add(album.id);
          sections.push({ albumTitle: album.title, albumId: album.id, itemCount: album.itemCount });
        }
      }
      if (sections.length) albumActivity.set(recipientId, sections);
    }
    return {
      kind: BatchedPayloadKind.album,
      activity: albumActivity,
      deadRows,
      livingRows,
    };
  },
});
