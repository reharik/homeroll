import { expect, type Page } from '@playwright/test';
import { getDb } from './db';
import { UPLOAD_TIMEOUT_MS, getMediaTileIds } from './upload';

/**
 * Album sort checks: drive the album's "Sort by" picker and assert the grid renders in
 * the order Postgres gives for the same column.
 *
 * The expected order comes straight from the database, not from the app's sort enum, so
 * a wrong column or table in the enum metadata fails here instead of being mirrored.
 * Grid and DB are compared by the sort key's *values*, not by ids: the specs' assets are
 * random (repeats allowed), so two items can share a taken date, and their relative order
 * is just the id tie-breaker — an implementation detail this check should not pin.
 */

export type SortDirection = 'asc' | 'desc';

export type AlbumSortField = {
  /** Label in the "Sort by" menu (the enum's `display`). */
  label: string;
  /** Physical `table.column` the sort should follow. */
  column: string;
  /** Direction the field starts in when picked, and its toggle labels. */
  initialDir: SortDirection;
  dirLabels: Record<SortDirection, string>;
};

export const ALBUM_SORT_FIELDS = {
  // These fields start ascending when picked (their enum `defaultDir` is `asc`); the default
  // sort, "None", starts descending (see DEFAULT_ALBUM_SORT).
  takenAt: {
    label: 'Taken At',
    column: 'media_item.taken_at',
    initialDir: 'asc',
    dirLabels: { asc: 'Oldest first', desc: 'Newest first' },
  },
  fileName: {
    label: 'File Name',
    column: 'media_item.original_file_name',
    initialDir: 'asc',
    dirLabels: { asc: 'A - Z', desc: 'Z - A' },
  },
} satisfies Record<string, AlbumSortField>;

/**
 * The default sort, "None": when each item was added to the album, newest first (its enum
 * `defaultDir` is `desc`). It is what a bare album URL shows and what picking "None" from the
 * menu gives; it has no direction toggle.
 */
export const DEFAULT_ALBUM_SORT = {
  label: 'None',
  column: 'album_item.created_at',
  dir: 'desc',
} as const;
const DEFAULT_SORT_COLUMN = DEFAULT_ALBUM_SORT.column;

/** Picks "None" from the "Sort by" menu: the default sort, in its default direction. */
export const pickDefaultSort = async (page: Page): Promise<void> => {
  await sortByButton(page).click();
  await page.getByRole('menuitem', { name: DEFAULT_ALBUM_SORT.label }).click();
  await expect(sortByButton(page)).toHaveText(`Sort by ${DEFAULT_ALBUM_SORT.label}`);
};

/** A sort column's value as pg returns it: timestamps as Date, names as string. */
type SortKey = Date | string | null | undefined;

const keyToString = (value: SortKey): string =>
  value instanceof Date ? value.toISOString() : (value ?? 'null');

/** Sort-key values of the album's items, ordered by Postgres (nulls first, as the API does). */
const expectedKeys = async (
  albumId: string,
  column: string,
  dir: SortDirection,
): Promise<string[]> => {
  // Raw order: physical snake_case names, so knex-stringcase must not rewrite them.
  const rows: { sortKey: SortKey }[] = await getDb()('album_item')
    .join('media_item', 'media_item.id', 'album_item.media_item_id')
    .where('album_item.album_id', albumId)
    .select(getDb().raw(`${column} AS sort_key`))
    .orderByRaw(`${column} ${dir} NULLS FIRST`);
  return rows.map((row) => keyToString(row.sortKey));
};

/** Sort-key values of the grid's tiles, in the order the grid renders them. */
const renderedKeys = async (page: Page, albumId: string, column: string): Promise<string[]> => {
  const tileIds = await getMediaTileIds(page);
  const rows: { id: string; sortKey: SortKey }[] = await getDb()('album_item')
    .join('media_item', 'media_item.id', 'album_item.media_item_id')
    .where('album_item.album_id', albumId)
    .whereIn('media_item.id', tileIds)
    .select('media_item.id', getDb().raw(`${column} AS sort_key`));
  const keyById = new Map(rows.map((row) => [row.id, keyToString(row.sortKey)]));
  // An id with no album row (a stray tile) shows up as a mismatch, not a silent skip.
  return tileIds.map((id) => keyById.get(id) ?? `<not in album: ${id}>`);
};

/** Polls until the grid's order matches the DB's for `column` in `dir` (the sort refetches). */
export const expectAlbumGridOrder = async (
  page: Page,
  albumId: string,
  column: string,
  dir: SortDirection,
): Promise<void> => {
  const expected = await expectedKeys(albumId, column, dir);
  await expect
    .poll(() => renderedKeys(page, albumId, column), {
      message: `album grid ordered by ${column} ${dir}`,
      timeout: UPLOAD_TIMEOUT_MS,
    })
    .toEqual(expected);
};

const sortByButton = (page: Page) => page.getByRole('button', { name: /^Sort by / });

/** Picks a field from the album's "Sort by" menu; it starts in `field.initialDir`. */
export const pickSortField = async (page: Page, field: AlbumSortField): Promise<void> => {
  await sortByButton(page).click();
  await page.getByRole('menuitem', { name: field.label }).click();
  await expect(sortByButton(page)).toHaveText(`Sort by ${field.label}`);
};

const flip = (dir: SortDirection): SortDirection => (dir === 'asc' ? 'desc' : 'asc');

/** Clicks the direction toggle, which is labelled with the CURRENT direction; returns the new one. */
export const toggleSortDirection = async (
  page: Page,
  field: AlbumSortField,
  from: SortDirection,
): Promise<SortDirection> => {
  const to = flip(from);
  await page.getByRole('button', { name: field.dirLabels[from] }).click();
  await expect(page.getByRole('button', { name: field.dirLabels[to] })).toBeVisible();
  return to;
};

/**
 * On an album detail screen (owner or member): checks the default order, then each sort
 * field in its starting direction and flipped, then picks "None" from the menu and checks it
 * matches the first load, then reloads the bare URL so the rest of the spec sees the album as
 * it found it.
 *
 * Needs the album's tiles already rendered and at least two items for the order to mean
 * anything.
 */
export const expectAlbumSortOptions = async (page: Page, albumId: string): Promise<void> => {
  await expect(sortByButton(page)).toHaveText('Sort by None');
  // The default sort has no direction to flip, so no toggle is offered.
  await expect(page.getByRole('button', { name: 'Created last' })).toHaveCount(0);
  await expectAlbumGridOrder(page, albumId, DEFAULT_SORT_COLUMN, DEFAULT_ALBUM_SORT.dir);

  for (const field of Object.values(ALBUM_SORT_FIELDS)) {
    await pickSortField(page, field);
    const startDir = field.initialDir;
    await expectAlbumGridOrder(page, albumId, field.column, startDir);

    await page.getByRole('button', { name: field.dirLabels[startDir] }).click();
    const flipped = flip(startDir);
    await expect(page.getByRole('button', { name: field.dirLabels[flipped] })).toBeVisible();
    await expectAlbumGridOrder(page, albumId, field.column, flipped);
  }

  // Picking "None" back from the menu gives the same order as the first load.
  await pickDefaultSort(page);
  await expect(page.getByRole('button', { name: 'Created last' })).toHaveCount(0);
  await expectAlbumGridOrder(page, albumId, DEFAULT_SORT_COLUMN, DEFAULT_ALBUM_SORT.dir);

  await page.goto(`/albums/${albumId}`);
  await expect(sortByButton(page)).toHaveText('Sort by None');
};

/**
 * Public album (share link): there is no picker; the order is fixed at when each item was
 * added, oldest first.
 */
export const expectPublicAlbumOrder = async (page: Page, albumId: string): Promise<void> => {
  await expect(sortByButton(page)).toHaveCount(0);
  await expectAlbumGridOrder(page, albumId, DEFAULT_SORT_COLUMN, 'asc');
};
