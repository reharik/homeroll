import { useQuery } from '@apollo/client/react';
import { InAppNotificationType } from '@packages/contracts';
import { useMemo } from 'react';
import {
  ViewerUnseenNotificationsDocument,
  type ViewerUnseenNotificationsQuery,
} from '../graphql/generated/types';

export type UnseenNotificationRow = NonNullable<
  ViewerUnseenNotificationsQuery['viewer']
>['inAppNotifications']['unseen'][number];

export type UnseenNotifications = {
  /** The rows that may light a dot, i.e. everything unseen except reactions. */
  rows: readonly UnseenNotificationRow[];
  isPhotoUnseen: (mediaItemId: string) => boolean;
  isAlbumUnseen: (albumId: string) => boolean;
  isCommentUnseen: (commentId: string) => boolean;
};

/**
 * The single source for every unseen dot. A row lights each thing it names: a photo added to
 * an album lights both the photo and the album. Reactions light nothing.
 *
 * Reads the cache; useMarkSeenOnNavigation (mounted once, in AppShell) keeps it fresh.
 */
export const useUnseenNotifications = (): UnseenNotifications => {
  const { data } = useQuery(ViewerUnseenNotificationsDocument, { fetchPolicy: 'cache-first' });
  const unseen = data?.viewer?.inAppNotifications.unseen;

  return useMemo(() => {
    const rows = (unseen ?? []).filter(
      (row) => !row.kind.equals(InAppNotificationType.reactionAdded),
    );
    const photoIds = new Set(rows.map((row) => row.mediaItem?.id));
    const albumIds = new Set(rows.map((row) => row.album?.id));
    const commentIds = new Set(rows.map((row) => row.comment?.id));
    return {
      rows,
      isPhotoUnseen: (mediaItemId) => photoIds.has(mediaItemId),
      isAlbumUnseen: (albumId) => albumIds.has(albumId),
      isCommentUnseen: (commentId) => commentIds.has(commentId),
    };
  }, [unseen]);
};
