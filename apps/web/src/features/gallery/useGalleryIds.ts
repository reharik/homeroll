import { skipToken, useQuery } from '@apollo/client/react';
import {
  PublicAlbumMediaItemIdsDocument,
  ViewerAlbumMediaItemIdsDocument,
  ViewerLibraryMediaItemIdsDocument,
} from '../../graphql/generated/types';
import { albumViewSort } from '../albums/albumViewParams';
import { libraryViewSort } from '../media/libraryViewParams';
import { PUBLIC_ALBUM_GALLERY_SORT, type GallerySource } from './gallerySource';

/**
 * The server ignores pageInfo on the id fields and returns the whole list (capped at
 * 10,000); the input still requires one, so send the cap.
 */
const ALL_IDS_PAGE_INFO = { limit: 10000, offset: 0 };

const PUBLIC_QUERY_CONTEXT = { accessMode: 'public' as const };

/**
 * The media viewer's own ordered id list for its source, independent of what the grid has
 * paged in. `no-cache`: the result lives only in this hook's query state and never writes to
 * (or reads from) the grids' cache entries. Next and prev stay on the same route element with
 * the same search params, so the hook stays mounted and the list is fetched once per visit.
 *
 * Returns undefined while loading, on error, or when the source isn't visible to the user;
 * the viewer then simply has no navigation.
 */
export const useGalleryIds = (source: GallerySource): string[] | undefined => {
  const library = useQuery(
    ViewerLibraryMediaItemIdsDocument,
    source.kind === 'library'
      ? {
          variables: {
            collectionInfo: { pageInfo: ALL_IDS_PAGE_INFO, ...libraryViewSort(source.view) },
          },
          fetchPolicy: 'no-cache',
        }
      : skipToken,
  );

  const album = useQuery(
    ViewerAlbumMediaItemIdsDocument,
    source.kind === 'album'
      ? {
          variables: {
            albumId: source.albumId,
            collectionInfo: { pageInfo: ALL_IDS_PAGE_INFO, ...albumViewSort(source.view) },
          },
          fetchPolicy: 'no-cache',
        }
      : skipToken,
  );

  const publicAlbum = useQuery(
    PublicAlbumMediaItemIdsDocument,
    source.kind === 'publicAlbum'
      ? {
          variables: {
            collectionInfo: { pageInfo: ALL_IDS_PAGE_INFO, ...PUBLIC_ALBUM_GALLERY_SORT },
          },
          fetchPolicy: 'no-cache',
          context: PUBLIC_QUERY_CONTEXT,
        }
      : skipToken,
  );

  switch (source.kind) {
    case 'library':
      return library.data?.viewer?.mediaItemIds.nodes;
    case 'album':
      return album.data?.viewer?.album?.mediaItemIds.nodes;
    case 'publicAlbum':
      return publicAlbum.data?.publicAccess?.album.mediaItemIds.nodes;
  }
};
