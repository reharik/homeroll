import { useQuery } from '@apollo/client/react';
import { useCallback, useMemo, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { gallerySourceFromSearchParams } from '../features/gallery/gallerySource';
import { MediaItemDetailPanel } from '../features/media/MediaItemDetailPanel';
import { MediaItemViewerScreen } from '../features/media/viewer/MediaItemViewerScreen';
import { ViewerMediaItemDetailDocument } from '../graphql/generated/types';
import { getQueryRenderState } from '../hooks/getQueryRenderState';
import { useUnseenCommentsForVisit } from '../hooks/useUnseenCommentsForVisit';
import { NotFoundState } from '../ui/NotFoundState';
import { Toast } from '../ui/Toast';
import type { MediaItemDetailVM } from '../viewModels/';

const buildItemPath = (mediaItemId: string): string => `/media/${mediaItemId}`;

const getImageAlt = (mediaItem: MediaItemDetailVM): string =>
  mediaItem.title?.trim() || mediaItem.originalFileName?.trim() || mediaItem.kind.display;

export const MediaItemScreen = () => {
  const { mediaId } = useParams<{ mediaId: string }>();
  // `?album=<id>[&group&sort]` → that album in that view; no `album` → the library.
  const [searchParams] = useSearchParams();
  const gallerySource = useMemo(() => gallerySourceFromSearchParams(searchParams), [searchParams]);

  const isCommentUnseen = useUnseenCommentsForVisit(mediaId);

  const query = useQuery(ViewerMediaItemDetailDocument, {
    variables: { mediaItemId: mediaId ?? '' },
    skip: !mediaId,
    fetchPolicy: 'cache-first',
    nextFetchPolicy: 'cache-first',
  });

  const { data: mediaItem, content } = getQueryRenderState({
    query,
    select: (data) => data.viewer?.mediaItem,
  });
  const [showSaveToast, setShowSaveToast] = useState(false);

  const handleAfterSave = useCallback(async (): Promise<void> => {
    if (mediaId != null && mediaId !== '') {
      await query.refetch({ mediaItemId: mediaId });
    }
    setShowSaveToast(true);
  }, [mediaId, query]);

  // Settled with a null item = missing or not visible to this viewer (the API doesn't
  // distinguish). getQueryRenderState yields no content for that case.
  const isNotFound = query.data != null && query.data.viewer?.mediaItem == null;

  return (
    <>
      {showSaveToast ? <Toast onDismiss={() => setShowSaveToast(false)} /> : null}
      <MediaItemViewerScreen
        mediaId={mediaId}
        gallerySource={gallerySource}
        mediaItem={mediaItem}
        unresolvedView={isNotFound ? <NotFoundState /> : content}
        detail={{ query, document: ViewerMediaItemDetailDocument, typename: 'MediaItem' }}
        buildItemPath={buildItemPath}
        getImageAlt={getImageAlt}
        canReact
        mobileCloseButton="always"
        renderDetailPanel={(slot) => (
          <MediaItemDetailPanel
            ref={slot.panelRef}
            mediaItem={slot.mediaItem}
            isCommentUnseen={isCommentUnseen}
            onDismissScreen={slot.onDismissScreen}
            onSaved={handleAfterSave}
            onEditingSessionChange={slot.onEditingSessionChange}
            activeMobileSheet={slot.activeMobileSheet}
            onCloseMobileSheet={slot.onCloseMobileSheet}
            onRequestOpenInfoSheet={slot.onRequestOpenInfoSheet}
            download={slot.download}
          />
        )}
      />
    </>
  );
};
