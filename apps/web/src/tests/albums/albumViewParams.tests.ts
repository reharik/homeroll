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

    it('a field with no direction opens in its own defaultDir', () => {
      const view = parseAlbumView(new URLSearchParams('sortBy=fileName'));
      expect(view.sortBy.equals(AlbumItemSortBy.fileName)).toBe(true);
      expect(view.sortDir.equals(SortDir.asc)).toBe(true);
    });

    // URLs the previous rules wrote (direction omitted = desc for every field; only `sort=asc`
    // was ever written). All keep their view except a non-default field left at desc.
    it.each([
      ['', 'createdAt', 'desc'],
      ['sort=asc', 'createdAt', 'asc'],
      ['sortBy=fileName&sort=asc', 'fileName', 'asc'],
      ['sortBy=takenAt&sort=asc', 'takenAt', 'asc'],
    ])('old link "%s" still opens %s %s', (query, sortBy, sortDir) => {
      const view = parseAlbumView(new URLSearchParams(query));
      expect([view.sortBy.key, view.sortDir.key]).toEqual([sortBy, sortDir]);
    });

    it.each([['sortBy=fileName'], ['sortBy=takenAt']])(
      'old link "%s" (was desc) now opens ascending, the field default',
      (query) => {
        expect(parseAlbumView(new URLSearchParams(query)).sortDir.key).toBe('asc');
      },
    );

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

    it("omits the direction when it is the field's own defaultDir, writes it otherwise", () => {
      const write = (sortBy: AlbumItemSortBy, sortDir: SortDir): string =>
        withAlbumView(new URLSearchParams(), { sortBy, sortDir }).toString();
      expect(write(AlbumItemSortBy.createdAt, SortDir.desc)).toBe('');
      expect(write(AlbumItemSortBy.createdAt, SortDir.asc)).toBe('sort=asc');
      expect(write(AlbumItemSortBy.fileName, SortDir.asc)).toBe('sortBy=fileName');
      expect(write(AlbumItemSortBy.fileName, SortDir.desc)).toBe('sortBy=fileName&sort=desc');
      expect(write(AlbumItemSortBy.takenAt, SortDir.asc)).toBe('sortBy=takenAt');
      expect(write(AlbumItemSortBy.takenAt, SortDir.desc)).toBe('sortBy=takenAt&sort=desc');
    });

    it('round-trips every field and direction through parseAlbumView', () => {
      for (const sortBy of AlbumItemSortBy.items()) {
        for (const sortDir of SortDir.items()) {
          const parsed = parseAlbumView(withAlbumView(new URLSearchParams(), { sortBy, sortDir }));
          expect([parsed.sortBy.key, parsed.sortDir.key]).toEqual([sortBy.key, sortDir.key]);
        }
      }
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
        sortDir: SortDir.desc,
      });
      expect(path).toBe('/media/m1?album=a1&sortBy=takenAt&sort=desc');
      const view = parseAlbumView(new URL(path, 'http://x').searchParams);
      expect(view.sortBy.equals(AlbumItemSortBy.takenAt)).toBe(true);
      expect(view.sortDir.equals(SortDir.desc)).toBe(true);
    });
  });
});
