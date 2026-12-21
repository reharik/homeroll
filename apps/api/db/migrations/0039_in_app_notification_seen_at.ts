import type { Knex } from 'knex';

/**
 * Add `in_app_notification.seen_at`: when the viewer saw the notification (e.g. opened
 * the bell). Nullable with no default — null means unseen, and existing rows start
 * unseen.
 *
 * Also adds a partial index on `viewer_id` covering only unseen rows, for the
 * per-viewer unseen lookup/count.
 */

const UNSEEN_INDEX = 'in_app_notification_viewer_id_unseen_idx';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('in_app_notification', (table) => {
    table.timestamp('seen_at', { useTz: true }).nullable();
  });

  await knex.raw(
    `CREATE INDEX ${UNSEEN_INDEX} ON in_app_notification (viewer_id) WHERE seen_at IS NULL`,
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`DROP INDEX IF EXISTS ${UNSEEN_INDEX}`);

  await knex.schema.alterTable('in_app_notification', (table) => {
    table.dropColumn('seen_at');
  });
}
