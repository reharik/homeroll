import { AlbumSortBy, MediaItemSortBy, SharedWithMeAlbumSortBy } from '@packages/contracts';
import { InAppNotification } from '@packages/media-core';
import { authenticatedReadResolver } from '../../context/contextWrappers';
import type { Resolvers } from '../../generated/types.generated';
import { ViewerParent } from '../parentModels';
import { standardizeCollectionInput } from '../standardizeInput';

const viewerResolvers: Pick<Resolvers, 'Query' | 'Viewer'> = {
  Query: {
    viewer: (_p, _a, ctx): ViewerParent | undefined => {
      if (ctx.kind !== 'authenticatedRead' && ctx.kind !== 'authenticatedWrite') {
        return undefined;
      }
      return ctx.viewer;
    },
  },
  Viewer: {
    albums: authenticatedReadResolver(async (_parent, { input }, ctx) => {
      const collectionInfo = standardizeCollectionInput<AlbumSortBy>(input.collectionInfo);
      const albumsRows =
        (await ctx.readServices.viewerAlbumReadService.listAlbums(collectionInfo)) || [];

      return {
        nodes: albumsRows.nodes,
        pageInfo: collectionInfo.pageInfo,
        totalCount: albumsRows.totalCount,
      };
    }),
    album: authenticatedReadResolver(async (_parent, { id }, ctx) => {
      return ctx.readServices.viewerAlbumReadService.getAlbum(id);
    }),
    mediaItem: authenticatedReadResolver(async (_parent, { id }, ctx) => {
      return await ctx.readServices.viewerMediaItemReadService.getMediaItemForViewer({
        mediaItemId: id,
      });
    }),

    mediaItems: authenticatedReadResolver(async (_parent, { input }, ctx) => {
      const collectionInfo = standardizeCollectionInput<MediaItemSortBy>(input.collectionInfo);
      const mediaItemsResult =
        await ctx.readServices.viewerMediaItemReadService.listMediaItems(collectionInfo);
      // be sure and update pageInfo when we have a paged list
      return {
        nodes: mediaItemsResult.nodes,
        totalCount: mediaItemsResult.totalCount,
        pageInfo: collectionInfo.pageInfo,
      };
    }),
    mediaItemIds: authenticatedReadResolver(async (_parent, { input }, ctx) => {
      if (input.collectionInfo.sortBy == undefined || input.collectionInfo.sortDir == undefined) {
        throw new Error('Invalid collection input: enum revival failed');
      }

      const collectionInfo = {
        pageInfo: {
          // There is a lot of infrastructure around the collectionInfo signature
          // so I'm not going to change it for these calls, but I will ignore the
          // limit parameter, because it should not be less than 10k.
          limit: 10000,
          // the point of this resolver is to get all the ids for a collection
          // while mimicking the sort of the grid parent. It shouldn't be paged.
          offset: 0,
        },
        sortBy: input.collectionInfo.sortBy,
        sortDir: input.collectionInfo.sortDir,
      };
      const mediaItemsResult =
        await ctx.readServices.viewerMediaItemReadService.listMediaItemIds(collectionInfo);

      return {
        nodes: mediaItemsResult.nodes,
        totalCount: mediaItemsResult.totalCount,
        pageInfo: collectionInfo.pageInfo,
      };
    }),
    processingMediaItemIds: authenticatedReadResolver(async (_parent, _args, ctx) => {
      return ctx.readServices.viewerMediaItemReadService.getProcessingMediaItemsIds();
    }),
    shareContacts: authenticatedReadResolver(async (_parent, _args, ctx) => {
      return ctx.readServices.viewerSharedContactsReadService.getShareContacts();
    }),

    sharedWithMeAlbums: authenticatedReadResolver(async (_parent, { input }, ctx) => {
      const collectionInfo = standardizeCollectionInput<SharedWithMeAlbumSortBy>(
        input.collectionInfo,
      );
      const albumsRows =
        (await ctx.readServices.viewerSharedWithMeAlbumReadService.listAlbums(collectionInfo)) ||
        [];

      return {
        nodes: albumsRows.nodes,
        pageInfo: collectionInfo.pageInfo,
        totalCount: albumsRows.totalCount,
      };
    }),
    inAppNotifications: authenticatedReadResolver(async (_parent, _args, ctx) => {
      let unseen: Promise<InAppNotification[]> | undefined;
      return {
        getUnseen: () =>
          (unseen ??= ctx.readServices.viewerHasInAppNotificationService.getUnseen()),
      };
    }),
    permissions: authenticatedReadResolver(async (parent) => {
      return {
        videoEnabled: parent.videoEnabled,
      };
    }),
  },
};

export default viewerResolvers;
