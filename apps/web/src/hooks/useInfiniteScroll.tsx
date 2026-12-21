import { RefObject, useEffect, useRef, useState } from 'react';

/**
 * How far ahead the next page is fetched: the end-of-list marker counts as "reached" while it
 * is within this distance below the visible part of the scroll area. A percentage of the scroll
 * area's height, so `200%` = two screens. Larger fetches earlier (smoother fast scrolling, more
 * requests for people who never scroll that far); smaller fetches later.
 */
export const INFINITE_SCROLL_LOOKAHEAD = '200%';

/**
 * Loads the next page when a marker placed after the last item comes within
 * {@link INFINITE_SCROLL_LOOKAHEAD} of the visible part of the scroll area.
 *
 * The marker sits at the very end of the list, so it is in view whenever the list is scrolled
 * to the bottom, however the user got there: scrolling, the End key, or dragging the scrollbar
 * straight down. (A trigger placed N items before the end can sit above the visible area at
 * the bottom of the list, and then a jump to the bottom never loads anything.)
 *
 * Never fetches when there is nothing more to load, and never starts a second fetch while one
 * is in flight.
 */
export const useInfiniteScroll = ({
  hasMore,
  isLoadingMore,
  loadMore,
  scrollRootRef,
  itemCount,
}: {
  hasMore: boolean;
  isLoadingMore: boolean;
  loadMore: () => void;
  scrollRootRef?: RefObject<HTMLDivElement | null>;
  /** Changing this re-creates the observer, so every page gets a fresh initial intersection check. */
  itemCount: number;
}): { markerRef: (node: HTMLElement | null) => void } => {
  const [marker, setMarker] = useState<HTMLElement | null>(null);

  const stateRef = useRef({ hasMore, isLoadingMore, loadMore });
  stateRef.current = { hasMore, isLoadingMore, loadMore };

  // Set when we ask for a page; cleared when the list grows or the fetch ends. `isLoadingMore`
  // only turns true on the next render, so without this an observer callback landing in between
  // could ask again.
  const requestedRef = useRef(false);
  useEffect(() => {
    requestedRef.current = false;
  }, [itemCount]);
  const wasLoadingRef = useRef(isLoadingMore);
  useEffect(() => {
    if (wasLoadingRef.current && !isLoadingMore) {
      requestedRef.current = false;
    }
    wasLoadingRef.current = isLoadingMore;
  }, [isLoadingMore]);

  // An effect, not a callback ref: refs attach child-first, so the scroll area's ref (an
  // ancestor) is still null while the marker's ref runs. Re-created per page (itemCount): a
  // fresh observe() always delivers an initial entry, so a marker that stayed within reach
  // across a page load asks for the next page too.
  useEffect(() => {
    if (marker == null) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const { hasMore, isLoadingMore, loadMore } = stateRef.current;
        if (!entries.some((entry) => entry.isIntersecting)) return;
        if (!hasMore || isLoadingMore || requestedRef.current) return;
        requestedRef.current = true;
        loadMore();
      },
      {
        root: scrollRootRef?.current ?? null,
        rootMargin: `0px 0px ${INFINITE_SCROLL_LOOKAHEAD} 0px`,
      },
    );
    observer.observe(marker);
    return () => observer.disconnect();
  }, [marker, itemCount, scrollRootRef]);

  return { markerRef: setMarker };
};
