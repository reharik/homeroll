import {
  EntityId,
  EntityType,
  InAppNotificationType,
  NotificationContainerType,
  NotificationKind,
  NotificationSubjectType,
} from '@packages/contracts';
import { RequestScopeLifeCycle } from '@packages/infrastructure';
import { prepareForDatabase } from '@reharik/smart-enum';
import { withEnumRevival } from '@reharik/smart-enum-knex';
import { UnitOfWork } from '../../infrastructure';
import { InAppNotification } from '../systemRepositories/systemInAppNotificationRepository';

export type InAppNotificationSummary = {
  /** Unseen activity on individually shared media items (container_type = mediaItem). */
  mediaItems: boolean;
  /** Unseen activity on shared albums (container_type = album). */
  albums: boolean;
};

// waiting for query
const inAppNotificationFields = [
  'id',
  'viewerId',
  'containerType',
  'containerId',
  'subjectType',
  'subjectId',
  'kind',
  'eventId',
  'correlationId',
  'mediaItemId',
  'albumId',
  'commentId',
  'reactionKind',
];

type MarkSeenWhereInput = {
  viewerId: EntityId;
  containerType: EntityType;
  containerId: EntityId;
  kind: InAppNotificationType;
};

export interface InAppNotificationRepository extends RequestScopeLifeCycle {
  getInAppNotification: (viewerId: EntityId) => Promise<InAppNotification[]>;
  markSeenWhere: ({
    viewerId,
    containerType,
    containerId,
    kind,
  }: MarkSeenWhereInput) => Promise<void>;
  markSeenByIds: ({ viewerId, ids }: { viewerId: EntityId; ids: EntityId[] }) => Promise<void>;
  markSeen: (
    containerType: EntityType,
    viewerId: EntityId,
    containerId?: EntityId,
  ) => Promise<void>;
}

type InAppNotificationRepositoryDeps = { uow: UnitOfWork };

export const build__InAppNotificationRepository = ({
  uow,
}: InAppNotificationRepositoryDeps): InAppNotificationRepository => ({
  getInAppNotification: async (viewerId: EntityId): Promise<InAppNotification[]> => {
    return withEnumRevival(
      uow
        .db()('inAppNotification')
        .where({ viewerId, seenAt: null })
        .whereNot('kind', NotificationKind.reactionAdded.value)
        .select<InAppNotification[]>(inAppNotificationFields),
      {
        containerType: NotificationContainerType,
        subjectType: NotificationSubjectType,
        kind: InAppNotificationType,
      },
    );
  },
  markSeenWhere: async ({
    viewerId,
    containerType,
    containerId,
    kind,
  }: MarkSeenWhereInput): Promise<void> => {
    await uow
      .db()('inAppNotification')
      .update({ seenAt: uow.db().fn.now() })
      .where(
        prepareForDatabase({
          viewerId,
          containerType,
          containerId,
          kind,
          seenAt: null,
        }),
      );
  },
  markSeenByIds: async ({
    viewerId,
    ids,
  }: {
    viewerId: EntityId;
    ids: EntityId[];
  }): Promise<void> => {
    await uow
      .db()('inAppNotification')
      .update({ seenAt: uow.db().fn.now() })
      .where({ viewerId, seenAt: null })
      .and.whereIn('id', ids);
  },

  // Clears ALL unseen activity at this container (every activity_kind) for the
  // viewer. Keyed on container_type + container_id only — opening an album must not
  // leave per-mediaItem (comment) dots behind, and vice versa.
  markSeen: async (containerType: EntityType, viewerId: EntityId, containerId?: string) => {
    const filterOnContainerId = containerId ? { containerId } : {};
    await uow
      .db()('inAppNotification')
      .update({ seenAt: uow.db().fn.now() })
      .where({
        containerType: containerType.value,
        ...filterOnContainerId,
        viewerId,
        seenAt: null,
      });
  },
});
