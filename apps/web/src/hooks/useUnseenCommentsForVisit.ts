import { useCallback, useState } from 'react';
import { useUnseenNotifications } from './useUnseenNotifications';

type Visit = { mediaItemId: string | undefined; commentIds: ReadonlySet<string> };

/**
 * Which comments on this photo were unseen at any point during the current visit to it.
 *
 * Opening a photo marks its comments seen, so the live rows disappear almost at once. This
 * remembers them until the viewer moves to another photo, so the dots stay while they read.
 *
 * Call it from the screen, not the comments panel: on mobile the panel only mounts when its
 * sheet opens, by which time the rows are gone.
 */
export const useUnseenCommentsForVisit = (
  mediaItemId: string | undefined,
): ((commentId: string) => boolean) => {
  const { rows } = useUnseenNotifications();
  const liveIds = rows
    .filter((row) => row.mediaItem?.id === mediaItemId)
    .map((row) => row.comment?.id)
    .filter((id) => id != null);

  const [visit, setVisit] = useState<Visit>({ mediaItemId, commentIds: new Set(liveIds) });

  // Adjusting state during render (not in an effect) so no frame is painted without the dots.
  if (visit.mediaItemId !== mediaItemId) {
    setVisit({ mediaItemId, commentIds: new Set(liveIds) });
  } else if (liveIds.some((id) => !visit.commentIds.has(id))) {
    setVisit({ mediaItemId, commentIds: new Set([...visit.commentIds, ...liveIds]) });
  }

  return useCallback((commentId: string) => visit.commentIds.has(commentId), [visit]);
};
