import { notEmpty } from '@packages/contracts';
import { groupByMapping, indexBy, Logger } from '@packages/infrastructure';
import {
  AsyncNotification,
  SystemAsyncNotificationRepository,
  SystemUserRepository,
  UnitOfWork,
} from '@packages/worker-core';
import { Config } from '../../../config';
import { FastSweepNotificationStrategies } from '../../../generated/ioc-registry.types';
import { RowOutcome } from '../outcomeCleanup';
import { ConcretePayloadResult } from './fastSweepNotificationStrategies/types';

export type FastSweepBuild = {
  results: ConcretePayloadResult[];
  // Rows whose build threw. The caller feeds these to handleNotificationOutcomes with the
  // send outcomes, so they bump/retry/delete exactly like a failed send.
  failedOutcomes: RowOutcome[];
};
export type BuildFastSweepPayloads = () => Promise<FastSweepBuild>;

type BuildFastSweepPayloadsDeps = {
  logger: Logger;
  uow: UnitOfWork;
  systemAsyncNotificationRepository: SystemAsyncNotificationRepository;
  systemUserRepository: SystemUserRepository;
  config: Config;
  fastSweepNotificationStrategies: FastSweepNotificationStrategies;
};

export const build__BuildFastSweepPayloads = ({
  logger,
  uow,
  systemAsyncNotificationRepository,
  systemUserRepository,
  fastSweepNotificationStrategies,
}: BuildFastSweepPayloadsDeps): BuildFastSweepPayloads => {
  const hydrateUsers = async (rows: AsyncNotification[]) => {
    const ids = rows.flatMap((x) => [x.actorId, x.recipientId]).filter(notEmpty);
    const uniqueIds = new Set(ids);
    const users = await systemUserRepository.getUserContacts([...uniqueIds]);
    return indexBy(users);
  };

  const claimRows = async () => {
    // NOT a claim despite the name: plain SELECT, no lock, no status flip. Safe
    // only while exactly one worker process runs. A second worker would select
    // the same rows and double-send. Add SKIP LOCKED + a claim flip before
    // scaling out.
    const rows = await systemAsyncNotificationRepository.claimIndividualNotifications();
    return { rows, userMap: await hydrateUsers(rows) };
  };

  return async (): Promise<FastSweepBuild> => {
    const { rows, userMap } = await uow.inTransaction(claimRows);
    const results: ConcretePayloadResult[] = [];
    const failedOutcomes: RowOutcome[] = [];
    if (!rows.length) {
      return { results, failedOutcomes };
    }
    logger.info(`[notification-send] claimed ${rows.length} row(s)`);

    const byKind = groupByMapping(rows, (x) => x.kind.value);
    for (const [kind, kindRows] of byKind) {
      const strategy = fastSweepNotificationStrategies.find((s) => s.kind.value === kind);
      if (!strategy) {
        logger.warn(
          '[notification-send] no send strategy for kind — rows left in queue unprocessed',
          {
            kind,
            rowIds: kindRows.map((x) => x.id),
          },
        );
        continue;
      }
      // One row per execute() so a throw costs that row only, and one transaction per row
      // because a failed query aborts its whole transaction: in a shared one, every row
      // after the bad one would fail too.
      for (const row of kindRows) {
        try {
          results.push(...(await uow.inTransaction(() => strategy.execute([row], userMap))));
        } catch (e) {
          logger.error('[notification-send] payload build threw, treating as a failed send', e, {
            rowId: row.id,
            eventId: row.eventId,
            correlationId: row.correlationId,
            kind,
            recipientId: row.recipientId,
            attempts: row.attempts,
          });
          failedOutcomes.push({ row, result: 'failed' });
        }
      }
    }
    return { results, failedOutcomes };
  };
};
