import { useFragment } from '@apollo/client/react';
import { Operation } from '@packages/contracts';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';
import { MediaItemCommentCountFragmentDoc } from '../../graphql/generated/types';
import type { MediaItemDetailVM } from '../../viewModels/';
import { hasRailSubstantiveContent } from './detail/hasRailSubstantiveContent';
import { MediaItemDetailPanelShell } from './detail/MediaItemDetailPanelShell';
import { MediaItemDetailRailFields } from './detail/MediaItemDetailRailFields';
import { MediaItemDetailRailReactions } from './detail/MediaItemDetailRailReactions';
import { CommentsSection } from './detail/mobileMetadataLayout';

import { CommentsForViewerMediaItemContainer } from './CommentsForViewerMediaItemContainer';
import { buildPhotoDetailRows } from './detail/photoDetailRows';
import { PhotoDetailsDisclosure } from './detail/PhotoDetailsDisclosure';
import { MediaItemDetailForm } from './MediaItemDetailForm';
import type {
  MobileViewerSheet,
  ViewerDetailPanelHandle,
  ViewerDownload,
} from './viewer/mediaViewerTypes';

export type MediaItemDetailPanelProps = {
  mediaItem: MediaItemDetailVM | undefined;
  /** Which comments get an unseen dot; see useUnseenCommentsForVisit. */
  isCommentUnseen: (commentId: string) => boolean;
  onDismissScreen: () => void;
  onSaved: () => Promise<void>;
  /** Notified synchronously when the user enters or leaves detail editing (e.g. to block gallery navigation). */
  onEditingSessionChange?: (isEditing: boolean) => void;
  activeMobileSheet?: MobileViewerSheet;
  onCloseMobileSheet?: () => void;
  onRequestOpenInfoSheet?: () => void;
  /** From the viewer screen's slot; set only when the item allows download. */
  download?: ViewerDownload;
};

export const MediaItemDetailPanel = forwardRef<ViewerDetailPanelHandle, MediaItemDetailPanelProps>(
  (
    {
      mediaItem,
      isCommentUnseen,
      onDismissScreen,
      onSaved,
      onEditingSessionChange,
      activeMobileSheet = 'none',
      onCloseMobileSheet,
      onRequestOpenInfoSheet,
      download,
    },
    ref,
  ) => {
    const [isEditingDetails, setIsEditingDetails] = useState(false);
    const onEditingSessionChangeRef = useRef(onEditingSessionChange);
    onEditingSessionChangeRef.current = onEditingSessionChange;

    const { data: commentCountData, complete: commentCountKnown } = useFragment({
      fragment: MediaItemCommentCountFragmentDoc,
      fragmentName: 'MediaItemCommentCount',
      from: {
        __typename: 'MediaItem',
        id: mediaItem?.id ?? '',
      },
    });

    useEffect(() => {
      setIsEditingDetails(false);
      onEditingSessionChangeRef.current?.(false);
    }, [mediaItem?.id]);

    const endEditingSession = useCallback((): void => {
      setIsEditingDetails(false);
      onEditingSessionChangeRef.current?.(false);
    }, []);

    const openEditDetails = useCallback((): void => {
      setIsEditingDetails(true);
      onEditingSessionChangeRef.current?.(true);
      onRequestOpenInfoSheet?.();
    }, [onRequestOpenInfoSheet]);

    const handleCloseRequest = useCallback((): void => {
      if (isEditingDetails) {
        endEditingSession();
        return;
      }
      onDismissScreen();
    }, [endEditingSession, isEditingDetails, onDismissScreen]);

    const handleSheetDismiss = useCallback((): void => {
      if (isEditingDetails) {
        endEditingSession();
      }
    }, [endEditingSession, isEditingDetails]);

    const handleMobileSheetClose = useCallback((): void => {
      handleSheetDismiss();
      onCloseMobileSheet?.();
    }, [handleSheetDismiss, onCloseMobileSheet]);

    useImperativeHandle(ref, () => ({ handleCloseRequest, handleSheetDismiss }), [
      handleCloseRequest,
      handleSheetDismiss,
    ]);

    if (mediaItem == null) {
      return null;
    }

    const canEdit = mediaItem.operations.includes(Operation.editMediaItem);
    const canComment = mediaItem.operations.includes(Operation.comment);

    const photoDetailRows = buildPhotoDetailRows(mediaItem);

    const commentTotalCount = commentCountData?.comments?.totalCount;
    const expandPhotoDetailsByDefault =
      commentCountKnown &&
      !hasRailSubstantiveContent({
        title: mediaItem.title,
        description: mediaItem.description,
        reactionTotal: mediaItem.reactionCounts.total,
        commentCount: commentTotalCount ?? 0,
      });
    const photoDetailsDisclosureKey = commentCountKnown
      ? `${mediaItem.id}-comments-known`
      : `${mediaItem.id}-comments-pending`;

    const photoDetails = (
      <PhotoDetailsDisclosure
        key={photoDetailsDisclosureKey}
        rows={photoDetailRows}
        defaultExpanded={commentCountKnown ? expandPhotoDetailsByDefault : false}
      />
    );

    const railFields = (
      <MediaItemDetailRailFields
        mediaItem={mediaItem}
        canEdit={canEdit}
        isEditingDetails={isEditingDetails}
        onOpenEdit={openEditDetails}
        editForm={
          isEditingDetails ? (
            <MediaItemDetailForm
              mediaItem={mediaItem}
              onSaved={onSaved}
              onFinishEditing={endEditingSession}
            />
          ) : undefined
        }
      />
    );

    const reactions = (
      <MediaItemDetailRailReactions
        mediaItemId={mediaItem.id}
        reactionCounts={mediaItem.reactionCounts}
        viewerReactions={mediaItem.viewerReactions}
        onRefetch={onSaved}
      />
    );

    const comments = (
      <CommentsSection>
        <CommentsForViewerMediaItemContainer
          mediaItemId={mediaItem.id}
          canComment={canComment}
          isCommentUnseen={isCommentUnseen}
          layout="rail"
        />
      </CommentsSection>
    );

    const conversation = (
      <>
        {reactions}
        {comments}
      </>
    );

    return (
      <MediaItemDetailPanelShell
        activeMobileSheet={activeMobileSheet}
        onCloseMobileSheet={handleMobileSheetClose}
        onClose={handleCloseRequest}
        download={download}
        infoSheetAriaLabel="Media Item information"
        descriptive={
          <>
            {railFields}
            {photoDetails}
          </>
        }
        sheetConversation={conversation}
        railConversation={conversation}
      />
    );
  },
);

MediaItemDetailPanel.displayName = 'MediaItemDetailPanel';
