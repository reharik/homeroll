import {
  EntityId,
  InAppNotificationType,
  NotificationContainerType,
  NotificationKind,
  NotificationSubjectType,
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

export type InAppNotification = {
  id: string;
  viewerId: EntityId;
  containerType: NotificationContainerType;
  containerId: EntityId;
  subjectType: NotificationSubjectType;
  subjectId: EntityId;
  kind: InAppNotificationType;
  actorId: EntityId;
  eventId: string;
  correlationId: string;
  commentId?: EntityId;
  mediaItemId?: EntityId;
  albumId?: EntityId;
  reactionKind?: ReactionEmoji;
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
