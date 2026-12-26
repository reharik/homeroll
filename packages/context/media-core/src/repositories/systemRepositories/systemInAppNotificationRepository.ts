import {
  EntityId,
  InAppNotificationType,
  NotificationKind,
  ReactionEmoji,
} from '@packages/contracts';
import { RequestScopeLifeCycle } from '@packages/infrastructure';
import { prepareForDatabase } from '@reharik/smart-enum';
import { UnitOfWork } from '../../infrastructure';

export interface SystemInAppNotificationRepository extends RequestScopeLifeCycle {
  upsertActivityRow: (upsert: InAppNotificationInput) => Promise<void>;
}

export type SystemInAppNotificationRepositoryDeps = {
  uow: UnitOfWork;
};

type InAppNotification = {
  id: string;
  viewerId: EntityId;
  kind: InAppNotificationType;
  eventId: string;
  correlationId: string;
  reactionKind?: Exclude<ReactionEmoji, typeof ReactionEmoji.comment>;
  actorId?: EntityId;
  commentId?: EntityId;
  mediaItemId?: EntityId;
  albumId?: EntityId;
};

type InAppNotificationInput = Omit<InAppNotification, 'kind'> & { kind: NotificationKind };

export const build__SystemInAppNotificationRepository = ({
  uow,
}: SystemInAppNotificationRepositoryDeps): SystemInAppNotificationRepository => ({
  upsertActivityRow: async (upsert: InAppNotificationInput) => {
    await uow
      .db()('inAppNotification')
      .insert(prepareForDatabase({ ...upsert }))
      .onConflict(['viewerId', 'eventId'])
      .ignore();
  },
});
