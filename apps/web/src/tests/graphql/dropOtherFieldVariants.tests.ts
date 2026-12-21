import { ApolloClient, ApolloLink, gql, InMemoryCache, type TypePolicies } from '@apollo/client';
import { AlbumItemSortBy, SortDir } from '@packages/contracts';
import { mergeTypePolicies } from '@reharik/smart-enum/graphql';
import { dropOtherFieldVariants } from '../../graphql/evictFieldOnCachedEntities';
import { nestedPagePagination } from '../../graphql/nestedPagePagination';

// Album.items keyed by sort exactly as client.ts does it: mergeTypePolicies hands the keyArgs
// function wire values, so the smart-enum args below key as e.g. "s:FILE_NAME:ASC".
const buildClient = (): ApolloClient =>
  new ApolloClient({
    link: ApolloLink.empty(),
    cache: new InMemoryCache({
      typePolicies: mergeTypePolicies<TypePolicies>({
        Album: {
          keyFields: ['id'],
          fields: {
            items: nestedPagePagination(
              (args) =>
                `s:${args?.input?.collectionInfo?.sortBy}:${args?.input?.collectionInfo?.sortDir}`,
            ),
          },
        },
      }),
    }),
  });

const ALBUM_ITEMS = gql`
  query AlbumItems($albumId: ID!, $collectionInfo: AlbumItemCollectionInput!) {
    album(id: $albumId) {
      id
      items(input: { collectionInfo: $collectionInfo }) {
        totalCount
        nodes {
          id
        }
      }
    }
  }
`;

type Sort = { sortBy: AlbumItemSortBy; sortDir: SortDir };

const variablesFor = (albumId: string, sort: Sort) => ({
  albumId,
  collectionInfo: { ...sort, pageInfo: { limit: 20, offset: 0 } },
});

const writeList = (client: ApolloClient, albumId: string, sort: Sort, nodeIds: string[]) => {
  client.cache.writeQuery({
    query: ALBUM_ITEMS,
    variables: variablesFor(albumId, sort),
    data: {
      album: {
        __typename: 'Album',
        id: albumId,
        items: {
          __typename: 'AlbumItemCollection',
          totalCount: nodeIds.length,
          nodes: nodeIds.map((id) => ({ __typename: 'AlbumItem', id })),
        },
      },
    },
  });
};

const readNodeIds = (client: ApolloClient, albumId: string, sort: Sort): string[] | null => {
  const data = client.cache.readQuery<{
    album: { items: { nodes: { id: string }[] } } | null;
  }>({ query: ALBUM_ITEMS, variables: variablesFor(albumId, sort) });
  return data?.album?.items.nodes.map((node) => node.id) ?? null;
};

const active: Sort = { sortBy: AlbumItemSortBy.fileName, sortDir: SortDir.asc };
const otherDirection: Sort = { sortBy: AlbumItemSortBy.fileName, sortDir: SortDir.desc };
const otherField: Sort = { sortBy: AlbumItemSortBy.takenAt, sortDir: SortDir.asc };

describe('dropOtherFieldVariants', () => {
  it('keeps the active sort and drops the album’s other cached sorts', () => {
    const client = buildClient();
    writeList(client, 'a1', active, ['i1', 'i2', 'i3']);
    writeList(client, 'a1', otherDirection, ['i3', 'i2', 'i1']);
    writeList(client, 'a1', otherField, ['i2', 'i1', 'i3']);

    dropOtherFieldVariants(
      client,
      'Album',
      'items',
      { input: { collectionInfo: active } },
      { ids: ['a1'] },
    );

    expect(readNodeIds(client, 'a1', active)).toEqual(['i1', 'i2', 'i3']);
    expect(readNodeIds(client, 'a1', otherDirection)).toBeNull();
    expect(readNodeIds(client, 'a1', otherField)).toBeNull();
  });

  it('does not notify a query watching the active sort', () => {
    const client = buildClient();
    writeList(client, 'a1', active, ['i1', 'i2']);
    writeList(client, 'a1', otherDirection, ['i2', 'i1']);
    const callback = jest.fn();
    client.cache.watch({
      query: ALBUM_ITEMS,
      variables: variablesFor('a1', active),
      optimistic: true,
      immediate: true,
      callback,
    });
    callback.mockClear();

    dropOtherFieldVariants(
      client,
      'Album',
      'items',
      { input: { collectionInfo: active } },
      { ids: ['a1'] },
    );

    expect(callback).not.toHaveBeenCalled();
  });

  it('leaves albums outside the ids filter untouched', () => {
    const client = buildClient();
    writeList(client, 'a1', otherDirection, ['i1']);
    writeList(client, 'a2', otherDirection, ['i9']);

    dropOtherFieldVariants(
      client,
      'Album',
      'items',
      { input: { collectionInfo: active } },
      { ids: ['a1'] },
    );

    expect(readNodeIds(client, 'a1', otherDirection)).toBeNull();
    expect(readNodeIds(client, 'a2', otherDirection)).toEqual(['i9']);
  });
});
