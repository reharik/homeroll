import {
  EntityId,
  InAppNotificationType,
  MediaKind,
  notEmpty,
  ReactionEmoji,
} from '@packages/contracts';
import { RequestScopeLifeCycle } from '@packages/infrastructure';
import { withEnumRevival } from '@reharik/smart-enum-knex';
import { UnitOfWork } from '../../infrastructure';
import { withUsableAlbumFor } from '../queryHelpers/withUsableAlbumFor';
import { withVisibleReadyMediaItem } from '../queryHelpers/withVisibleReadyMediaItem';

type NotificationRow = {
  id: EntityId;
  kind: InAppNotificationType;
  createdAt: Date;
  seenAt?: Date;
  correlationId: string;
  reactionKind?: Exclude<ReactionEmoji, typeof ReactionEmoji.comment>;
  actorId: EntityId;
  actorFirstName: string;
  actorLastName: string;
  commentId: EntityId;
  commentBody: string;
  authorId: EntityId;
  authorFirstName: string;
  authorLastName: string;
  mediaItemId: EntityId;
  mediaItemKind: MediaKind;
  albumId: EntityId;
  albumName: string;
};

type Person = {
  id: EntityId;
  firstName: string;
  lastName: string;
};

export type InAppNotification = {
  id: EntityId;
  kind: InAppNotificationType;
  createdTime: Date;
  seen: boolean;
  correlationId: string;
  reactionKind?: Exclude<ReactionEmoji, typeof ReactionEmoji.comment>;
  actor?: Person;
  comment?: {
    id: EntityId;
    snippet: string;
    author?: Person;
  };
  mediaItem?: { id: EntityId; kind: MediaKind };
  album?: { id: EntityId; name: string };
};

type MarkSeenWhereInput =
  { viewerId: EntityId; mediaItemId: EntityId } | { viewerId: EntityId; albumId: EntityId };

export interface InAppNotificationRepository extends RequestScopeLifeCycle {
  getLatest: (viewerId: EntityId, limit: number) => Promise<InAppNotification[]>;
  getUnseen: (viewerId: EntityId) => Promise<InAppNotification[]>;
  markSeenWhere: (input: MarkSeenWhereInput) => Promise<void>;
  markAllSeen: (viewerId: EntityId) => Promise<void>;
}

type InAppNotificationRepositoryDeps = { uow: UnitOfWork };

export const build__InAppNotificationRepository = ({
  uow,
}: InAppNotificationRepositoryDeps): InAppNotificationRepository => {
  const notificationQuery = (viewerId: string) => {
    return withEnumRevival(
      uow
        .db()('inAppNotification as n')
        .leftJoin('user as actor', 'actor.id', 'n.actorId')
        .leftJoin('comment as c', 'c.id', 'n.commentId')
        .leftJoin('user as author', 'author.id', 'c.authorId')
        .leftJoin('mediaItem as mi', 'mi.id', 'n.mediaItemId')
        .leftJoin('album', withUsableAlbumFor(uow.db(), viewerId))
        .where('n.viewerId', viewerId)
        .whereNull('c.deletedAt')
        .modify(withVisibleReadyMediaItem(uow.db(), viewerId))
        .select(
          'n.id',
          'n.kind',
          'n.createdAt',
          'n.seenAt',
          'n.correlationId',
          'n.reactionKind',
          'actor.id as actorId',
          'actor.firstName as actorFirstName',
          'actor.lastName as actorLastName',
          'c.id as commentId',
          'c.body as commentBody',
          'author.id as authorId',
          'author.firstName as authorFirstName',
          'author.lastName as authorLastName',
          'mi.id as mediaItemId',
          'mi.kind as mediaItemKind',
          'album.id as albumId',
          'album.title as albumName',
        ),
      {
        reactionKind: ReactionEmoji,
        mediaItemKind: MediaKind,
        kind: InAppNotificationType,
      },
    );
  };

  const toNotification = (r: NotificationRow): InAppNotification => ({
    id: r.id,
    kind: r.kind,
    createdTime: r.createdAt,
    seen: r.seenAt != null,
    correlationId: r.correlationId,
    reactionKind: r.reactionKind,
    actor: r.actorId
      ? {
          id: r.actorId,
          firstName: r.actorFirstName,
          lastName: r.actorLastName,
        }
      : undefined,
    comment: r.commentId
      ? {
          id: r.commentId,
          snippet: r.commentBody.slice(0, 140),
          author: r.authorId
            ? {
                id: r.authorId,
                firstName: r.authorFirstName,
                lastName: r.authorLastName,
              }
            : undefined,
        }
      : undefined,
    mediaItem: r.mediaItemId ? { id: r.mediaItemId, kind: r.mediaItemKind } : undefined,
    album: r.albumId ? { id: r.albumId, name: r.albumName } : undefined,
  });
  const getLatest = async (viewerId: string, limit: number) => {
    const rows = await notificationQuery(viewerId)
      .orderBy([
        { column: 'n.createdAt', order: 'desc' },
        { column: 'n.id', order: 'desc' },
      ])
      .limit(limit);
    return rows.map(toNotification);
  };
  const getUnseen = async (viewerId: string) => {
    const rows = await notificationQuery(viewerId).whereNull('n.seenAt');
    return rows.map(toNotification);
  };

  const markSeenWhere = async (input: MarkSeenWhereInput): Promise<void> => {
    const { viewerId, ...filter } = input;
    const ids = Object.values(filter).filter(notEmpty);
    if (!viewerId || ids.length !== 1) {
      throw new Error(
        `markSeenWhere needs a viewerId and exactly one of 'albumId', 'mediaItemId'; got ${JSON.stringify(input)}`,
      );
    }
    await uow
      .db()('inAppNotification')
      .where({ viewerId, ...filter })
      .whereNull('seenAt')
      .update({ seenAt: uow.db().fn.now() });
  };

  const markAllSeen = async (viewerId: EntityId): Promise<void> => {
    await uow
      .db()('inAppNotification')
      .where({ viewerId })
      .whereNull('seenAt')
      .update({ seenAt: uow.db().fn.now() });
  };

  return { getLatest, getUnseen, markSeenWhere, markAllSeen };
};
