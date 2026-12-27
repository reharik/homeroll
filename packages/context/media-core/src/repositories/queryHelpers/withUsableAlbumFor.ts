// Joins `album` only when the viewer can use it:
// a real album, they can open it now, and the photo (if any) is still in it.

import { Knex } from 'knex';
import { activeAlbumGrantExists } from './withViewableByMemberOrAlbumGrant';

// Must be joined unaliased as `album`; activeAlbumGrantExists refers to album.id.
export const withUsableAlbumFor =
  (db: Knex, viewerId: string) =>
  (j: Knex.JoinClause): void => {
    j.on('album.id', '=', 'n.albumId')
      .andOn((real) => {
        real.onVal('album.isShadowAlbum', '=', false).orOnNull('n.mediaItemId');
      })
      .andOn((access) => {
        access
          .onExists((qb) => {
            qb.select(db.raw('1'))
              .from('albumMember as am')
              .where('am.albumId', db.ref('album.id'))
              .where('am.userId', viewerId);
          })
          .orOnExists(activeAlbumGrantExists(db, viewerId));
      })
      .andOn((inAlbum) => {
        inAlbum.onNull('n.mediaItemId').orOnExists((qb) => {
          qb.select(db.raw('1'))
            .from('albumItem as ai')
            .where('ai.albumId', db.ref('album.id'))
            .where('ai.mediaItemId', db.ref('n.mediaItemId'));
        });
      });
  };
