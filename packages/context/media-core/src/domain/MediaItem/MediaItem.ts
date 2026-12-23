import type { ActorId, AuditRecord, EntityId, VOCollection } from '@packages/contracts';
import {
  AppErrorCollection,
  EntityType,
  fail,
  MediaItemStatus,
  MediaKind,
  ok,
  OperationResult,
} from '@packages/contracts';
import { groupByMapping } from '@packages/infrastructure';
import { DBReactionCounts } from '../../services/readServices/types';
import {
  MediaItemTag,
  Reaction,
} from '../../services/writeServices/mediaItem/writeMediaItem.types';
import { AggregateRoot } from '../AggregateRoot';

export type MediaItemTagRecord = Omit<MediaItemTag, 'id'> & {
  id: string;
};

export type MediaItemReactionRecord = Omit<Reaction, 'id'> & {
  id: string;
};

export type MediaItemProps = Omit<
  CreateMediaItemInput,
  'status' | 'title' | 'description' | 'takenAt'
> & {
  ownerId: EntityId;
  status: MediaItemStatus;
  title?: string | null;
  description?: string | null;
  takenAt?: Date | null;
  takenAtUtcOffsetMinutes?: number | null;
  reactionCounts?: DBReactionCounts;
};

export type MediaItemRecord = MediaItemProps & {
  id: EntityId;
} & AuditRecord;

export type MediaItemChildRecords = {
  tags: MediaItemTagRecord[];
  reactions: MediaItemReactionRecord[];
};

export type CreateMediaItemInput = {
  kind: MediaKind;
  status?: MediaItemStatus;
  mimeType: string;
  sizeBytes?: number;
  width?: number;
  height?: number;
  durationMs?: number;
  originalFileName?: string;
  title?: string;
  description?: string;
  takenAt?: Date;
};

export class MediaItem extends AggregateRoot<MediaItemRecord> {
  protected props: MediaItemProps;
  #tags: MediaItemTag[] = [];
  #removedTags: { mediaItemId: EntityId; userTagId: EntityId }[] = [];
  #addedTags: Omit<MediaItemTag, 'label'>[] = [];
  #reactions: Reaction[] = [];
  #addedReactions: Reaction[] = [];
  #removedReactions: { targetId: EntityId; targetType: string; userId: EntityId; emoji: string }[] =
    [];

  #computedReactionCounts(): void {
    const byEmoji = groupByMapping(
      this.#reactions,
      (r) => r.emoji,
      (r) => ({ userId: r.userId, firstName: r.firstName, lastName: r.lastName }),
    );

    this.props.reactionCounts = {
      total: this.#reactions.length,
      byEmoji: Array.from(byEmoji, ([emoji, reactors]) => ({
        emoji: emoji.value,
        count: reactors.length,
        reactors,
      })),
    };
  }

  private constructor(actorId: ActorId, props: MediaItemProps, id?: EntityId) {
    super(id, actorId, 'media_item');
    this.props = {
      ...props,
    };
    this.props.ownerId = actorId;
    this.#computedReactionCounts();
  }

  static create(input: CreateMediaItemInput, actorId: ActorId): MediaItem {
    return new MediaItem(actorId, {
      ...input,
      sizeBytes: input.sizeBytes ?? 0,
      status: MediaItemStatus.pending,
      ownerId: actorId,
    });
  }

  static rehydrate(record: MediaItemRecord, childRecords: MediaItemChildRecords): MediaItem {
    const mediaItem = new MediaItem(record.createdBy, record, record.id);

    mediaItem.rehydrateAudit(record);
    mediaItem.#tags = [...(childRecords.tags ?? [])];
    mediaItem.#reactions = [...(childRecords.reactions ?? [])];
    mediaItem.#computedReactionCounts();
    return mediaItem;
  }

  addTags(tags: MediaItemTag[]): OperationResult {
    const newTags = tags.map((tag) => ({
      ...tag,
      id: crypto.randomUUID(),
    }));

    this.#tags = [...this.#tags, ...newTags];
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    this.#addedTags = [...this.#addedTags, ...newTags.map(({ label, ...rest }) => rest)];
    return ok(undefined);
  }

  removeTags(tagIds: { mediaItemId: EntityId; userTagId: EntityId }[]): OperationResult {
    this.#tags = this.#tags.filter(
      (t) => !tagIds.some((removeTag) => removeTag.userTagId === t.userTagId),
    );
    this.#removedTags = [...this.#removedTags, ...tagIds];
    return ok(undefined);
  }

  tags(): readonly MediaItemTag[] {
    return this.#tags;
  }

  updateItemDetails(
    {
      title,
      description,
      takenAt,
    }: { title?: string | null; description?: string | null; takenAt?: Date | null },
    actorId: ActorId,
  ): OperationResult {
    this.props.title = title;
    this.props.description = description;
    this.props.takenAt = takenAt;
    this.touch(actorId);
    return ok(undefined);
  }

  title(): string | undefined {
    return this.props.title ?? undefined;
  }

  description(): string | undefined {
    return this.props.description ?? undefined;
  }

  takenAt(): Date | undefined {
    return this.props.takenAt ?? undefined;
  }

  ownerId(): EntityId {
    return this.props.ownerId;
  }

  status(): MediaItemStatus {
    return this.props.status;
  }

  kind(): MediaKind {
    return this.props.kind;
  }

  mimeType(): string {
    return this.props.mimeType;
  }

  sizeBytes(): number {
    return this.props.sizeBytes ?? 0;
  }

  width(): number | undefined {
    return this.props.width;
  }

  height(): number | undefined {
    return this.props.height;
  }

  /**
   * After the original object exists in storage: persist size (and optional mime).  /**
   * After the original object exists in storage: persist size (and optional mime).
   * - Photo: pending → PROCESSING (awaiting display/thumbnail derivatives in storage).
   * - Video: pending → READY (no derivative pipeline; UI uses placeholders for thumbnails until a poster pipeline exists).
   */
  completeUploadedWithMetadata(
    input: { sizeBytes: number; mimeType?: string },
    kind: MediaKind,
    actorId: ActorId,
  ): OperationResult {
    if (!this.props.status.equals(MediaItemStatus.pending)) {
      return fail(AppErrorCollection.mediaItem.StatusNotPending);
    }
    this.props.sizeBytes = input.sizeBytes;
    if (input.mimeType !== undefined && input.mimeType.length > 0) {
      this.props.mimeType = input.mimeType;
    }
    this.props.status = MediaItemStatus.processing;
    this.touch(actorId);
    return ok(undefined);
  }

  // /**
  //  * After display (and thumbnail) derivatives exist in storage: processing (or legacy uploaded) → ready.
  //  * Item-level width/height reflect the display derivative dimensions.
  //  */
  // markReadyAfterDerivatives(
  //   input: { displayWidth: number; displayHeight: number },
  //   actorId: ActorId,
  // ): OperationResult {
  //   if (!this.props.status.equals(MediaItemStatus.processing)) {
  //     return fail(AppErrorCollection.mediaItem.StatusNotUploaded);
  //   }
  //   const w = Math.round(input.displayWidth);
  //   const h = Math.round(input.displayHeight);
  //   if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0) {
  //     return fail(ContractError.InvalidMediaDimensions);
  //   }
  //   this.props.width = w;
  //   this.props.height = h;
  //   this.props.status = MediaItemStatus.ready;
  //   this.touch(actorId);
  //   return ok(undefined);
  // }

  /**
   * Terminal outcome of the derivative pipeline: processing → failed. Without this the
   * item sits at PROCESSING forever after a dead job and the upload UI polls until it
   * times out. Idempotent, and a no-op for any other status (a concurrently-readied or
   * deleted item must not be dragged back to failed).
   */
  markProcessingFailed(actorId: ActorId): OperationResult {
    if (this.props.status.equals(MediaItemStatus.failed)) {
      return ok(undefined);
    }
    if (!this.props.status.equals(MediaItemStatus.processing)) {
      return fail(AppErrorCollection.mediaItem.StatusNotUploaded);
    }
    this.props.status = MediaItemStatus.failed;
    this.touch(actorId);
    return ok(undefined);
  }

  toggleReaction(item: Reaction, actorId: ActorId): OperationResult {
    const reaction = this.#reactions.find(
      (r) => r.emoji.equals(item.emoji) && r.userId === item.userId,
    );
    if (reaction) {
      this.#removedReactions.push({
        targetId: this.id(),
        targetType: EntityType.mediaItem.value,
        userId: item.userId,
        emoji: item.emoji.value,
      });
      this.#reactions = this.#reactions.filter((r) => r.id !== reaction.id);
    } else {
      const newReaction = {
        ...item,
        id: crypto.randomUUID(),
        targetId: this.id(),
        targetType: EntityType.mediaItem,
        updatedBy: actorId,
        updatedAt: new Date(),
      };
      this.#addedReactions.push(newReaction);
      this.#reactions.push(newReaction);
      this.recordEvent(
        'reactionAdded',
        {
          containerId: this.id(),
          containerType: EntityType.mediaItem,
          reactionKind: item.emoji,
          mediaItemId: this.id(),
        },
        actorId,
      );
    }
    this.#computedReactionCounts();
    this.touch(actorId);
    return ok(undefined);
  }

  VOs(): Record<string, VOCollection> {
    return {
      tags: {
        upsert: this.#addedTags,
        removed: this.#removedTags,
        conflictKeys: ['mediaItemId', 'userTagId'],
        tableName: 'media_item_tag',
      },
      reactions: {
        upsert: this.#addedReactions,
        removed: this.#removedReactions,
        conflictKeys: ['targetId', 'targetType', 'userId', 'emoji'],
        tableName: 'reaction',
      },
    };
  }
}
