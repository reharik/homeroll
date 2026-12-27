import type { ApolloClient } from '@apollo/client';
import { useApolloClient } from '@apollo/client/react';
import { useEffect, useRef } from 'react';
import { matchPath, useLocation } from 'react-router-dom';
import { VIEWER_ALBUM_PARAM } from '../features/albums/albumViewParams';
import {
  MarkAlbumNotificationsSeenDocument,
  MarkMediaItemNotificationsSeenDocument,
  ViewerUnseenNotificationsDocument,
} from '../graphql/generated/types';

const fetchUnseen = async (client: ApolloClient): Promise<void> => {
  try {
    await client.query({
      query: ViewerUnseenNotificationsDocument,
      fetchPolicy: 'network-only',
    });
  } catch (error) {
    console.error('Fetching unseen notifications failed', error);
  }
};

const markAlbumSeen = async (client: ApolloClient, albumId: string): Promise<void> => {
  try {
    await client.mutate({ mutation: MarkAlbumNotificationsSeenDocument, variables: { albumId } });
  } catch (error) {
    console.error('Marking album notifications seen failed', albumId, error);
  }
};

const markMediaItemSeen = async (client: ApolloClient, mediaItemId: string): Promise<void> => {
  try {
    await client.mutate({
      mutation: MarkMediaItemNotificationsSeenDocument,
      variables: { mediaItemId },
    });
  } catch (error) {
    console.error('Marking media item notifications seen failed', mediaItemId, error);
  }
};

/**
 * Fetches the viewer's unseen notifications on load and on every path change, and marks what
 * was viewed. Mount it once, in AppShell.
 *
 * - Opening a photo marks the photo.
 * - LEAVING an album marks the album; marking on open would clear the dots on its new photos
 *   before they were seen. Opening one of the album's own photos is not leaving it.
 *
 * Both happen here, not in the screens, so that a navigation's marks finish before its fetch
 * starts. Otherwise the fetch could return the old rows and leave a dot stuck on.
 * Best-effort: failures are logged, and the dot simply stays until the next visit.
 */
export const useMarkSeenOnNavigation = (): void => {
  const client = useApolloClient();
  const { pathname, search } = useLocation();
  const handledPathRef = useRef<string | undefined>(undefined);
  const openAlbumIdRef = useRef<string | undefined>(undefined);
  const queueRef = useRef<Promise<void> | undefined>(undefined);
  const navigationCountRef = useRef(0);

  useEffect(() => {
    // Search-only changes (a new sort) are not navigation. This also absorbs StrictMode's
    // second effect run in development.
    if (handledPathRef.current === pathname) {
      return;
    }
    handledPathRef.current = pathname;

    const mediaItemId = matchPath('/media/:mediaId', pathname)?.params.mediaId;
    const albumId = matchPath('/albums/:albumId', pathname)?.params.albumId;

    const openAlbumId = openAlbumIdRef.current;
    const isStillInAlbum =
      albumId === openAlbumId ||
      (mediaItemId != null && new URLSearchParams(search).get(VIEWER_ALBUM_PARAM) === openAlbumId);
    const leftAlbumId = isStillInAlbum ? undefined : openAlbumId;
    openAlbumIdRef.current = isStillInAlbum ? openAlbumId : albumId;

    navigationCountRef.current += 1;
    const navigation = navigationCountRef.current;
    const isFirstLoad = navigation === 1;

    // The first load fetches before marking, so a photo opened from an emailed link still
    // shows which of its comments are new (see useUnseenCommentsForVisit).
    const previous = queueRef.current ?? fetchUnseen(client);
    queueRef.current = previous.then(async () => {
      const marks = [
        ...(leftAlbumId != null ? [markAlbumSeen(client, leftAlbumId)] : []),
        ...(mediaItemId != null ? [markMediaItemSeen(client, mediaItemId)] : []),
      ];
      await Promise.all(marks);

      // A newer navigation is already queued and will fetch after its own marks.
      const isLatest = navigationCountRef.current === navigation;
      // The first load has just fetched, so it only needs another if it marked something.
      const isAlreadyFresh = isFirstLoad && marks.length === 0;
      if (isLatest && !isAlreadyFresh) {
        await fetchUnseen(client);
      }
    });
  }, [client, pathname, search]);
};
