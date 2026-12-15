import { EntityId } from '@packages/contracts';
import { MediaItemReadRepository } from '../../../repositories/readRepositories/types';
import { ReadServiceBase } from '../readServiceBaseType';
import { MediaItemCollectionInfo, MediaItemProjection, PagedList } from '../types';
import { EnrichMediaItems } from './enrichMediaItems';

export interface ViewerMediaItemReadService extends ReadServiceBase {
  listMediaItems: (
    collectionInfo: MediaItemCollectionInfo,
  ) => Promise<PagedList<MediaItemProjection>>;
  listMediaItemIds: (collectionInfo: MediaItemCollectionInfo) => Promise<PagedList<string>>;
  getMediaItemForViewer: (args: {
    mediaItemId: EntityId;
  }) => Promise<MediaItemProjection | undefined>;
  getProcessingMediaItemsIds: () => Promise<EntityId[]>;
}

type ViewerMediaItemReadServiceDeps = {
  mediaItemReadRepository: MediaItemReadRepository;
  enrichMediaItems: EnrichMediaItems;
  viewerId: string;
};

export const build__ViewerMediaItemReadService = ({
  mediaItemReadRepository,
  enrichMediaItems,
  viewerId,
}: ViewerMediaItemReadServiceDeps): ViewerMediaItemReadService => {
  const listMediaItems = async (
    collectionInfo: MediaItemCollectionInfo,
  ): Promise<PagedList<MediaItemProjection>> => {
    const dbMediaItemsResult = await mediaItemReadRepository.listForViewer({
      viewerId,
      collectionInfo,
    });

    return {
      nodes: await enrichMediaItems.enrich(viewerId, dbMediaItemsResult.nodes),
      totalCount: dbMediaItemsResult.totalCount,
    };
  };
  const listMediaItemIds = async (
    collectionInfo: MediaItemCollectionInfo,
  ): Promise<PagedList<string>> => {
    const dbMediaItemsResult = await mediaItemReadRepository.listForViewer({
      viewerId,
      collectionInfo,
    });

    return {
      nodes: dbMediaItemsResult.nodes.map((x) => x.id),
      totalCount: dbMediaItemsResult.totalCount,
    };
  };
  const getMediaItemForViewer = async ({
    mediaItemId,
  }: {
    mediaItemId: EntityId;
  }): Promise<MediaItemProjection | undefined> => {
    const row = await mediaItemReadRepository.getForViewer({ mediaItemId, viewerId });
    if (!row) {
      return undefined;
    }
    const node = await enrichMediaItems.enrich(viewerId, [row]);

    return node[0];
  };
  const getProcessingMediaItemsIds = async () => {
    return mediaItemReadRepository.getProcessingItemIdsForViewer({ viewerId });
  };
  return {
    listMediaItems,
    listMediaItemIds,
    getMediaItemForViewer,
    getProcessingMediaItemsIds,
  };
};
