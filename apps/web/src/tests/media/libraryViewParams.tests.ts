import { MediaItemSortBy, SortDir } from '@packages/contracts';
import {
  buildLibraryMediaItemPath,
  libraryViewSort,
  parseLibraryView,
  readStoredLibraryView,
  storeLibraryView,
  withLibraryView,
} from '../../features/media/libraryViewParams';

describe('libraryViewParams', () => {
  describe('parseLibraryView', () => {
    it('defaults to takenAt', () => {
      expect(parseLibraryView(new URLSearchParams()).sortBy.equals(MediaItemSortBy.takenAt)).toBe(
        true,
      );
    });

    it('reads sortBy=createdAt', () => {
      const view = parseLibraryView(new URLSearchParams('sortBy=createdAt'));
      expect(view.sortBy.equals(MediaItemSortBy.createdAt)).toBe(true);
    });

    it('treats unknown values as the default', () => {
      const view = parseLibraryView(new URLSearchParams('sortBy=nope'));
      expect(view.sortBy.equals(MediaItemSortBy.takenAt)).toBe(true);
    });
  });

  describe('withLibraryView', () => {
    it('omits the default and keeps unrelated params', () => {
      const params = withLibraryView(new URLSearchParams('sortBy=createdAt&x=1'), {
        sortBy: MediaItemSortBy.takenAt,
      });
      expect(params.toString()).toBe('x=1');
    });

    it('round-trips through parseLibraryView', () => {
      const parsed = parseLibraryView(
        withLibraryView(new URLSearchParams(), { sortBy: MediaItemSortBy.createdAt }),
      );
      expect(parsed.sortBy.equals(MediaItemSortBy.createdAt)).toBe(true);
    });
  });

  describe('libraryViewSort', () => {
    it('is newest first for both sorts', () => {
      for (const sortBy of MediaItemSortBy.items()) {
        const sort = libraryViewSort({ sortBy });
        expect(sort.sortBy.equals(sortBy)).toBe(true);
        expect(sort.sortDir.equals(SortDir.desc)).toBe(true);
      }
    });
  });

  describe('buildLibraryMediaItemPath', () => {
    it('is the bare viewer path for the default view', () => {
      expect(buildLibraryMediaItemPath('m1', { sortBy: MediaItemSortBy.takenAt })).toBe(
        '/media/m1',
      );
    });

    it('carries sortBy when it differs from the default', () => {
      const path = buildLibraryMediaItemPath('m1', { sortBy: MediaItemSortBy.createdAt });
      expect(path).toBe('/media/m1?sortBy=createdAt');
      const view = parseLibraryView(new URL(path, 'http://x').searchParams);
      expect(view.sortBy.equals(MediaItemSortBy.createdAt)).toBe(true);
    });
  });

  describe('stored view', () => {
    beforeEach(() => localStorage.clear());

    it('defaults to takenAt when nothing is stored', () => {
      expect(readStoredLibraryView().sortBy.equals(MediaItemSortBy.takenAt)).toBe(true);
    });

    it('round-trips the enum key through localStorage', () => {
      storeLibraryView({ sortBy: MediaItemSortBy.createdAt });
      expect(Object.values({ ...localStorage })).toContain('createdAt');
      expect(readStoredLibraryView().sortBy.equals(MediaItemSortBy.createdAt)).toBe(true);
    });

    it('ignores an unknown stored value', () => {
      storeLibraryView({ sortBy: MediaItemSortBy.createdAt });
      for (const key of Object.keys({ ...localStorage })) localStorage.setItem(key, 'nope');
      expect(readStoredLibraryView().sortBy.equals(MediaItemSortBy.takenAt)).toBe(true);
    });
  });
});
