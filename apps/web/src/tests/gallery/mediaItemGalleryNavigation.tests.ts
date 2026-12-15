import { getGalleryNavigation } from '../../features/gallery/mediaItemGalleryNavigation';

const ids = ['a', 'b', 'c'];

describe('getGalleryNavigation', () => {
  it('steps both ways from a middle item', () => {
    expect(
      getGalleryNavigation({ galleryIds: ids, mediaId: 'b', isEditingDetails: false }),
    ).toEqual({ enabled: true, currentIndex: 1, previousId: 'a', nextId: 'c' });
  });

  it('has no previous on the first item (no wrap-around)', () => {
    expect(
      getGalleryNavigation({ galleryIds: ids, mediaId: 'a', isEditingDetails: false }),
    ).toEqual({ enabled: true, currentIndex: 0, previousId: undefined, nextId: 'b' });
  });

  it('has no next on the last item (no wrap-around)', () => {
    expect(
      getGalleryNavigation({ galleryIds: ids, mediaId: 'c', isEditingDetails: false }),
    ).toEqual({ enabled: true, currentIndex: 2, previousId: 'b', nextId: undefined });
  });

  it('is disabled when the current item is not in the list', () => {
    expect(
      getGalleryNavigation({ galleryIds: ids, mediaId: 'zzz', isEditingDetails: false }),
    ).toEqual({ enabled: false });
  });

  it('is disabled for a single-item list', () => {
    expect(
      getGalleryNavigation({ galleryIds: ['a'], mediaId: 'a', isEditingDetails: false }),
    ).toEqual({ enabled: false });
  });

  it('is disabled while the list has not loaded', () => {
    expect(
      getGalleryNavigation({ galleryIds: undefined, mediaId: 'a', isEditingDetails: false }),
    ).toEqual({ enabled: false });
  });

  it('is disabled while editing details', () => {
    expect(getGalleryNavigation({ galleryIds: ids, mediaId: 'b', isEditingDetails: true })).toEqual(
      { enabled: false },
    );
  });

  it('is disabled without a current id', () => {
    expect(getGalleryNavigation({ galleryIds: ids, mediaId: '', isEditingDetails: false })).toEqual(
      { enabled: false },
    );
  });
});
