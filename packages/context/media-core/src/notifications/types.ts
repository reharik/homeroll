import {
  EntityId,
  NotificationContainerType,
  NotificationKind,
  NotificationSubjectType,
  ReactionEmoji,
} from '@packages/contracts';
import { RequestScopeLifeCycle } from '@packages/infrastructure';
import { DomainEvent } from '../domainEvents';
import { UserContact } from '../repositories';

export type NotificationBranch = 'inAppWriter' | 'asyncWriter';

// Minimal recipient: id + status is all the dispatcher guards need.
// Email/name hydration for the actual send happens later in the async batcher.
export type Recipient = Pick<UserContact, 'id' | 'userStatus'>;

type ResolvedBase = {
  recipients: Recipient[];
  actorId: EntityId;
  containerType: NotificationContainerType; // container / context
  containerId: EntityId;
  subjectType: NotificationSubjectType; // most-specific entity; == container when none finer; authorization for token cases
  subjectId: EntityId;
  accessGrantId?: EntityId; // the grant this was minted for; absent for the activity kinds
  eventId: string;
  correlationId: string;
};

type CommentKinds = typeof NotificationKind.commentPosted | typeof NotificationKind.replyPosted;
export type ResolvedNotification =
  | (ResolvedBase & {
      kind: typeof NotificationKind.itemAdded;
      albumId: string;
      mediaItemId: string;
    })
  | (ResolvedBase & {
      kind: typeof NotificationKind.albumShared | typeof NotificationKind.guestAlbumShared;
      albumId: string;
    })
  | (ResolvedBase & { kind: typeof NotificationKind.albumShared; albumId: string })
  | (ResolvedBase & { kind: CommentKinds; commentId: string; mediaItemId: string })
  | (ResolvedBase & { kind: CommentKinds; commentId: string; albumId: string })
  | (ResolvedBase & {
      kind: typeof NotificationKind.reactionAdded;
      commentId?: string;
      mediaItemId: string;
      reactionKind: ReactionEmoji;
    });

// One per event kind. `branches` declares routing — the grid holes live here,
// as data, not as missing files.
export interface NotificationStrategy<
  K extends DomainEvent['kind'] = DomainEvent['kind'],
> extends RequestScopeLifeCycle {
  name: string; // log identity — which strategy won the dispatcher's kind lookup
  handles: K[];
  branches: NotificationBranch[];
  resolve: (event: Extract<DomainEvent, { kind: K }>) => Promise<ResolvedNotification | undefined>;
}
