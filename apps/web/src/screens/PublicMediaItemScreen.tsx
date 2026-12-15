import { useQuery } from '@apollo/client/react';
import { useCallback } from 'react';
import { useParams } from 'react-router-dom';
import type { GallerySource } from '../features/gallery/gallerySource';
import { PublicMediaItemDetailPanel } from '../features/media/PublicMediaItemDetailPanel';
import { MediaItemViewerScreen } from '../features/media/viewer/MediaItemViewerScreen';
import { publicOwnerName } from '../features/public/publicOwnerName';
import { PublicMediaItemDetailDocument } from '../graphql/generated/types';
import { getQueryRenderState } from '../hooks/getQueryRenderState';
import type { PublicMediaItemSummaryVM } from '../viewModels/';
import { resolvePublicQueryView } from './public/resolvePublicQueryView';

const PUBLIC_DETAIL_QUERY_CONTEXT = { accessMode: 'public' as const };
/** A public link always walks its one album, in the public grid's order. */
const PUBLIC_GALLERY_SOURCE: GallerySource = { kind: 'publicAlbum' };

const getImageAlt = (mediaItem: PublicMediaItemSummaryVM): string =>
  mediaItem.title?.trim() || mediaItem.kind.display;

export const PublicMediaItemScreen = () => {
  const { mediaId, token } = useParams<{ mediaId: string; token: string }>();
  const query = useQuery(PublicMediaItemDetailDocument, {
    variables: { mediaItemId: mediaId ?? '' },
    skip: !mediaId,
    fetchPolicy: 'cache-first',
    nextFetchPolicy: 'cache-first',
    context: PUBLIC_DETAIL_QUERY_CONTEXT,
  });

  const { data: mediaItem, content } = getQueryRenderState({
    query,
    select: (data) => data.publicAccess?.mediaItem,
  });

  const buildItemPath = useCallback(
    (mediaItemId: string): string => `/shared/${token}/media/${mediaItemId}`,
    [token],
  );

  const album = query.data?.publicAccess?.album;
  const isMediaUnavailable = query.data != null && query.data.publicAccess?.mediaItem == null;

  return (
    <MediaItemViewerScreen
      mediaId={mediaId}
      gallerySource={PUBLIC_GALLERY_SOURCE}
      mediaItem={mediaItem}
      unresolvedView={resolvePublicQueryView({
        query,
        content,
        isUnavailable: isMediaUnavailable,
      })}
      detail={{
        query,
        document: PublicMediaItemDetailDocument,
        context: PUBLIC_DETAIL_QUERY_CONTEXT,
        typename: 'PublicMediaItem',
      }}
      buildItemPath={buildItemPath}
      getImageAlt={getImageAlt}
      canReact={false}
      mobileCloseButton="withGallery"
      frontDoorOffer={
        album != null ? { albumId: album.id, ownerName: publicOwnerName(album.owner) } : undefined
      }
      renderDetailPanel={(slot) => (
        <PublicMediaItemDetailPanel
          mediaItem={slot.mediaItem}
          onDismissScreen={slot.onDismissScreen}
          activeMobileSheet={slot.activeMobileSheet}
          onCloseMobileSheet={slot.onCloseMobileSheet}
          offer={slot.offer}
          download={slot.download}
        />
      )}
    />
  );
};
