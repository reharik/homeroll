import { AlbumItemSortBy, SortDir } from '@packages/contracts';
import type { AlbumGroupBy } from './AlbumSectionMetadata';

/**
 * The album view (grouping + sort direction) as URL search params. AlbumScreen keeps it in
 * its own URL; album tiles carry it onto the viewer URL beside `album`, so the viewer can
 * fetch the album's ids in the same order as the grid. Everything that reads or writes
 * these params goes through this file, so the grid and the viewer cannot disagree.
 *
 * Defaults (ungrouped, newest first) are omitted from the URL.
 */
export const ALBUM_GROUP_PARAM = 'group';
export const ALBUM_SORT_PARAM = 'sort';
/** On a viewer URL: the album the user opened the item from. Absent = the library. */
export const VIEWER_ALBUM_PARAM = 'album';

export type AlbumView = {
  groupBy: AlbumGroupBy;
  sortDir: SortDir;
};

export const parseAlbumView = (params: URLSearchParams): AlbumView => ({
  groupBy: params.get(ALBUM_GROUP_PARAM) === 'takenDate' ? 'takenDate' : 'ungrouped',
  sortDir: params.get(ALBUM_SORT_PARAM) === 'asc' ? SortDir.asc : SortDir.desc,
});

/** Returns a copy of `params` with the album view written into it (defaults removed). */
export const withAlbumView = (params: URLSearchParams, view: AlbumView): URLSearchParams => {
  const next = new URLSearchParams(params);
  if (view.groupBy === 'ungrouped') {
    next.delete(ALBUM_GROUP_PARAM);
  } else {
    next.set(ALBUM_GROUP_PARAM, view.groupBy);
  }
  if (view.sortDir.equals(SortDir.desc)) {
    next.delete(ALBUM_SORT_PARAM);
  } else {
    next.set(ALBUM_SORT_PARAM, 'asc');
  }
  return next;
};

/** The `Album.items` / `Album.mediaItemIds` sort for a view. */
export const albumViewSort = (view: AlbumView): { sortBy: AlbumItemSortBy; sortDir: SortDir } => ({
  sortBy: view.groupBy === 'takenDate' ? AlbumItemSortBy.takenAt : AlbumItemSortBy.createdAt,
  sortDir: view.sortDir,
});

/** Viewer URL for an item opened from an album: `/media/:id?album=<albumId>[&group&sort]`. */
export const buildAlbumMediaItemPath = (
  mediaItemId: string,
  albumId: string,
  view: AlbumView,
): string => {
  const params = withAlbumView(new URLSearchParams({ [VIEWER_ALBUM_PARAM]: albumId }), view);
  return `/media/${mediaItemId}?${params.toString()}`;
};
