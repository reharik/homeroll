import { SortDir } from '@packages/contracts';
import { gallerySourceFromSearchParams } from '../../features/gallery/gallerySource';

describe('gallerySourceFromSearchParams', () => {
  it('is the library without an album param', () => {
    expect(gallerySourceFromSearchParams(new URLSearchParams())).toEqual({ kind: 'library' });
  });

  it('is the library for an empty album param', () => {
    expect(gallerySourceFromSearchParams(new URLSearchParams('album='))).toEqual({
      kind: 'library',
    });
  });

  it('is the album, in the default view, for album alone', () => {
    const source = gallerySourceFromSearchParams(new URLSearchParams('album=a1'));
    expect(source.kind).toBe('album');
    if (source.kind !== 'album') return;
    expect(source.albumId).toBe('a1');
    expect(source.view.groupBy).toBe('ungrouped');
    expect(source.view.sortDir.equals(SortDir.desc)).toBe(true);
  });

  it('carries the album view from group and sort', () => {
    const source = gallerySourceFromSearchParams(
      new URLSearchParams('album=a1&group=takenDate&sort=asc'),
    );
    if (source.kind !== 'album') throw new Error('expected an album source');
    expect(source.view.groupBy).toBe('takenDate');
    expect(source.view.sortDir.equals(SortDir.asc)).toBe(true);
  });
});
