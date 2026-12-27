import {
  AsyncNotificationKind,
  BatchedPayloadKind,
  EntityType,
  filterByMember,
  notEmpty,
  toDisplayName,
} from '@packages/contracts';
import { groupByMapping, indexBy, Logger } from '@packages/infrastructure';
import { ReactionItem, ReactionSection } from '@packages/notifications';
import { AsyncNotification, SystemUserRepository } from '@packages/worker-core';
import { pickEnum } from '@reharik/smart-enum';
import { RowOutcome } from '../../outcomeCleanup';
import { splitByRequiredIds } from '../../splitByRequiredIds';
import { ActivityResult, BatchedEmailPayload } from './types';

export interface ReactionActivity extends BatchedEmailPayload {
  execute: (rows: AsyncNotification[]) => Promise<ActivityResult>;
}

type ReactionActivityDeps = {
  systemUserRepository: SystemUserRepository;
  logger: Logger;
};

export const build__ReactionActivity = ({
  systemUserRepository,
  logger,
}: ReactionActivityDeps): ReactionActivity => ({
  execute: async (rows): Promise<ActivityResult> => {
    const reactionRowKind = pickEnum(AsyncNotificationKind, ['reactionAdded']);
    const { complete: reactionRows, incomplete } = splitByRequiredIds(
      filterByMember(rows, 'kind', reactionRowKind),
      ['mediaItemId'],
      logger,
    );
    const users = await systemUserRepository.getActiveUsers(
      reactionRows.map((x) => x.actorId).filter(notEmpty),
    );
    const userMap = indexBy(users);

    // resolve each row ONCE → row + its fate + (if resolved) the rendered line.
    const resolved = reactionRows.map((row) => {
      const user = row.actorId ? userMap.get(row.actorId) : undefined;
      if (!user) {
        return { row, result: 'skipped' as const, reason: 'actor not found / inactive' };
      }
      // commentId present = the reaction is on that comment. mediaItemId is always the
      // photo (the comment's photo in that case), so it is the link target either way.
      const line: ReactionItem = {
        reactorName: toDisplayName(user),
        reactionTargetType: row.commentId ? EntityType.comment : EntityType.mediaItem,
      };
      return {
        row,
        result: 'resolved' as const,
        recipientId: row.recipientId,
        targetId: row.commentId ?? row.mediaItemId,
        mediaId: row.mediaItemId,
        line,
      };
    });

    const deadRows: RowOutcome[] = [
      ...incomplete,
      ...resolved.filter((r) => r.result === 'skipped'),
    ].map(({ row, reason }) => ({ row, result: 'skipped' as const, reason }));

    const survivors = resolved.filter(
      (r): r is Extract<(typeof resolved)[number], { result: 'resolved' }> =>
        r.result === 'resolved',
    );
    const byRecipient = groupByMapping(survivors, (r) => r.recipientId);

    const reactionSection = new Map<string, ReactionSection>();
    for (const [recipientId, rs] of byRecipient) {
      const byItem = groupByMapping(rs, (r) => r.targetId);
      const items = [...byItem].map(([targetId, itemRs]) => ({
        targetId,
        mediaId: itemRs[0].mediaId, // uniform per group: same target ⇒ same mediaId
        reactions: itemRs.map((r) => r.line),
      }));
      reactionSection.set(recipientId, items);
    }

    return {
      kind: BatchedPayloadKind.reaction,
      activity: reactionSection,
      deadRows,
      livingRows: survivors.map((r) => r.row),
    };
  },
});
