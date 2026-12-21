import { useApolloClient, useQuery } from '@apollo/client/react';
import { AlbumItemSortBy, EntityType, InAppNotificationType, SortDir } from '@packages/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import styled from 'styled-components';
import { AlbumSection } from '../features/albums/AlbumSection';
import {
  albumViewSort,
  defaultAlbumSortDir,
  parseAlbumView,
  withAlbumView,
} from '../features/albums/albumViewParams';
import {
  mediaGridRestorationKeys,
  useRestoreAwareFetchPolicy,
} from '../features/media/grid/useMediaGridScrollRestoration';
import {
  dropOtherFieldVariants,
  evictFieldOnCachedEntities,
} from '../graphql/evictFieldOnCachedEntities';
import {
  AddMediaItemsToAlbumDocument,
  AddMediaItemsToAlbumMutation,
  DeleteAlbumItemsFromAlbumDocument,
  DeleteAlbumItemsFromAlbumMutation,
  MarkSurfaceSeenDocument,
  MediaItemSortBy,
  SetCoverMediaDocument,
  SetCoverMediaMutation,
  ViewerAlbumDetailDocument,
  ViewerInAppNotificationDocument,
  ViewerLibraryDocument,
  ViewerSharedWithMeAlbumsDocument,
} from '../graphql/generated/types';
import { usePaginatedQueryRenderState } from '../hooks/getPaginatedQueryRenderState';
import { useAppMutationState } from '../hooks/useAppMutation';
import {
  DEFAULT_PAGE_SIZE,
  limitCoveringLoaded,
  useCachedFirstPageLimit,
} from '../hooks/useCachedFirstPageLimit';
import { useInAppNotification } from '../hooks/useInAppNotification';
import { useProcessingMediaItems } from '../hooks/useProcessingMediaItems';
import { NotFoundState } from '../ui/NotFoundState';
import { Toast } from '../ui/Toast';

export const AlbumScreen = () => {
  const { albumId } = useParams<{ albumId: string }>();
  const [addAlbumItemModalOpen, setAddAlbumItemModalOpen] = useState(false);
  const [removeFromAlbumOpen, setRemoveFromAlbumOpen] = useState(false);
  const [shareAlbumOpen, setShareAlbumOpen] = useState(false);
  const [addCoverItemOpen, setAddCoverItemOpen] = useState(false);
  const [showSaveToast, setShowSaveToast] = useState(false);
  const addToAlbumMutation = useAppMutationState();
  const removeFromAlbumMutation = useAppMutationState();
  const addAlbumCoverMutation = useAppMutationState();
  const apolloClient = useApolloClient();
  const { anyUnseenMatching } = useInAppNotification();
  const markedSeenAlbumIdRef = useRef<string | null>(null);
  // The view (grouping + sort direction) lives in the URL and is the source of truth for the
  // query variables, so back navigation remounts with the same view — and therefore reads the
  // same cached list (Album.items is keyed by sort) and can take the serve-from-cache path.
  const [searchParams, setSearchParams] = useSearchParams();
  const { sortBy, sortDir } = parseAlbumView(searchParams);

  const handleSortByChange = useCallback(
    (next: AlbumItemSortBy): void => {
      setSearchParams(
        (prev) => withAlbumView(prev, { sortBy: next, sortDir: defaultAlbumSortDir(next) }),
        {
          replace: true,
        },
      );
    },
    [setSearchParams],
  );

  const handleSortDirChange = useCallback(
    (next: SortDir): void => {
      setSearchParams((prev) => withAlbumView(prev, { ...parseAlbumView(prev), sortDir: next }), {
        replace: true,
      });
    },
    [setSearchParams],
  );

  const buildPageVariables = useCallback(
    (offset: number, limit: number = DEFAULT_PAGE_SIZE) => {
      return {
        albumId: albumId ?? '',
        collectionInfo: {
          pageInfo: { limit, offset },
          ...albumViewSort({ sortBy, sortDir }),
        },
      };
    },
    [albumId, sortBy, sortDir],
  );

  // Keyed like Album.items keyArgs (sort only), plus the album. Scoped to the album so a new
  // sort is seeded only from this album's loaded count, never another album's.
  const { limit: firstPageLimit, cachedCount } = useCachedFirstPageLimit({
    query: ViewerAlbumDetailDocument,
    firstPageVariables: buildPageVariables(0),
    countCachedNodes: (data) => data.viewer?.album?.items?.nodes.length,
    cacheKey: `${albumId}:${sortBy.value}:${sortDir.value}`,
    scopeKey: `album:${albumId}`,
  });
  // Decided once per mount. A sort change is only a variables change, and nextFetchPolicy
  // answers it with cache-first: a sort already cached is served as-is, an uncached one
  // fetches. Cached sorts are kept honest elsewhere: adding or removing items evicts this
  // album's items in every sort, an upload settling drops the other sorts and refetches the
  // active one, and a normal mount drops the other sorts (below).
  const { fetchPolicy, nextFetchPolicy } = useRestoreAwareFetchPolicy({
    restorationKey: mediaGridRestorationKeys.album(albumId ?? ''),
    cachedCount,
  });

  // A normal (non-restore) mount refreshes the active sort itself (cache-and-network). Other
  // sorts cached earlier in the session may predate changes made by someone else (a
  // contributor adding items) and would otherwise be served cache-first forever, so drop
  // them; they fetch when next selected. A restore mount serves the cache as-is by design.
  const prunedAlbumIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!albumId || fetchPolicy !== 'cache-and-network' || prunedAlbumIdRef.current === albumId) {
      return;
    }
    prunedAlbumIdRef.current = albumId;
    dropOtherFieldVariants(
      apolloClient,
      'Album',
      'items',
      { input: { collectionInfo: albumViewSort({ sortBy, sortDir }) } },
      { ids: [albumId] },
    );
  }, [albumId, fetchPolicy, sortBy, sortDir, apolloClient]);

  const query = useQuery(ViewerAlbumDetailDocument, {
    variables: {
      ...buildPageVariables(0, firstPageLimit),
    },
    skip: !albumId,
    fetchPolicy,
    nextFetchPolicy,
    // MediaGrid scroll restoration's settle detection (paging.isSettled) depends on this.
    notifyOnNetworkStatusChange: true,
  });

  const {
    data: albumData,
    content,
    refetch,
    paging,
  } = usePaginatedQueryRenderState({
    query,
    select: (data) => {
      if (!data.viewer?.album) {
        return undefined;
      }

      const { items, ...album } = data.viewer.album;
      return {
        album,
        nodes: items?.nodes ?? [],
        totalCount: items?.totalCount ?? 0,
      };
    },
    buildPageVariables,
  });

  // Opening an album = seeing its container-level activity. Surface-clear once the
  // detail resolves, once per album. Kind-scoped: an album can carry itemAdded (new
  // media in my album) and/or albumShared (a shared album). We clear BOTH kinds —
  // each is a no-op for the album that doesn't have it, and albums never carry
  // comment rows, so there is no collision with the deferred comment id-clear.
  // Best-effort: failures are logged, not surfaced.
  const loadedAlbumId = albumData?.album?.id;
  useEffect(() => {
    if (loadedAlbumId == null || markedSeenAlbumIdRef.current === loadedAlbumId) {
      return;
    }
    // Clear only the kinds the client actually holds a row for at this album — skip the
    // mutation(s) AND the refetch entirely when there's nothing to clear (empty round-trip).
    // If the array hasn't resolved yet this is empty and the effect re-runs when it does.
    const kinds = [InAppNotificationType.itemAdded, InAppNotificationType.albumShared].filter(
      (kind) =>
        anyUnseenMatching(
          (r) =>
            r.containerType.equals(EntityType.album) &&
            r.containerId === loadedAlbumId &&
            r.kind.equals(kind),
        ),
    );
    if (kinds.length === 0) {
      return;
    }
    markedSeenAlbumIdRef.current = loadedAlbumId;

    void (async () => {
      try {
        await Promise.all(
          kinds.map((kind) =>
            apolloClient.mutate({
              mutation: MarkSurfaceSeenDocument,
              variables: { containerType: EntityType.album, containerId: loadedAlbumId, kind },
            }),
          ),
        );
        void apolloClient.refetchQueries({
          include: [ViewerInAppNotificationDocument, ViewerSharedWithMeAlbumsDocument],
        });
      } catch (error) {
        console.error('markSurfaceSeen failed for album', loadedAlbumId, error);
      }
    })();
  }, [loadedAlbumId, anyUnseenMatching, apolloClient]);

  // replace the bare useQuery with the paginated hook
  const buildPickerVariables = useCallback(
    (offset: number) => ({
      collectionInfo: {
        pageInfo: { limit: 20, offset },
        sortBy: MediaItemSortBy.createdAt,
        sortDir: SortDir.desc,
      },
    }),
    [],
  );

  const mediaItemsForPickerQuery = useQuery(ViewerLibraryDocument, {
    variables: buildPickerVariables(0),
    skip: !addAlbumItemModalOpen,
    fetchPolicy: 'cache-first',
    nextFetchPolicy: 'cache-first',
  });

  // select returns the UNFILTERED page: paging derives hasMore and the next offset from
  // nodes.length, which must match what was fetched. Filtering out items already in the
  // album here made hasMore stick true and loadMore re-request overlapping pages
  // (duplicate tiles). The album filter is applied below, when building pickerMediaItems.
  const pickerState = usePaginatedQueryRenderState({
    query: mediaItemsForPickerQuery,
    select: (data) => ({
      nodes: data?.viewer?.mediaItems.nodes ?? [],
      totalCount: data.viewer?.mediaItems.totalCount ?? 0,
    }),
    buildPageVariables: buildPickerVariables,
  });

  useProcessingMediaItems([
    {
      key: mediaGridRestorationKeys.album(albumId ?? ''),
      // Other sorts of this album are dropped (they fetch when next selected); the active one
      // is refetched at a limit covering what is loaded, so a scrolled-down list keeps its
      // length instead of collapsing to the first-page limit, as a plain eviction would.
      refresh: () => {
        if (albumId) {
          dropOtherFieldVariants(
            apolloClient,
            'Album',
            'items',
            { input: { collectionInfo: albumViewSort({ sortBy, sortDir }) } },
            { ids: [albumId] },
          );
          void query.refetch(
            buildPageVariables(0, limitCoveringLoaded(albumData?.nodes.length ?? 0)),
          );
        }
      },
    },
    {
      // Every sort of the library is stale once an upload settles. The picker is cache-first
      // and skipped while closed, so it refetches on its next open (or now, if open); the
      // Recent page refetches when next shown.
      key: 'albumPicker',
      refresh: () => evictFieldOnCachedEntities(apolloClient, 'Viewer', 'mediaItems'),
    },
  ]);

  const album = albumData?.album;
  const albumItems = albumData?.nodes ?? [];
  const totalCount = albumData?.totalCount ?? 0;
  const albumMediaItemIds = new Set(albumItems.map((albumItem) => albumItem.mediaItem.id));
  const pickerMediaItems = (pickerState.data?.nodes ?? []).filter(
    (item) => !albumMediaItemIds.has(item.id),
  );
  if (!album || !album?.id) {
    // Settled with a null album = missing or not visible to this viewer (the API doesn't
    // distinguish). Previously select threw here and the app error boundary rendered
    // "Something went wrong".
    const isNotFound = query.data != null && query.data.viewer?.album == null;
    return isNotFound ? <NotFoundState title="This album isn't available" /> : content;
  }

  const submitAddToAlbum = async (newAlbumItemIds: string[]) => {
    const result = await addToAlbumMutation.execute(
      {
        mutation: AddMediaItemsToAlbumDocument,
        variables: {
          input: {
            mediaItemIds: newAlbumItemIds,
            albumId: album.id,
          },
        },
      },
      (data: AddMediaItemsToAlbumMutation) => data.AddMediaItemsToAlbum,
    );

    if (result.success) {
      setAddAlbumItemModalOpen(false);
      setShowSaveToast(true);
      // Every sort of this album changed. Evicting them all makes the active list miss and
      // refetch on its own; the others fetch when next selected.
      evictFieldOnCachedEntities(apolloClient, 'Album', 'items', undefined, { ids: [album.id] });
    }
  };

  const submitRemoveFromAlbum = async (selectedAlbumItemIds: string[]) => {
    const result = await removeFromAlbumMutation.execute(
      {
        mutation: DeleteAlbumItemsFromAlbumDocument,
        variables: {
          input: {
            albumId: album.id,
            albumItemIds: selectedAlbumItemIds,
          },
        },
      },
      (data: DeleteAlbumItemsFromAlbumMutation) => data.DeleteAlbumItemsFromAlbum,
    );

    if (result.success) {
      setRemoveFromAlbumOpen(false);
      setShowSaveToast(true);
      // Same as add: every sort of this album changed.
      evictFieldOnCachedEntities(apolloClient, 'Album', 'items', undefined, { ids: [album.id] });
    }
  };

  const submitAddAlbumCover = async (selectedAlbumItemId: string) => {
    const result = await addAlbumCoverMutation.execute(
      {
        mutation: SetCoverMediaDocument,
        variables: {
          input: {
            albumId: album.id,
            albumItemId: selectedAlbumItemId,
          },
        },
      },
      (data: SetCoverMediaMutation) => data.SetCoverMedia,
    );

    if (result.success) {
      setRemoveFromAlbumOpen(false);
      void query.refetch();
    }
  };

  const addAlbumItemState = {
    addItemOpen: addAlbumItemModalOpen,
    setAddItemOpen: setAddAlbumItemModalOpen,
    submitAddToAlbum: submitAddToAlbum,
    pickerMediaItems,
    pickerTotalCount: pickerState.data?.totalCount ?? 0,
    pickerPaging: pickerState.paging,
    pickerRefetch: pickerState.refetch,
  };
  const removeAlbumItemState = {
    removeItemOpen: removeFromAlbumOpen,
    setRemoveItemOpen: setRemoveFromAlbumOpen,
    submitRemoveFromAlbum: submitRemoveFromAlbum,
    removeFromAlbumMutation: removeFromAlbumMutation,
  };
  const modalState = {
    shareAlbumOpen,
    setShareAlbumOpen,
    addCoverItemOpen,
    setAddCoverItemOpen,
  };
  return (
    <Container>
      {showSaveToast ? <Toast onDismiss={() => setShowSaveToast(false)} /> : null}
      {album && (
        <AlbumSection
          album={album}
          paging={paging}
          albumItems={albumItems}
          totalCount={totalCount}
          sortBy={sortBy}
          sortDir={sortDir}
          onSortOrderChange={handleSortByChange}
          onSortDirChange={handleSortDirChange}
          addAlbumItemState={addAlbumItemState}
          removeAlbumItemState={removeAlbumItemState}
          modalState={modalState}
          retrieveAlbumItems={query.refetch}
          submitAddAlbumCover={submitAddAlbumCover}
          reloadData={refetch}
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
