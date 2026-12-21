import { AlbumItemSortBy, SortDir } from '@packages/contracts';

/**
 * The album view (sort field + sort direction) as URL search params. AlbumScreen keeps it in
 * its own URL; album tiles carry it onto the viewer URL beside `album`, so the viewer can
 * fetch the album's ids in the same order as the grid. Everything that reads or writes
 * these params goes through this file, so the grid and the viewer cannot disagree.
 *
 * Defaults are omitted from the URL: the sort field when it is the default (created at), and
 * the direction when it is that field's own `defaultDir` (created at: desc; the others: asc).
 * So `?sortBy=fileName` means file name ascending. Before each field had its own default,
 * a missing direction always meant desc; such old links now open in the field's default
 * direction instead. `sortBy` is always resolved
 * here — never optional — because the GraphQL input requires it and Apollo silently drops
 * `undefined` keys from variables.
 */
export const ALBUM_SORT_BY_PARAM = 'sortBy';
export const ALBUM_SORT_PARAM = 'sort';
/** On a viewer URL: the album the user opened the item from. Absent = the library. */
export const VIEWER_ALBUM_PARAM = 'album';

export const DEFAULT_ALBUM_SORT_BY = AlbumItemSortBy.createdAt;

export type AlbumView = {
  sortBy: AlbumItemSortBy;
  sortDir: SortDir;
};

/** The direction a sort field starts in (its enum `defaultDir`); omitted from the URL. */
export const defaultAlbumSortDir = (sortBy: AlbumItemSortBy): SortDir =>
  SortDir.fromKey(sortBy.defaultDir);

export const parseAlbumView = (params: URLSearchParams): AlbumView => {
  const sortBy =
    AlbumItemSortBy.tryFromKey(params.get(ALBUM_SORT_BY_PARAM)) ?? DEFAULT_ALBUM_SORT_BY;
  return {
    sortBy,
    sortDir: SortDir.tryFromKey(params.get(ALBUM_SORT_PARAM)) ?? defaultAlbumSortDir(sortBy),
  };
};

/** Returns a copy of `params` with the album view written into it (defaults removed). */
export const withAlbumView = (params: URLSearchParams, view: AlbumView): URLSearchParams => {
  const next = new URLSearchParams(params);
  if (view.sortBy.equals(DEFAULT_ALBUM_SORT_BY)) {
    next.delete(ALBUM_SORT_BY_PARAM);
  } else {
    next.set(ALBUM_SORT_BY_PARAM, view.sortBy.key);
  }
  // Read the key first: `equals` is a type guard and narrows the else branch to `never`.
  const sortDirKey = view.sortDir.key;
  if (view.sortDir.equals(defaultAlbumSortDir(view.sortBy))) {
    next.delete(ALBUM_SORT_PARAM);
  } else {
    next.set(ALBUM_SORT_PARAM, sortDirKey);
  }
  return next;
};

/** The `Album.items` / `Album.mediaItemIds` sort for a view. */
export const albumViewSort = (view: AlbumView): { sortBy: AlbumItemSortBy; sortDir: SortDir } => ({
  sortBy: view.sortBy,
  sortDir: view.sortDir,
});

/** Viewer URL for an item opened from an album: `/media/:id?album=<albumId>[&sortBy&sort]`. */
export const buildAlbumMediaItemPath = (
  mediaItemId: string,
  albumId: string,
  view: AlbumView,
): string => {
  const params = withAlbumView(new URLSearchParams({ [VIEWER_ALBUM_PARAM]: albumId }), view);
  return `/media/${mediaItemId}?${params.toString()}`;
};
