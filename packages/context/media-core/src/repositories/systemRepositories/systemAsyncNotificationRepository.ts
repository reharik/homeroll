import { AsyncNotificationKind, EntityId, NotificationKind } from '@packages/contracts';
import { RequestScopeLifeCycle } from '@packages/infrastructure';
import { prepareForDatabase } from '@reharik/smart-enum';
import { UnitOfWork } from '../../infrastructure';

export interface SystemAsyncNotificationRepository extends RequestScopeLifeCycle {
  upsertRecipientRow: (upsert: AsyncNotificationInput) => Promise<number[]>;
}

export type SystemAsyncNotificationRepositoryDeps = {
  uow: UnitOfWork;
};

// Template names are owned by the notifications context (its `TemplateName`).
// They are mirrored here as a local literal union on purpose: media-core must
// not depend on @packages/notifications (independent sibling contexts). The
// worker — which composes both — maps this to the real TemplateName at send
// time. `null` = no template wired for this kind yet.
export type NotificationTemplate = 'shareInvite' | 'albumActivity';

export type AsyncNotification = {
  id: string;
  channel: 'email' | 'sms';
  kind: AsyncNotificationKind;
  recipientId: EntityId;
  attempts: number;
  eventId: string;
  correlationId: string;
  actorId?: EntityId;
  commentId?: EntityId;
  mediaItemId?: EntityId;
  albumId?: EntityId;
  // The grant this notification was minted for, when there is one. Undefined for the
  // activity kinds (itemAdded / commentPosted / replyPosted / reactionAdded), whose
  // events describe activity on an album or item rather than on a grant and carry no
  // authorization at all. Only the two `immediate` kinds can be attributed; the fast
  // sweep copies this onto the EmailDelivery row so the share roster can join on it.
  // The domain calls this an Authorization; the column matches the `access_grant`
  // table (and email_delivery.access_grant_id), which is why the names differ.
  accessGrantId?: EntityId;
};

type AsyncNotificationInput = Omit<AsyncNotification, 'kind'> & {
  kind: NotificationKind;
};

export const build__SystemAsyncNotificationRepository = ({
  uow,
}: SystemAsyncNotificationRepositoryDeps): SystemAsyncNotificationRepository => ({
  upsertRecipientRow: async (upsert: AsyncNotificationInput) => {
    // One row per (channel, recipient, event). A conflict means the same event was
    // dispatched twice, so the row already queued is the right one: keep it. A re-share
    // is a new event and gets its own row carrying its own accessGrantId.
    return uow
      .db()('asyncNotification')
      .insert(prepareForDatabase(upsert))
      .onConflict(['channel', 'recipientId', 'eventId'])
      .ignore();
  },
  // NOT a claim despite the name: plain SELECT, no lock, no status flip. Safe
  // only while exactly one worker process runs. A second worker would select
  // the same rows and double-send. Add SKIP LOCKED + a claim flip before
  // scaling out.
});
