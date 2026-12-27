import { authenticatedWriteResolver } from '../../context/contextWrappers';
import type { Resolvers } from '../../generated/types.generated';

const viewerMutationResolvers: Pick<Resolvers, 'Mutation'> = {
  Mutation: {
    deleteAlbum: authenticatedWriteResolver(async (_parent, args, ctx) => {
      return ctx.writeServices.deleteAlbum({
        albumId: args.input.albumId,
      });
    }),
    markMediaItemNotificationsSeen: authenticatedWriteResolver(
      async (_parent, { mediaItemId }, ctx) => {
        return ctx.writeServices.markActivitySeen.markMediaItemSeen(mediaItemId);
      },
    ),
    markAlbumNotificationsSeen: authenticatedWriteResolver(async (_parent, { albumId }, ctx) => {
      return ctx.writeServices.markActivitySeen.markAlbumSeen(albumId);
    }),
    markAllNotificationsSeen: authenticatedWriteResolver(async (_parent, args, ctx) => {
      return ctx.writeServices.markActivitySeen.markAllSeen();
    }),

    deleteShareContact: authenticatedWriteResolver(async (_parent, args, ctx) => {
      const { handle } = args;
      return ctx.writeServices.deleteShareContactService(handle);
    }),
  },
};
export default viewerMutationResolvers;
