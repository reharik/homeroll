import type { OperationVariables, TypedDocumentNode } from '@apollo/client';
import { useApolloClient } from '@apollo/client/react';
import { useRef } from 'react';

export const DEFAULT_PAGE_SIZE = 20;

/**
 * The API silently clamps page size to this (apps/api/src/graphql/resolvers/standardizeInput.ts).
 * Asking for more just returns this many; the grid's loadMore covers the remainder.
 */
const SERVER_MAX_PAGE_LIMIT = 100;

/**
 * `limit` for an offset-0 request that must not shrink a list already holding `loadedCount`
 * nodes: `nestedPagePagination` replaces the list on offset 0, so a default-size page would
 * collapse it. Clamped to the server cap; past that the grid's loadMore covers the rest.
 */
export const limitCoveringLoaded = (loadedCount: number): number =>
  Math.min(Math.max(loadedCount, DEFAULT_PAGE_SIZE), SERVER_MAX_PAGE_LIMIT);

/**
 * First-page `limit` (and the cached node count) for a paginated `cache-and-network` query.
 *
 * On remount the cache may already hold N merged pages. The automatic network refetch
 * is an offset-0 request, and `nestedPagePagination` replaces the list on offset 0 — so
 * requesting only one page would collapse the list back to 20 items. Requesting
 * `limit = N` (clamped to the server cap) refreshes the whole loaded list in one round
 * trip instead.
 *
 * `limit` is not part of any paginated field's keyArgs, so a different limit reads and
 * writes the same cache entry. `firstPageVariables` must be the default-size first page.
 *
 * The value is frozen per `cacheKey`: it is recomputed only when the key changes (e.g. a
 * different album or sort), never as pages load — changing it would change the query
 * variables and trigger another fetch. `cachedCount` (frozen alongside) feeds the
 * serve-from-cache decision in `useRestoreAwareFetchPolicy`.
 *
 * Switching to a key with nothing cached (a sort not yet visited) seeds the limit from how
 * many nodes the previous key currently holds — read from the cache, so pages added by
 * fetchMore count — so the new sort's first request covers what the user had loaded instead
 * of starting at one default page. Seeding only happens within one `scopeKey` (the album, or
 * the library), so one album is never seeded from another. `cachedCount` stays 0 for a
 * seeded key: nothing is cached for it, and the serve-from-cache decision must see that.
 */
export const useCachedFirstPageLimit = <TData, TVariables extends OperationVariables>({
  query,
  firstPageVariables,
  countCachedNodes,
  cacheKey,
  scopeKey,
}: {
  query: TypedDocumentNode<TData, TVariables>;
  firstPageVariables: TVariables;
  countCachedNodes: (data: TData) => number | undefined;
  cacheKey: string;
  /** The collection the keys belong to; a new key is seeded only from the same scope. */
  scopeKey: string;
}): { limit: number; cachedCount: number } => {
  const client = useApolloClient();
  const frozenRef = useRef<{
    cacheKey: string;
    scopeKey: string;
    firstPageVariables: TVariables;
    limit: number;
    cachedCount: number;
  } | null>(null);

  if (frozenRef.current?.cacheKey !== cacheKey) {
    const countCached = (variables: TVariables): number => {
      try {
        const data = client.readQuery({ query, variables });
        return data == null ? 0 : (countCachedNodes(data) ?? 0);
      } catch {
        return 0;
      }
    };
    const previous = frozenRef.current;
    const cachedCount = countCached(firstPageVariables);
    const seedCount =
      cachedCount === 0 && previous != null && previous.scopeKey === scopeKey
        ? countCached(previous.firstPageVariables)
        : cachedCount;
    frozenRef.current = {
      cacheKey,
      scopeKey,
      firstPageVariables,
      limit: limitCoveringLoaded(seedCount),
      cachedCount,
    };
  }

  return { limit: frozenRef.current.limit, cachedCount: frozenRef.current.cachedCount };
};
