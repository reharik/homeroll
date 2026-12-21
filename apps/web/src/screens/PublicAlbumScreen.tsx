import { useQuery } from '@apollo/client/react';
import { useCallback, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import styled from 'styled-components';
import { PUBLIC_ALBUM_GALLERY_SORT } from '../features/gallery/gallerySource';
import {
  mediaGridRestorationKeys,
  useRestoreAwareFetchPolicy,
} from '../features/media/grid/useMediaGridScrollRestoration';
import { PublicAlbumSection } from '../features/public/PublicAlbumSection';
import { PublicAlbumViewDocument } from '../graphql/generated/types';
import { usePaginatedQueryRenderState } from '../hooks/getPaginatedQueryRenderState';
import { DEFAULT_PAGE_SIZE, useCachedFirstPageLimit } from '../hooks/useCachedFirstPageLimit';
import { Toast } from '../ui/Toast';
import { resolvePublicQueryView } from './public/resolvePublicQueryView';

export const PublicAlbumScreen = () => {
  const { token } = useParams<{ token: string }>();

  const [showSaveToast, setShowSaveToast] = useState(false);
  const buildPageVariables = useCallback(
    (offset: number, limit: number = DEFAULT_PAGE_SIZE) => ({
      collectionInfo: {
        pageInfo: { limit, offset },
        // Shared with the media viewer, which walks the public album in this same order.
        ...PUBLIC_ALBUM_GALLERY_SORT,
      },
    }),
    [],
  );
  const { limit: firstPageLimit, cachedCount } = useCachedFirstPageLimit({
    query: PublicAlbumViewDocument,
    firstPageVariables: buildPageVariables(0),
    countCachedNodes: (data) => data.publicAccess?.album?.items?.nodes.length,
    cacheKey: `public-album:${token}`,
    // One fixed sort per link, so the key only changes with the link — never seeded.
    scopeKey: `public-album:${token}`,
  });
  const { fetchPolicy, nextFetchPolicy } = useRestoreAwareFetchPolicy({
    restorationKey: mediaGridRestorationKeys.publicAlbum(token ?? ''),
    cachedCount,
  });
  const query = useQuery(PublicAlbumViewDocument, {
    variables: {
      ...buildPageVariables(0, firstPageLimit),
    },
    fetchPolicy,
    nextFetchPolicy,
    // MediaGrid scroll restoration's settle detection (paging.isSettled) depends on this.
    notifyOnNetworkStatusChange: true,
    context: { accessMode: 'public' },
  });

  const { data, content, paging } = usePaginatedQueryRenderState({
    query,
    select: (data) => {
      if (!data.publicAccess?.album) {
        return undefined;
      }

      const { items, ...album } = data.publicAccess.album;
      return {
        album,
        nodes: items?.nodes ?? [],
        totalCount: items?.totalCount ?? 0,
      };
    },
    buildPageVariables,
  });

  if (!data) {
    const isAlbumUnavailable = query.data != null && query.data.publicAccess?.album == null;

    return resolvePublicQueryView({
      query,
      content,
      isUnavailable: isAlbumUnavailable,
    });
  }

  const album = data.album;
  const albumItems = data.nodes ?? [];
  const totalCount = data.totalCount ?? 0;
  if (albumItems.length === 1) {
    return <Navigate to={`/shared/${token}/media/${albumItems[0]?.mediaItem?.id}`} replace />;
  }
  return (
    <Container>
      {showSaveToast ? <Toast onDismiss={() => setShowSaveToast(false)} /> : null}
      {album && (
        <PublicAlbumSection
          album={album}
          albumItems={albumItems}
          paging={paging}
          totalCount={totalCount}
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
