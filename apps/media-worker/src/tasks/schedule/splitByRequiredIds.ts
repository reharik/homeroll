import { notEmpty } from '@packages/contracts';
import { Logger } from '@packages/infrastructure';
import { AsyncNotification } from '@packages/worker-core';

type IdKey = 'albumId' | 'mediaItemId' | 'commentId' | 'accessGrantId';
type WithIds<R extends AsyncNotification, K extends IdKey> = R &
  Required<Pick<AsyncNotification, K>>;

/**
 * The id columns on async_notification are nullable because each kind uses a different
 * subset (and album_id is ON DELETE SET NULL). This splits off the rows that lack an id
 * their kind needs, so the caller can skip them with a reason and work on narrowed rows.
 */
export const splitByRequiredIds = <R extends AsyncNotification, K extends IdKey>(
  rows: R[],
  keys: readonly K[],
  logger: Logger,
): { complete: WithIds<R, K>[]; incomplete: { row: R; reason: string }[] } => {
  const hasIds = (row: R): row is WithIds<R, K> => keys.every((k) => notEmpty(row[k]));

  const complete: WithIds<R, K>[] = [];
  const incomplete: { row: R; reason: string }[] = [];
  for (const row of rows) {
    if (hasIds(row)) {
      complete.push(row);
      continue;
    }
    const missing = keys.filter((k) => !notEmpty(row[k]));
    const reason = `missing required id(s): ${missing.join(', ')}`;
    logger.warn('[async_notification] row is missing an id its kind needs, skipping', {
      rowId: row.id,
      eventId: row.eventId,
      kind: row.kind.value,
      reason,
    });
    incomplete.push({ row, reason });
  }
  return { complete, incomplete };
};
