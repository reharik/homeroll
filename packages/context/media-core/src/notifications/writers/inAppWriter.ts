import { RequestScopeLifeCycle } from '@packages/infrastructure';
import { SystemInAppNotificationRepository } from '../../repositories';
import { ResolvedNotification } from '../types';

export interface InAppWriter extends NotificationWriter {
  readonly __brand?: 'inApp';
}

export interface NotificationWriter extends RequestScopeLifeCycle {
  (n: ResolvedNotification): Promise<void>;
}
type Deps = {
  systemInAppNotificationRepository: SystemInAppNotificationRepository;
};

// Dumb mapper: canonical -> in_app_notification row.
// - recipient -> viewerId (the recipient/viewer rename happens HERE, at the boundary)
// - stores actorId (needs a new actor_id column — see migration)
// - no channel / attempts (those are async/queue concepts)
export const build__InAppWriter =
  ({ systemInAppNotificationRepository }: Deps): InAppWriter =>
  async (n) => {
    await Promise.all(
      n.recipients.map((r) => {
        return systemInAppNotificationRepository.upsertActivityRow({
          id: crypto.randomUUID(),
          viewerId: r.id,
          actorId: n.actorId, // NEW — for "who" display + dot placement
          containerType: n.containerType,
          containerId: n.containerId,
          subjectType: n.subjectType,
          subjectId: n.subjectId,
          kind: n.kind,
          eventId: n.eventId,
          correlationId: n.correlationId,
          albumId: 'albumId' in n ? n.albumId : undefined,
          mediaItemId: 'mediaItemId' in n ? n.mediaItemId : undefined,
          commentId: 'commentId' in n ? n.commentId : undefined,
          reactionKind: 'reactionKind' in n ? n.reactionKind : undefined,
        });
      }),
    );
  };
