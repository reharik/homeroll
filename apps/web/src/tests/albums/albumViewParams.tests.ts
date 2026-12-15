import { AlbumItemSortBy, SortDir } from '@packages/contracts';
import {
  albumViewSort,
  buildAlbumMediaItemPath,
  parseAlbumView,
  withAlbumView,
} from '../../features/albums/albumViewParams';

describe('albumViewParams', () => {
  describe('parseAlbumView', () => {
    it('defaults to ungrouped, newest first', () => {
      const view = parseAlbumView(new URLSearchParams());
      expect(view.groupBy).toBe('ungrouped');
      expect(view.sortDir.equals(SortDir.desc)).toBe(true);
    });

    it('reads group=takenDate and sort=asc', () => {
      const view = parseAlbumView(new URLSearchParams('group=takenDate&sort=asc'));
      expect(view.groupBy).toBe('takenDate');
      expect(view.sortDir.equals(SortDir.asc)).toBe(true);
    });

    it('treats unknown values as the defaults', () => {
      const view = parseAlbumView(new URLSearchParams('group=nope&sort=sideways'));
      expect(view.groupBy).toBe('ungrouped');
      expect(view.sortDir.equals(SortDir.desc)).toBe(true);
    });
  });

  describe('withAlbumView', () => {
    it('omits defaults and keeps unrelated params', () => {
      const params = withAlbumView(new URLSearchParams('group=takenDate&sort=asc&x=1'), {
        groupBy: 'ungrouped',
        sortDir: SortDir.desc,
      });
      expect(params.toString()).toBe('x=1');
    });

    it('round-trips through parseAlbumView', () => {
      const view = { groupBy: 'takenDate' as const, sortDir: SortDir.asc };
      const parsed = parseAlbumView(withAlbumView(new URLSearchParams(), view));
      expect(parsed.groupBy).toBe('takenDate');
      expect(parsed.sortDir.equals(SortDir.asc)).toBe(true);
    });
  });

  describe('albumViewSort', () => {
    it('maps ungrouped to createdAt and takenDate to takenAt', () => {
      expect(
        albumViewSort({ groupBy: 'ungrouped', sortDir: SortDir.desc }).sortBy.equals(
          AlbumItemSortBy.createdAt,
        ),
      ).toBe(true);
      expect(
        albumViewSort({ groupBy: 'takenDate', sortDir: SortDir.desc }).sortBy.equals(
          AlbumItemSortBy.takenAt,
        ),
      ).toBe(true);
    });
  });

  describe('buildAlbumMediaItemPath', () => {
    it('carries only the album for the default view', () => {
      expect(
        buildAlbumMediaItemPath('m1', 'a1', { groupBy: 'ungrouped', sortDir: SortDir.desc }),
      ).toBe('/media/m1?album=a1');
    });

    it('carries group and sort when they differ from the defaults', () => {
      const path = buildAlbumMediaItemPath('m1', 'a1', {
        groupBy: 'takenDate',
        sortDir: SortDir.asc,
      });
      expect(path).toBe('/media/m1?album=a1&group=takenDate&sort=asc');
      const view = parseAlbumView(new URL(path, 'http://x').searchParams);
      expect(view.groupBy).toBe('takenDate');
      expect(view.sortDir.equals(SortDir.asc)).toBe(true);
    });
  });
});
