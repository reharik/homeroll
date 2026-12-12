import { useApolloClient, useQuery } from '@apollo/client/react';
import { EntityType, Operation } from '@packages/contracts';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import {
  AddMediaItemsToAlbumDocument,
  type AddMediaItemsToAlbumMutation,
  DeleteMediaItemsDocument,
  type DeleteMediaItemsMutation,
  ViewerAlbumsDocument,
} from '../../graphql/generated/types';
import { PagingState } from '../../hooks/getPaginatedQueryRenderState';
import { useAppMutationState } from '../../hooks/useAppMutation';
import { useDownloadMedia } from '../../hooks/useDownloadMedia';
import { useInAppNotification } from '../../hooks/useInAppNotification';
import { useMultiSelectGallery } from '../../hooks/useMultiSelectGallery';
import { AppModal } from '../../ui/AppModal';
import { ConfirmationModal } from '../../ui/ConfirmationModal';
import { EmptyState } from '../../ui/EmptyState';
import { HeroIllustration } from '../../ui/HeroIllustration';
import { Toast } from '../../ui/Toast';
import { MediaItemSummaryVM } from '../../viewModels/';
import { AddItemsToAlbum } from '../gallery/AddItemsToAlbum';
import { GrantMediaItemShareModal } from '../sharing/GrantMediaItemShareModal';
import { LIBRARY_GRID_COLUMNS } from './grid/gridColumns';
import { NamedGroupStrategy } from './grid/groupBy/groupByStrategyTypes';
import { makeDateStrategy } from './grid/groupBy/makeDateStrategy';
import { MediaGrid } from './grid/MediaGrid';
import { MediaGridTile } from './grid/MediaGridTile';
import { mediaGridRestorationKeys } from './grid/useMediaGridScrollRestoration';
import {
  LIBRARY_SELECTION_TOOLBAR_SLOT_HEIGHT,
  LibrarySelectionToolbar,
} from './library/LibrarySelectionToolbar';
import { UploadMediaButton } from './UploadMediaButton';

type LibrarySectionProps = {
  nodes: MediaItemSummaryVM[];
  reloadData: () => void;
  paging: PagingState;
};

const groupByStrategy: NamedGroupStrategy<MediaItemSummaryVM> = makeDateStrategy(
  'takenDate',
  (n) => n.takenAt,
);
export const LibrarySection = ({ nodes, paging, reloadData }: LibrarySectionProps) => {
  const scrollRootRef = useRef<HTMLDivElement>(null);
  const client = useApolloClient();
  const { isTargetUnseen } = useInAppNotification();
  const [addToAlbumOpen, setAddToAlbumOpen] = useState(false);
  const [deleteMediaOpen, setDeleteMediaOpen] = useState(false);
  const [shareMediaOpen, setShareMediaOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | undefined>(undefined);
  const { isLoading, errors, execute } = useAppMutationState();
  const {
    isLoading: isDeleteLoading,
    errors: deleteErrors,
    execute: executeDelete,
  } = useAppMutationState();

  const albumsQuery = useQuery(ViewerAlbumsDocument, {
    skip: !addToAlbumOpen,
    fetchPolicy: 'cache-first',
  });

  const {
    download,
    isLoading: isDownloading,
    error: downloadError,
    clearError: clearDownloadError,
  } = useDownloadMedia();

  const dismissToast = useCallback((): void => {
    setToastMessage(undefined);
  }, []);

  // Download errors (e.g. over the bulk cap) surface in the same toast as the other
  // selection actions' errors.
  useEffect(() => {
    if (downloadError != null) {
      setToastMessage(downloadError);
      clearDownloadError();
    }
  }, [downloadError, clearDownloadError]);

  const albumOptions = useMemo(
    () =>
      albumsQuery.data?.viewer?.albums.nodes.map((n) => ({
        id: n.id,
        title: n.title,
      })) ?? [],
    [albumsQuery.data],
  );
  const selectableActions = [
    {
      operation: Operation.grantMediaItemAlbumAuthorization,
      label: 'Share',
      onAction: () => setShareMediaOpen(true),
    },
    {
      label: 'Add to album',
      onAction: () => setAddToAlbumOpen(true),
    },
    {
      operation: Operation.download,
      label: 'Download',
      onAction: () => {
        if (!isDownloading) {
          void download(selectedItems);
        }
      },
    },
    {
      operation: Operation.deleteMediaItem,
      label: 'Delete from library',
      onAction: () => setDeleteMediaOpen(true),
    },
  ];

  const {
    multiSelectProps,
    selectedIds,
    selectedItems,
    availableActions,
    clearSelection,
    selectionCount,
  } = useMultiSelectGallery({
    nodes,
    actions: selectableActions,
  });

  const submitDeleteMedia = async (): Promise<void> => {
    const result = await executeDelete(
      {
        mutation: DeleteMediaItemsDocument,
        variables: {
          input: { mediaItemIds: selectedIds },
        },
      },
      (data: DeleteMediaItemsMutation) => data.deleteMediaItems,
    );

    if (result.success) {
      setDeleteMediaOpen(false);
      clearSelection();
      void reloadData();
      await client.refetchQueries({ include: [ViewerAlbumsDocument] });
    }
  };

  const submitAddToAlbum = async (input: { albumId?: string; newAlbum?: { title: string } }) => {
    const result = await execute(
      {
        mutation: AddMediaItemsToAlbumDocument,
        variables: {
          input: {
            mediaItemIds: selectedIds,
            ...input,
          },
        },
      },
      (data: AddMediaItemsToAlbumMutation) => data.AddMediaItemsToAlbum,
    );

    if (result.success) {
      const addedCount = selectedIds.length;
      setAddToAlbumOpen(false);
      clearSelection();
      setToastMessage(
        addedCount === 1 ? 'Added 1 item to album' : `Added ${addedCount} items to album`,
      );
      await client.refetchQueries({ include: [ViewerAlbumsDocument] });
      return;
    }

    setToastMessage(result.errors[0]?.message ?? "Couldn't add items to album");
  };

  const groupedSections = useMemo(() => groupByStrategy.group(nodes), [nodes]);

  return (
    <Container>
      {toastMessage ? <Toast message={toastMessage} onDismiss={dismissToast} /> : null}
      <ToolbarSlot $active={selectionCount > 0}>
        {selectionCount > 0 ? (
          <LibrarySelectionToolbar
            count={selectionCount}
            onCancel={clearSelection}
            availableActions={availableActions}
            isDownloading={isDownloading}
          />
        ) : null}
      </ToolbarSlot>
      <ScrollArea ref={scrollRootRef}>
        {nodes.length === 0 ? (
          <EmptyStateWrap>
            <EmptyState
              illustration={<HeroIllustration />}
              title="No media yet"
              text="Upload your first media to start building your family gallery"
              action={<UploadMediaButton />}
            />
          </EmptyStateWrap>
        ) : (
          <GridWrap>
            <MediaGrid
              nodes={nodes}
              paging={paging}
              scrollRootRef={scrollRootRef}
              scrollRestorationKey={mediaGridRestorationKeys.library}
              multiSelectProps={multiSelectProps}
              selectableActions={selectableActions}
              selectionActive={selectionCount > 0}
              columnCounts={LIBRARY_GRID_COLUMNS}
              groupedSections={groupedSections}
              renderItem={(item, ctx) => (
                <MediaGridTile
                  item={item}
                  mediaGalleryIds={ctx.mediaGalleryIds}
                  canReact
                  onReactionsRefetch={reloadData}
                  hasUnseen={isTargetUnseen(EntityType.mediaItem, item.id)}
                />
              )}
            />
          </GridWrap>
        )}
      </ScrollArea>
      {addToAlbumOpen && (
        <AppModal
          onClose={() => setAddToAlbumOpen(false)}
          title={`Add ${selectedIds.length} ${selectedIds.length === 1 ? 'item' : 'items'} to an album`}
        >
          <AddItemsToAlbum
            onClose={() => setAddToAlbumOpen(false)}
            albumOptions={albumOptions}
            albumsLoading={albumsQuery.loading}
            isSubmitting={isLoading}
            mutationErrors={errors}
            onSubmit={async (target) => {
              if (target.kind === 'existing') {
                await submitAddToAlbum({ albumId: target.albumId });
              } else {
                await submitAddToAlbum({ newAlbum: { title: target.title } });
              }
            }}
          />
        </AppModal>
      )}
      {deleteMediaOpen && (
        <ConfirmationModal
          onClose={() => setDeleteMediaOpen(false)}
          onConfirm={submitDeleteMedia}
          title="Delete from library?"
          body={
            selectedIds.length === 1
              ? 'This item will be removed from your library and from any albums it appears in. This cannot be undone.'
              : `These ${selectedIds.length} items will be removed from your library and from any albums they appear in. This cannot be undone.`
          }
          confirmLabel="Delete"
          confirmingLabel="Deleting..."
          isSubmitting={isDeleteLoading}
          mutationErrors={deleteErrors}
        />
      )}
      {shareMediaOpen && (
        <GrantMediaItemShareModal
          mediaItemIds={selectedIds}
          onSuccessToast={setToastMessage}
          onErrorToast={setToastMessage}
          onClose={() => {
            setShareMediaOpen(false);
            clearSelection();
          }}
        />
      )}
    </Container>
  );
};

const Container = styled.div`
  height: 100%;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
`;

const ToolbarSlot = styled.div<{ $active: boolean }>`
  position: relative;
  z-index: 20;
  flex-shrink: 0;
  height: ${LIBRARY_SELECTION_TOOLBAR_SLOT_HEIGHT};
  box-sizing: border-box;
  background: ${({ $active, theme }) => ($active ? theme.color.bodyRaised : theme.color.body)};
  box-shadow: ${({ $active, theme }) =>
    $active ? `inset 0 -0.5px 0 ${theme.color.borderSubtle}` : 'none'};
  overflow: visible;
`;

const ScrollArea = styled.div`
  flex: 1;
  min-width: 0;
  min-height: 0;
  overflow-y: auto;
`;

const GridWrap = styled.div`
  padding: ${({ theme }) => theme.spacing(2)};

  @media (max-width: 768px) {
    padding: ${({ theme }) => theme.spacing(1.5)};
  }
`;

const EmptyStateWrap = styled.div`
  padding: ${({ theme }) => theme.spacing(2)};
`;
