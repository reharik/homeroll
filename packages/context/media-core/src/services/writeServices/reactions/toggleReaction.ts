import type { EntityId } from '@packages/contracts';
import {
  AppErrorCollection,
  EntityType,
  fail,
  ok,
  OperationResult,
  ReactionEmoji,
  User,
} from '@packages/contracts';
import type { CommentRepository } from '../../../repositories/domainRepositories/commentRepository';
import { MediaItemRepository } from '../../../repositories/domainRepositories/mediaItemRepository';
import { ValidateOperationService } from '../../readServices/ValidateOperationService';
import { Reaction } from '../mediaItem/writeMediaItem.types';
import { WriteServiceBase } from '../writeServiceBaseType';

export type ToggleReactionCommand = {
  targetType: EntityType;
  targetId: EntityId;
  emoji: ReactionEmoji;
  viewer: User;
};

export type ToggleReactionResult = { targetType: EntityType; targetId: EntityId };

export interface ToggleReaction extends WriteServiceBase {
  (command: ToggleReactionCommand): Promise<OperationResult<ToggleReactionResult>>;
}

type ToggleReactionDeps = {
  commentRepository: CommentRepository;
  mediaItemRepository: MediaItemRepository;
  validateOperationService: ValidateOperationService;
};

export const build__ToggleReaction = ({
  commentRepository,
  mediaItemRepository,
  validateOperationService,
}: ToggleReactionDeps): ToggleReaction => {
  return async (command: ToggleReactionCommand): Promise<OperationResult<ToggleReactionResult>> => {
    const { targetType, targetId, emoji, viewer } = command;
    const newReaction: Reaction = {
      id: crypto.randomUUID(),
      targetType,
      targetId,
      emoji,
      firstName: viewer.firstName,
      lastName: viewer.lastName,
      userId: viewer.id,
      createdBy: viewer.id,
      createdAt: new Date(),
      updatedBy: viewer.id,
      updatedAt: new Date(),
    };
    if (targetType.equals(EntityType.mediaItem)) {
      const mediaItem = await mediaItemRepository.getById(targetId);
      if (!mediaItem) {
        return fail(AppErrorCollection.reaction.ReactionTargetNotFound);
      }
      const isAbleToView = await validateOperationService.authorizeMediaView({
        mediaItemId: targetId,
        viewerId: viewer.id,
      });
      if (!isAbleToView) {
        return isAbleToView;
      }
      mediaItem.toggleReaction(newReaction, viewer.id);
      await mediaItemRepository.save(mediaItem);
    } else {
      const comment = await commentRepository.getById(targetId);
      if (!comment) {
        return fail(AppErrorCollection.reaction.ReactionTargetNotFound);
      }
      const isAbleToView = await validateOperationService.authorizeMediaView({
        mediaItemId: comment.targetId(),
        viewerId: viewer.id,
      });
      if (!isAbleToView.success) {
        return isAbleToView;
      }
      comment.toggleReaction(newReaction, viewer.id);
      await commentRepository.save(comment);
    }

    return ok({ targetType, targetId });
  };
};
