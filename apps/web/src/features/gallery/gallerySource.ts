import { AlbumItemSortBy, SortDir } from '@packages/contracts';
import { parseAlbumView, VIEWER_ALBUM_PARAM, type AlbumView } from '../albums/albumViewParams';
import { parseLibraryView, type LibraryView } from '../media/libraryViewParams';

/**
 * Which collection the media viewer walks with next/prev, read from the viewer URL alone so
 * a tile click, a reload and a pasted or emailed link all behave the same:
 * - `/shared/:token/media/:id` → the public album
 * - `/media/:id?album=<albumId>[&sortBy&sort]` → that album, in that view
 * - `/media/:id[?sortBy]` → the library, in that view
 */
export type GallerySource =
  | { kind: 'library'; view: LibraryView }
  | { kind: 'album'; albumId: string; view: AlbumView }
  | { kind: 'publicAlbum' };

/** The public album grid's sort (PublicAlbumScreen). The viewer walks it in this order too. */
export const PUBLIC_ALBUM_GALLERY_SORT = {
  sortBy: AlbumItemSortBy.createdAt,
  sortDir: SortDir.asc,
};

/** Source for the signed-in viewer route, from its search params. */
export const gallerySourceFromSearchParams = (params: URLSearchParams): GallerySource => {
  const albumId = params.get(VIEWER_ALBUM_PARAM);
  if (albumId != null && albumId !== '') {
    return { kind: 'album', albumId, view: parseAlbumView(params) };
  }
  return { kind: 'library', view: parseLibraryView(params) };
};
