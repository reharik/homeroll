import { AlbumItemSortBy, SortDir } from '@packages/contracts';
import {
  albumViewSort,
  buildAlbumMediaItemPath,
  parseAlbumView,
  withAlbumView,
} from '../../features/albums/albumViewParams';

describe('albumViewParams', () => {
  describe('parseAlbumView', () => {
    it('defaults to createdAt, descending', () => {
      const view = parseAlbumView(new URLSearchParams());
      expect(view.sortBy.equals(AlbumItemSortBy.createdAt)).toBe(true);
      expect(view.sortDir.equals(SortDir.desc)).toBe(true);
    });

    it('reads sortBy=takenAt and sort=asc', () => {
      const view = parseAlbumView(new URLSearchParams('sortBy=takenAt&sort=asc'));
      expect(view.sortBy.equals(AlbumItemSortBy.takenAt)).toBe(true);
      expect(view.sortDir.equals(SortDir.asc)).toBe(true);
    });

    it('treats unknown values as the defaults', () => {
      const view = parseAlbumView(new URLSearchParams('sortBy=nope&sort=sideways'));
      expect(view.sortBy.equals(AlbumItemSortBy.createdAt)).toBe(true);
      expect(view.sortDir.equals(SortDir.desc)).toBe(true);
    });
  });

  describe('withAlbumView', () => {
    it('omits defaults and keeps unrelated params', () => {
      const params = withAlbumView(new URLSearchParams('sortBy=takenAt&sort=asc&x=1'), {
        sortBy: AlbumItemSortBy.createdAt,
        sortDir: SortDir.desc,
      });
      expect(params.toString()).toBe('x=1');
    });

    it('round-trips through parseAlbumView', () => {
      const view = { sortBy: AlbumItemSortBy.fileName, sortDir: SortDir.asc };
      const parsed = parseAlbumView(withAlbumView(new URLSearchParams(), view));
      expect(parsed.sortBy.equals(AlbumItemSortBy.fileName)).toBe(true);
      expect(parsed.sortDir.equals(SortDir.asc)).toBe(true);
    });
  });

  describe('albumViewSort', () => {
    it('always yields a sortBy, even for a bare URL', () => {
      const sort = albumViewSort(parseAlbumView(new URLSearchParams()));
      expect(sort.sortBy.equals(AlbumItemSortBy.createdAt)).toBe(true);
      expect(sort.sortDir.equals(SortDir.desc)).toBe(true);
    });
  });

  describe('buildAlbumMediaItemPath', () => {
    it('carries only the album for the default view', () => {
      expect(
        buildAlbumMediaItemPath('m1', 'a1', {
          sortBy: AlbumItemSortBy.createdAt,
          sortDir: SortDir.desc,
        }),
      ).toBe('/media/m1?album=a1');
    });

    it('carries sortBy and sort when they differ from the defaults', () => {
      const path = buildAlbumMediaItemPath('m1', 'a1', {
        sortBy: AlbumItemSortBy.takenAt,
        sortDir: SortDir.asc,
      });
      expect(path).toBe('/media/m1?album=a1&sortBy=takenAt&sort=asc');
      const view = parseAlbumView(new URL(path, 'http://x').searchParams);
      expect(view.sortBy.equals(AlbumItemSortBy.takenAt)).toBe(true);
      expect(view.sortDir.equals(SortDir.asc)).toBe(true);
    });
  });
});
