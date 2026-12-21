import { MediaItemSortBy, SortDir } from '@packages/contracts';

/**
 * The Recent (library) view: which field it sorts by. The choice is remembered per device in
 * localStorage, and library tiles carry it onto the viewer URL so the viewer walks the same
 * order as the grid. Everything that reads or writes it goes through this file, so the grid
 * and the viewer cannot disagree.
 *
 * Both sorts run newest first; the Recent page has no direction toggle. The default (taken
 * at) is omitted from the viewer URL. Stored and URL values are the enum key, as for albums.
 */
export const LIBRARY_SORT_BY_PARAM = 'sortBy';
const LIBRARY_SORT_BY_STORAGE_KEY = 'homeroll:library-sort-by';

export const DEFAULT_LIBRARY_SORT_BY = MediaItemSortBy.takenAt;

export type LibraryView = {
  sortBy: MediaItemSortBy;
};

export const parseLibraryView = (params: URLSearchParams): LibraryView => ({
  sortBy: MediaItemSortBy.tryFromKey(params.get(LIBRARY_SORT_BY_PARAM)) ?? DEFAULT_LIBRARY_SORT_BY,
});

/** Returns a copy of `params` with the library view written into it (defaults removed). */
export const withLibraryView = (params: URLSearchParams, view: LibraryView): URLSearchParams => {
  const next = new URLSearchParams(params);
  if (view.sortBy.equals(DEFAULT_LIBRARY_SORT_BY)) {
    next.delete(LIBRARY_SORT_BY_PARAM);
  } else {
    next.set(LIBRARY_SORT_BY_PARAM, view.sortBy.key);
  }
  return next;
};

/** The `Viewer.mediaItems` / `Viewer.mediaItemIds` sort for a view. Always newest first. */
export const libraryViewSort = (
  view: LibraryView,
): { sortBy: MediaItemSortBy; sortDir: SortDir } => ({
  sortBy: view.sortBy,
  sortDir: SortDir.desc,
});

/** Viewer URL for an item opened from the Recent page: `/media/:id[?sortBy]`. */
export const buildLibraryMediaItemPath = (mediaItemId: string, view: LibraryView): string => {
  const query = withLibraryView(new URLSearchParams(), view).toString();
  return query === '' ? `/media/${mediaItemId}` : `/media/${mediaItemId}?${query}`;
};

/** The device's remembered library view; the default when nothing (valid) is stored. */
export const readStoredLibraryView = (): LibraryView => {
  try {
    return {
      sortBy:
        MediaItemSortBy.tryFromKey(localStorage.getItem(LIBRARY_SORT_BY_STORAGE_KEY)) ??
        DEFAULT_LIBRARY_SORT_BY,
    };
  } catch {
    // Storage unavailable (private mode) — fall back to the default.
    return { sortBy: DEFAULT_LIBRARY_SORT_BY };
  }
};

export const storeLibraryView = (view: LibraryView): void => {
  try {
    localStorage.setItem(LIBRARY_SORT_BY_STORAGE_KEY, view.sortBy.key);
  } catch {
    // Storage unavailable (private mode / quota) — the choice just isn't remembered.
  }
};
