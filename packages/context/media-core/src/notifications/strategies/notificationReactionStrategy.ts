import { EntityType, NotificationKind, ReactionEmoji } from '@packages/contracts';
import {
  SystemCommentRepository,
  SystemMediaItemRepository,
  SystemUserRepository,
} from '../../repositories';
import { NotificationStrategy, ResolvedNotification } from '../types';

type Deps = {
  systemCommentRepository: SystemCommentRepository;
  systemMediaItemRepository: SystemMediaItemRepository;
  systemUserRepository: SystemUserRepository;
};

// Was the inline match in asyncNotificationReactionHandler. Now a strategy, and the
// async-only-ness is DECLARED (branches: ['async']) rather than expressed as a missing
// in-app handler. Source == target (degenerate): nobody navigates to a specific reaction.
export const build__NotificationReactionStrategy = ({
  systemCommentRepository,
  systemMediaItemRepository,
  systemUserRepository,
}: Deps): NotificationStrategy<'reactionAdded'> => ({
  name: 'NotificationReactionStrategy',
  handles: ['reactionAdded'],
  branches: ['asyncWriter', 'inAppWriter'], // <- the grid hole, as data
  resolve: async (event): Promise<ResolvedNotification | undefined> => {
    let recipientId;
    if (event.containerType.equals(EntityType.comment)) {
      recipientId = (await systemCommentRepository.getCommentById(event.containerId)).authorId;
    } else if (event.containerType.equals(EntityType.mediaItem)) {
      recipientId = (await systemMediaItemRepository.getMediaItemById(event.containerId)).ownerId;
    } else {
      throw new Error('[Notification recipientStrategy]: invalid container type');
    }
    if (event.reactionKind.equals(ReactionEmoji.comment)) return;
    const [recipient] = await systemUserRepository.getUserContacts([recipientId]);

    return {
      recipients: recipient ? [recipient] : [],
      actorId: event.actorId,
      containerType: event.containerType,
      containerId: event.containerId,
      subjectType: event.containerType, // degenerate: subject == container
      subjectId: event.containerId,
      kind: NotificationKind.reactionAdded,
      eventId: event.eventId,
      correlationId: event.correlationId,
      reactionKind: event.reactionKind,
      mediaItemId: event.mediaItemId,
      commentId: event.commentId,
    };
  },
});
