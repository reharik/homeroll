import { AsyncNotificationKind, BatchedPayloadKind, filterByMember } from '@packages/contracts';
import { groupByMapping, indexBy, Logger } from '@packages/infrastructure';
import { CommentSection } from '@packages/notifications';
import {
  AsyncNotification,
  SystemCommentRepository,
  SystemUserRepository,
} from '@packages/worker-core';
import { pickEnum } from '@reharik/smart-enum';
import { RowOutcome } from '../../outcomeCleanup';
import { splitByRequiredIds } from '../../splitByRequiredIds';
import { ActivityResult, BatchedEmailPayload } from './types';

export interface CommentActivity extends BatchedEmailPayload {
  execute: (rows: AsyncNotification[]) => Promise<ActivityResult>;
}

type CommentActivityDeps = {
  systemUserRepository: SystemUserRepository;
  systemCommentRepository: SystemCommentRepository;
  logger: Logger;
};

const truncate = (s: string, max = 140) => {
  if ([...s].length <= max) return s; // [...s] counts by code POINT, not unit
  const clipped = [...s].slice(0, max).join(''); // never splits a surrogate pair
  const lastSpace = clipped.lastIndexOf(' ');
  return (lastSpace > max * 0.6 ? clipped.slice(0, lastSpace) : clipped) + '…';
};

export const build__CommentActivity = ({
  systemUserRepository,
  systemCommentRepository,
  logger,
}: CommentActivityDeps): CommentActivity => ({
  execute: async (rows): Promise<ActivityResult> => {
    const commentRowKind = pickEnum(AsyncNotificationKind, ['commentPosted', 'replyPosted']);
    const { complete: commentRows, incomplete } = splitByRequiredIds(
      filterByMember(rows, 'kind', commentRowKind),
      ['commentId', 'mediaItemId'],
      logger,
    );

    const comments = await systemCommentRepository.getCommentsByIds(
      commentRows.map((x) => x.commentId),
    );
    const users = await systemUserRepository.getUserContacts(comments.map((x) => x.authorId));
    const userMap = indexBy(users);
    const commentMap = indexBy(comments);

    // resolve each row ONCE → row + its fate + (if resolved) the rendered line.
    // Invariant: every claimed row of this section's kinds exits as exactly one
    // of skipped (with reason) or resolved (→ livingRows).
    const resolved = commentRows.map((row) => {
      const comment = commentMap.get(row.commentId);
      if (!comment)
        return {
          row,
          result: 'skipped' as const,
          reason: 'comment missing — deleted since enqueue?',
        };
      const user = userMap.get(comment.authorId);
      const commenterName = `${user?.firstName ?? ''} ${user?.lastName ?? ''}`.trim();
      return {
        row,
        result: 'resolved' as const,
        recipientId: row.recipientId,
        mediaItemId: row.mediaItemId,
        line: { snippet: truncate(comment.body), commenterName, kind: row.kind },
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

    const commentSection = new Map<string, CommentSection>();
    for (const [recipientId, rs] of byRecipient) {
      const byItem = groupByMapping(rs, (r) => r.mediaItemId);
      const items = [...byItem].map(([mediaItemId, itemRs]) => ({
        mediaItemId,
        comments: itemRs.map((r) => r.line),
      }));
      commentSection.set(recipientId, items);
    }

    return {
      kind: BatchedPayloadKind.comment,
      activity: commentSection,
      deadRows,
      livingRows: survivors.map((r) => r.row),
    };
  },
});
