import { InMemoryCache, type ApolloClient } from '@apollo/client';

type EntityFilter = {
  /**
   * Only these entities (by `id`) instead of every cached entity of the typename. Matched
   * through `cache.identify`, so it works whatever the type's keyFields serialize to
   * (`keyFields: ['id']` stores `Album:{"id":"…"}`, not `Album:…`).
   */
  ids?: readonly string[];
};

const cachedEntityIds = (
  client: ApolloClient,
  typename: string,
  filter: EntityFilter | undefined,
): string[] => {
  const store = client.cache.extract() as Record<string, { __typename?: string } | undefined>;
  const wanted =
    filter?.ids == null
      ? null
      : new Set(filter.ids.map((id) => client.cache.identify({ __typename: typename, id })));
  return Object.entries(store)
    .filter(([dataId, entity]) => entity?.__typename === typename && (wanted?.has(dataId) ?? true))
    .map(([dataId]) => dataId);
};

/**
 * Evicts `fieldName` from every normalized entity of `typename` currently in the cache (or
 * only those in `filter.ids`): every keyArgs variant, or only the one `args` selects. The
 * client uses InMemoryCache, whose extract() is the normalized store (dataId → entity), so
 * this enumerates what is actually cached rather than guessing ids.
 *
 * An active query that reads the evicted field refetches on its own (cache miss on the
 * broadcast → network), keeping its previous data while loading.
 */
export const evictFieldOnCachedEntities = (
  client: ApolloClient,
  typename: string,
  fieldName: string,
  args?: Record<string, unknown>,
  filter?: EntityFilter,
): void => {
  for (const dataId of cachedEntityIds(client, typename, filter)) {
    client.cache.evict({ id: dataId, fieldName, args });
  }
};

/**
 * Removes every keyArgs variant of `fieldName` (e.g. every cached sort of `Album.items`)
 * EXCEPT the one `keepArgs` selects, on every cached entity of `typename` (or only those in
 * `filter.ids`). Used on a normal mount: the active sort is being refreshed by the query
 * itself, and the other sorts — cached earlier in the session, possibly before someone else
 * changed the collection — are dropped so they fetch when next selected rather than being
 * served stale by the cache-first variables-change policy.
 *
 * Why `cache.modify` rather than `cache.evict`: evict removes one variant per call, so it
 * would need every sortBy × sortDir combination spelled out (and kept in step with the enums),
 * and `evict` without args would take the active sort with it. `modify` with an all-fields
 * modifier visits whatever variants are actually stored and deletes all but one, dirtying only
 * the variants it deletes. (Both leave the active query alone: Apollo calls a query's cache
 * watcher only when that query's result changes, and the kept variant doesn't.)
 */
export const dropOtherFieldVariants = (
  client: ApolloClient,
  typename: string,
  fieldName: string,
  keepArgs: Record<string, unknown>,
  filter?: EntityFilter,
): void => {
  const { cache } = client;
  if (!(cache instanceof InMemoryCache)) {
    return;
  }
  const keep = cache.policies.getStoreFieldName({ typename, fieldName, args: keepArgs });
  for (const dataId of cachedEntityIds(client, typename, filter)) {
    cache.modify({
      id: dataId,
      fields: (value: unknown, details) =>
        details.fieldName === fieldName && details.storeFieldName !== keep ? details.DELETE : value,
    });
  }
};
