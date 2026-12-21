import { AlbumItemSortBy, MediaItemSortBy, SortDir } from '@packages/contracts';
import { gallerySourceFromSearchParams } from '../../features/gallery/gallerySource';

describe('gallerySourceFromSearchParams', () => {
  it('is the library, in the default view, without an album param', () => {
    const source = gallerySourceFromSearchParams(new URLSearchParams());
    if (source.kind !== 'library') throw new Error('expected a library source');
    expect(source.view.sortBy.equals(MediaItemSortBy.takenAt)).toBe(true);
  });

  it('is the library for an empty album param', () => {
    expect(gallerySourceFromSearchParams(new URLSearchParams('album=')).kind).toBe('library');
  });

  it('carries the library view from sortBy', () => {
    const source = gallerySourceFromSearchParams(new URLSearchParams('sortBy=createdAt'));
    if (source.kind !== 'library') throw new Error('expected a library source');
    expect(source.view.sortBy.equals(MediaItemSortBy.createdAt)).toBe(true);
  });

  it('is the album, in the default view, for album alone', () => {
    const source = gallerySourceFromSearchParams(new URLSearchParams('album=a1'));
    expect(source.kind).toBe('album');
    if (source.kind !== 'album') return;
    expect(source.albumId).toBe('a1');
    expect(source.view.sortBy.equals(AlbumItemSortBy.createdAt)).toBe(true);
    expect(source.view.sortDir.equals(SortDir.desc)).toBe(true);
  });

  it('carries the album view from sortBy and sort', () => {
    const source = gallerySourceFromSearchParams(
      new URLSearchParams('album=a1&sortBy=takenAt&sort=asc'),
    );
    if (source.kind !== 'album') throw new Error('expected an album source');
    expect(source.view.sortBy.equals(AlbumItemSortBy.takenAt)).toBe(true);
    expect(source.view.sortDir.equals(SortDir.asc)).toBe(true);
  });
});
