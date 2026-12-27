import { ScopedLogger } from '@packages/infrastructure';
import { SystemAsyncNotificationRepository } from '../../repositories';
import { NotificationWriter } from './inAppWriter';

export interface AsyncWriter extends NotificationWriter {
  readonly __brand?: 'async';
}
type Deps = {
  systemAsyncNotificationRepository: SystemAsyncNotificationRepository;
  scopedLogger: ScopedLogger;
};

// Dumb mapper: canonical -> async_notification (queue) row.
// - sets channel + attempts (queue/delivery concerns)
// - uses the renamed target* columns (was aggregate*) + new source* columns
// - no data bag: token left it (-> source=authorization), commentId left it (-> source)
export const build__AsyncWriter =
  ({ systemAsyncNotificationRepository, scopedLogger }: Deps): AsyncWriter =>
  async (n) => {
    scopedLogger.info('[AsyncWriter] enqueueing async_notification row(s)', {
      kind: n.kind.value,
      recipientIds: n.recipients.map((x) => x.id),
      albumId: 'albumId' in n ? n.albumId : undefined,
      mediaItemId: 'mediaItemId' in n ? n.mediaItemId : undefined,
      commentId: 'commentId' in n ? n.commentId : undefined,
    });
    await Promise.all(
      n.recipients.map((r) =>
        systemAsyncNotificationRepository.upsertRecipientRow({
          id: crypto.randomUUID(),
          channel: 'email', // becomes a real choice when SMS lands
          kind: n.kind,
          recipientId: r.id,
          actorId: n.actorId,
          accessGrantId: n.accessGrantId, // undefined for the activity kinds
          attempts: 0,
          eventId: n.eventId,
          correlationId: n.correlationId,
          albumId: 'albumId' in n ? n.albumId : undefined,
          mediaItemId: 'mediaItemId' in n ? n.mediaItemId : undefined,
          commentId: 'commentId' in n ? n.commentId : undefined,
        }),
      ),
    );
  };
