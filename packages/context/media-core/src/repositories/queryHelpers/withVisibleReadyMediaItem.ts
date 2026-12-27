import { EntityId, MediaItemStatus } from '@packages/contracts';
import { Knex } from 'knex';
import { withLiveAuthorizationFilter } from './withLiveAuthorizationFilter';

// Keeps a row if it has no media item, or its media item is READY and the viewer can
// see it now: owner, a live grant on it, or member of an album that holds it.
export const withVisibleReadyMediaItem =
  (db: Knex, viewerId: EntityId, mi = 'mi', n = 'n') =>
  (qb: Knex.QueryBuilder): void => {
    qb.where((w) => {
      w.whereNull(`${n}.mediaItemId`).orWhere((v) => {
        v.where(`${mi}.status`, MediaItemStatus.ready.value).andWhere((access) => {
          access
            .where(`${mi}.ownerId`, viewerId)
            .orWhereExists((g) => {
              g.select(db.raw('1'))
                .from('grant as g')
                .join('accessGrant as ag', 'ag.id', 'g.accessGrantId')
                .where('g.mediaItemId', db.ref(`${mi}.id`))
                .where('g.grantedToUser', viewerId)
                .modify(withLiveAuthorizationFilter(db, 'ag'));
            })
            .orWhereExists((m) => {
              m.select(db.raw('1'))
                .from('albumItem as ai2')
                .join('albumMember as am2', 'am2.albumId', 'ai2.albumId')
                .where('ai2.mediaItemId', db.ref(`${mi}.id`))
                .where('am2.userId', viewerId);
            });
        });
      });
    });
  };
