import { authenticatedReadResolver } from '../../context/contextWrappers';
import { Resolvers } from '../../generated/types.generated';

const inAppNotificationResolver: Pick<Resolvers, 'InAppNotifications'> = {
  InAppNotifications: {
    latest: authenticatedReadResolver(async (_parent, args, ctx) =>
      ctx.readServices.viewerHasInAppNotificationService.getLatest(args.limit),
    ),
    unseen: authenticatedReadResolver(async (_parent, _args, ctx) => _parent.getUnseen()),
    unseenCount: authenticatedReadResolver(
      async (_parent, _args, ctx) => (await _parent.getUnseen()).length,
    ),
  },
};

export default inAppNotificationResolver;
