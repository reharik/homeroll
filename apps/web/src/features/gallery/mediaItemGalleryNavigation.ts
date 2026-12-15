export type GalleryNavigation =
  | { enabled: false }
  | {
      enabled: true;
      currentIndex: number;
      /** Absent on the first item: the start of the list is the start of the collection. */
      previousId?: string;
      /** Absent on the last item: the end of the list is the end of the collection. */
      nextId?: string;
    };

/**
 * Where next/prev lead from the current item. No wrap-around: the ends of the list are real
 * ends. Disabled while editing, while the list hasn't loaded, when the current item isn't in
 * it (the item still displays; there's just nowhere to step), or when it's the only item.
 */
export const getGalleryNavigation = (params: {
  galleryIds?: string[];
  mediaId?: string;
  isEditingDetails: boolean;
}): GalleryNavigation => {
  const { galleryIds, mediaId, isEditingDetails } = params;

  if (isEditingDetails || galleryIds == null || mediaId == null || mediaId === '') {
    return { enabled: false };
  }

  const currentIndex = galleryIds.indexOf(mediaId);
  if (currentIndex === -1) {
    return { enabled: false };
  }

  const previousId = currentIndex > 0 ? galleryIds[currentIndex - 1] : undefined;
  const nextId = currentIndex < galleryIds.length - 1 ? galleryIds[currentIndex + 1] : undefined;
  if (previousId == null && nextId == null) {
    return { enabled: false };
  }

  return { enabled: true, currentIndex, previousId, nextId };
};
