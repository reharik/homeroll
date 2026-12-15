import { AlbumItemSortBy, EntityType } from '@packages/contracts';
import { authenticatedReadResolver, publicResolver } from '../../context/contextWrappers';
import type { Resolvers } from '../../generated/types.generated';
import { standardizeCollectionInput } from '../standardizeInput';

const publicAlbumResolver: Pick<Resolvers, 'PublicAlbum'> = {
  PublicAlbum: {
    coverMedia: publicResolver((album) => {
      // Album ( parent ) always get coverMedia on query. If that stops
      // being the case we need to add the query here.
      return album.coverMedia;
    }),
    items: publicResolver(async (album, { input }, ctx) => {
      const collectionInfo = standardizeCollectionInput<AlbumItemSortBy>(input.collectionInfo);

      const { nodes, totalCount } =
        await ctx.publicReadServices.publicAlbumReadService.getViewableAlbumItems({
          albumId: album.id,
          collectionInfo,
        });

      return { nodes, totalCount, pageInfo: collectionInfo.pageInfo };
    }),
    mediaItemIds: publicResolver(async (album, { input }, ctx) => {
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

      const { nodes, totalCount } =
        await ctx.publicReadServices.publicAlbumReadService.getViewableAlbumMediaItemIds({
          albumId: album.id,
          collectionInfo,
        });

      return { nodes, totalCount, pageInfo: collectionInfo.pageInfo };
    }),
    comments: authenticatedReadResolver(async (parent, args, ctx) => {
      const collectionInfo = args.input.collectionInfo;
      const nodes = await ctx.agnosticReadServices.commentReadService.listComments({
        targetType: EntityType.album,
        targetId: parent.id,
        collectionInfo,
      });
      return {
        nodes,
        pageInfo: collectionInfo.pageInfo,
        totalCount: nodes.length,
      };
    }),
  },
};

export default publicAlbumResolver;
