import { indexByUnique } from '@packages/infrastructure';
import { AlbumItemReadRepository } from '../../../repositories/readRepositories/albumItemReadRepository';
import { AlbumReadRepository } from '../../../repositories/readRepositories/types';
import { PublicReadServiceBase } from '../readServiceBaseType';
import { mapMediaItemRowToDBMediaItemRow } from '../readServiceMappers';
import {
  AlbumWithCoverRow,
  PagedList,
  PublicAlbumItemCollectionInfo,
  PublicAlbumItemProjection,
  PublicAlbumProjection,
} from '../types';
import { EnrichMediaItems } from '../viewerReadServices/enrichMediaItems';

export interface PublicAlbumReadService extends PublicReadServiceBase {
  getAlbum: (albumId: string) => Promise<PublicAlbumProjection | undefined>;
  getViewableAlbumItems: (args: {
    albumId: string;
    collectionInfo: PublicAlbumItemCollectionInfo;
  }) => Promise<PagedList<PublicAlbumItemProjection>>;
  getViewableAlbumMediaItemIds: (args: {
    albumId: string;
    collectionInfo: PublicAlbumItemCollectionInfo;
  }) => Promise<PagedList<string>>;
}

type PublicAlbumReadServiceDeps = {
  albumReadRepository: AlbumReadRepository;
  albumItemReadRepository: AlbumItemReadRepository;
  enrichMediaItems: EnrichMediaItems;
  publicLinkId: string;
};

export const build__PublicAlbumReadService = ({
  albumReadRepository,
  albumItemReadRepository,
  enrichMediaItems,
  publicLinkId,
}: PublicAlbumReadServiceDeps): PublicAlbumReadService => {
  const buildCover = (album: AlbumWithCoverRow) => {
    if (album.mediaItemId == null) {
      return undefined;
    }
    const cover = mapMediaItemRowToDBMediaItemRow(album);
    return {
      ...cover,
      tags: [],
      viewerReactions: [],
      reactionCounts: { total: 0, byEmoji: [] },
      // This is a mediaItem, however, it is special because it is
      // actually a feature of the album that can be added and removed but nothing else.
      operations: [],
    };
  };

  return {
    getAlbum: async (albumId: string): Promise<PublicAlbumProjection | undefined> => {
      const row = await albumReadRepository.getAlbumForPublicLink({ albumId, publicLinkId });
      if (!row) {
        return undefined;
      }

      const coverMedia = buildCover(row);

      return {
        id: row.id,
        title: row.title,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
        owner: {
          firstName: row.ownerFirstName,
          lastName: row.ownerLastName,
        },
        itemCount: row.itemCount,
        viewerMemberRole: row.viewerMemberRole,
        coverMedia,
        operations: [],
      };
    },

    getViewableAlbumItems: async ({
      albumId,
      collectionInfo,
    }: {
      albumId: string;
      collectionInfo: PublicAlbumItemCollectionInfo;
    }): Promise<PagedList<PublicAlbumItemProjection>> => {
      const albumItemsResult = await albumItemReadRepository.listAlbumItemsForPublicLink({
        albumId,
        publicLinkId,
        collectionInfo,
      });

      const dbMediaItems = albumItemsResult.nodes.map((albumItem) =>
        mapMediaItemRowToDBMediaItemRow(albumItem),
      );
      const enrichedMediaItems = indexByUnique(
        await enrichMediaItems.enrichPublic(publicLinkId, dbMediaItems),
      );

      const nodes = albumItemsResult.nodes.map(
        (albumItem) =>
          ({
            id: albumItem.id,
            orderIndex: albumItem.albumItemOrderIndex,
            createdAt: albumItem.createdAt,
            updatedAt: albumItem.updatedAt,
            mediaItem: enrichedMediaItems.get(albumItem.mediaItemId),
            operations: [],
          }) as PublicAlbumItemProjection,
      );
      return {
        nodes,
        totalCount: albumItemsResult.totalCount,
      };
    },
    getViewableAlbumMediaItemIds: async ({
      albumId,
      collectionInfo,
    }: {
      albumId: string;
      collectionInfo: PublicAlbumItemCollectionInfo;
    }): Promise<PagedList<string>> => {
      const albumItemsResult = await albumItemReadRepository.listAlbumItemsForPublicLink({
        albumId,
        publicLinkId,
        collectionInfo,
      });
      const ids = albumItemsResult.nodes.map((x) => x.mediaItemId);

      return {
        nodes: ids,
        totalCount: albumItemsResult.totalCount,
      };
    },
  };
};
