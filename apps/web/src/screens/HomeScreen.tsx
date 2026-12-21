import { useApolloClient, useQuery } from '@apollo/client/react';
import { MediaItemSortBy } from '@packages/contracts';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  mediaGridRestorationKeys,
  useRestoreAwareFetchPolicy,
} from '../features/media/grid/useMediaGridScrollRestoration';
import { LibrarySection } from '../features/media/LibrarySection';
import {
  libraryViewSort,
  readStoredLibraryView,
  storeLibraryView,
} from '../features/media/libraryViewParams';
import { dropOtherFieldVariants } from '../graphql/evictFieldOnCachedEntities';
import { ViewerLibraryDocument } from '../graphql/generated/types';
import { usePaginatedQueryRenderState } from '../hooks/getPaginatedQueryRenderState';
import {
  DEFAULT_PAGE_SIZE,
  limitCoveringLoaded,
  useCachedFirstPageLimit,
} from '../hooks/useCachedFirstPageLimit';
import { useProcessingMediaItems } from '../hooks/useProcessingMediaItems';

export const HomeScreen = () => {
  const apolloClient = useApolloClient();
  // The sort is remembered per device (localStorage), read once on mount, so back navigation
  // remounts with the same sort — and therefore reads the same cached list (Viewer.mediaItems
  // is keyed by sort) and can take the serve-from-cache path.
  const [sortBy, setSortBy] = useState<MediaItemSortBy>(() => readStoredLibraryView().sortBy);

  const handleSortByChange = useCallback((next: MediaItemSortBy): void => {
    storeLibraryView({ sortBy: next });
    setSortBy(next);
  }, []);

  const buildPageVariables = useCallback(
    (offset: number, limit: number = DEFAULT_PAGE_SIZE) => ({
      collectionInfo: {
        pageInfo: { limit, offset },
        // Shared with the media viewer, which walks the library in this same order.
        ...libraryViewSort({ sortBy }),
      },
    }),
    [sortBy],
  );

  // Keyed like Viewer.mediaItems keyArgs (sort only).
  const { limit: firstPageLimit, cachedCount } = useCachedFirstPageLimit({
    query: ViewerLibraryDocument,
    firstPageVariables: buildPageVariables(0),
    countCachedNodes: (data) => data.viewer?.mediaItems.nodes.length,
    cacheKey: `library:${sortBy.value}`,
    scopeKey: 'library',
  });
  // Decided once per mount. A sort change is only a variables change, and nextFetchPolicy
  // answers it with cache-first: a sort already cached is served as-is, an uncached one
  // fetches. Cached sorts are kept honest elsewhere: deleting items evicts Viewer.mediaItems
  // in every sort, an upload settling drops the other sorts and refetches the active one,
  // and a normal mount drops the other sorts (below).
  const { fetchPolicy, nextFetchPolicy } = useRestoreAwareFetchPolicy({
    restorationKey: mediaGridRestorationKeys.library,
    cachedCount,
  });

  // A normal (non-restore) mount refreshes the active sort itself (cache-and-network). The
  // library holds only the viewer's own items, but other sorts cached earlier in the session
  // can still predate an upload from another device, so drop them; they fetch when next
  // selected. This also drops the add-to-album picker's variant, which refetches on its next
  // open. A restore mount serves the cache as-is by design.
  const prunedRef = useRef(false);
  useEffect(() => {
    if (fetchPolicy !== 'cache-and-network' || prunedRef.current) {
      return;
    }
    prunedRef.current = true;
    dropOtherFieldVariants(apolloClient, 'Viewer', 'mediaItems', {
      input: { collectionInfo: libraryViewSort({ sortBy }) },
    });
  }, [fetchPolicy, sortBy, apolloClient]);

  const query = useQuery(ViewerLibraryDocument, {
    variables: {
      ...buildPageVariables(0, firstPageLimit),
    },
    fetchPolicy,
    nextFetchPolicy,
    // MediaGrid scroll restoration's settle detection (paging.isSettled) depends on this.
    notifyOnNetworkStatusChange: true,
  });

  const { data, content, refetch, paging } = usePaginatedQueryRenderState({
    query,
    select: (data) => data?.viewer?.mediaItems ?? { nodes: [], totalCount: 0 },
    buildPageVariables,
  });

  useProcessingMediaItems([
    {
      key: mediaGridRestorationKeys.library,
      // Other sorts are dropped (they fetch when next selected); the active one is refetched
      // at a limit covering what is loaded, so it keeps its length.
      refresh: () => {
        dropOtherFieldVariants(apolloClient, 'Viewer', 'mediaItems', {
          input: { collectionInfo: libraryViewSort({ sortBy }) },
        });
        void query.refetch(buildPageVariables(0, limitCoveringLoaded(data?.nodes.length ?? 0)));
      },
    },
  ]);

  if (!data) {
    return content;
  }

  return (
    <LibrarySection
      nodes={data.nodes}
      paging={paging}
      reloadData={refetch}
      sortBy={sortBy}
      onSortByChange={handleSortByChange}
    />
  );
};
