import { randomUUID } from 'node:crypto';
import { getDb } from './db';

/**
 * Arrange-only bulk seeding for tests that need MORE items than is reasonable to upload
 * (paging past the API's 100-item page cap, first-page limits seeded from what is loaded).
 *
 * Inserts READY `media_item` rows owned by the user and attaches them to an album that was
 * created through the UI. Nothing is uploaded, so the rows have no objects in storage: their
 * tiles render the placeholder icon instead of a thumbnail. That is fine for what these specs
 * assert — which requests the client sends and which tiles it lists — and it is why they must
 * not assert on decoded thumbnails of seeded items.
 *
 * Every row belongs to `ownerId`, so `cleanupTestUser` removes them with the user (the user
 * delete cascades `media_item`, and the album delete cascades `album_item`).
 *
 * The three sort keys are deliberately decorrelated (each a different permutation), so every
 * sort gives a different order and a list served for the wrong sort shows up as a wrong order:
 * - `original_file_name`: `zz-seed-NNN-<suffix>.jpg` — the `zz-` keeps every seeded name after
 *   the uploaded assets' names in A-Z order, so a real upload sorts first by file name.
 * - `taken_at`: distinct days in 2001.
 * - `album_item.created_at` and `media_item.created_at`: distinct times in the past, so items
 *   uploaded during the test are always the newest.
 */

/** Wire values (`constantCase` of the smart-enum keys); see the note in `mediaDb.ts`. */
const MEDIA_ITEM_STATUS_READY = 'READY';
const MEDIA_KIND_PHOTO = 'PHOTO';

/** A fixed permutation of 0..count-1 (stride walk), so runs are reproducible. */
const permutation = (count: number, stride: number): number[] => {
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  let step = stride;
  while (gcd(step, count) !== 1) {
    step += 1;
  }
  return Array.from({ length: count }, (_, i) => (i * step) % count);
};

export type SeededAlbumItem = { mediaItemId: string; fileName: string };

export const seedAlbumItems = async ({
  ownerId,
  albumId,
  count,
  suffix,
}: {
  ownerId: string;
  albumId: string;
  count: number;
  suffix: string;
}): Promise<SeededAlbumItem[]> => {
  const db = getDb();
  const namePerm = permutation(count, 7);
  const takenPerm = permutation(count, 11);
  const addedPerm = permutation(count, 13);
  const dayMs = 24 * 60 * 60 * 1000;
  const base = Date.now() - 30 * dayMs;

  const items = Array.from({ length: count }, (_, i) => {
    const fileName = `zz-seed-${String(namePerm[i]).padStart(3, '0')}-${suffix}.jpg`;
    return {
      id: randomUUID(),
      fileName,
      takenAt: new Date(Date.UTC(2001, 0, 1) + takenPerm[i] * dayMs),
      addedAt: new Date(base + addedPerm[i] * 60_000),
    };
  });

  // Physical snake_case keys: knex-stringcase leaves them as they are.
  await db.transaction(async (trx) => {
    await trx('media_item').insert(
      items.map((item) => ({
        id: item.id,
        owner_id: ownerId,
        kind: MEDIA_KIND_PHOTO,
        mime_type: 'image/jpeg',
        size_bytes: 1024,
        width: 640,
        height: 480,
        taken_at: item.takenAt,
        status: MEDIA_ITEM_STATUS_READY,
        original_file_name: item.fileName,
        created_at: item.addedAt,
        updated_at: item.addedAt,
        created_by: ownerId,
        updated_by: ownerId,
      })),
    );
    const { maxIndex } = (await trx('album_item')
      .where({ album_id: albumId })
      .max('order_index as maxIndex')
      .first()) as { maxIndex: string | number | null };
    const start = Number(maxIndex ?? 0) + 1;
    await trx('album_item').insert(
      items.map((item, i) => ({
        id: randomUUID(),
        album_id: albumId,
        media_item_id: item.id,
        order_index: start + i,
        created_at: item.addedAt,
        updated_at: item.addedAt,
        created_by: ownerId,
        updated_by: ownerId,
      })),
    );
  });

  return items.map((item) => ({ mediaItemId: item.id, fileName: item.fileName }));
};
