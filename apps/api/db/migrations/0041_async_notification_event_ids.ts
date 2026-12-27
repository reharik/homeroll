import type { Knex } from 'knex';

/**
 * HR-149: event identity and direct entity links on async_notification, replacing the
 * polymorphic container/subject pair and the dirty_since debounce. Counterpart of 0040.
 *
 * up:
 * - Truncates. No backfill: queue rows live an hour or two, and a one-time loss at deploy
 *   is accepted. The table being empty is what lets the NOT NULL columns go in directly.
 * - event_id / correlation_id (NOT NULL); media_item_id (FK, cascade) / album_id (FK, set
 *   null) / comment_id (FK, cascade), as on in_app_notification.
 * - Dedup key (channel, kind, recipient_id, container_*) replaced by
 *   (channel, recipient_id, event_id): one row per event, no more collapsing.
 * - container_* / subject_* / dirty_since / data dropped. The dirty_since index goes with
 *   its column.
 * - Indexes on (recipient_id, created_at), correlation_id, media_item_id, comment_id.
 *
 * down:
 * - Truncates too. Rows written since up() have no container/subject/dirty_since for the
 *   old NOT NULL columns, and may repeat the old dedup key. Queued emails are lost.
 * - Restores the old columns, unique key and dirty_since index under their original names.
 *
 * No import from @packages/contracts — see 0031's closing note.
 */

const OLD_UNIQUE = 'async_notification_unique'; // from 0022
const EVENT_KEY = 'async_notification_channel_recipient_id_event_id_unique';
const DIRTY_SINCE_INDEX = 'pending_notification_dirty_since_index'; // stale prefix, from 0011

export async function up(knex: Knex): Promise<void> {
  await knex.raw('TRUNCATE TABLE async_notification');

  await knex.schema.alterTable('async_notification', (table) => {
    table.uuid('event_id').notNullable();
    table.uuid('correlation_id').notNullable();
    table
      .uuid('media_item_id')
      .nullable()
      .references('id')
      .inTable('media_item')
      .onDelete('CASCADE');
    table.uuid('album_id').nullable().references('id').inTable('album').onDelete('SET NULL');
    table.uuid('comment_id').nullable().references('id').inTable('comment').onDelete('CASCADE');
  });

  await knex.raw(`ALTER TABLE async_notification DROP CONSTRAINT ${OLD_UNIQUE}`);

  await knex.schema.alterTable('async_notification', (table) => {
    table.dropColumn('container_type');
    table.dropColumn('container_id');
    table.dropColumn('subject_type');
    table.dropColumn('subject_id');
    table.dropColumn('dirty_since'); // drops its index with it
    table.dropColumn('data');
  });

  await knex.schema.alterTable('async_notification', (table) => {
    table.unique(['channel', 'recipient_id', 'event_id'], { indexName: EVENT_KEY });
    table.index(['recipient_id', 'created_at']);
    table.index(['correlation_id']);
    table.index(['media_item_id']);
    table.index(['comment_id']);
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw('TRUNCATE TABLE async_notification');

  await knex.schema.alterTable('async_notification', (table) => {
    table.dropIndex(['recipient_id', 'created_at']);
    // dropping the columns also drops their FKs, indexes and the event key
    table.dropColumn('comment_id');
    table.dropColumn('album_id');
    table.dropColumn('media_item_id');
    table.dropColumn('correlation_id');
    table.dropColumn('event_id');
  });

  await knex.schema.alterTable('async_notification', (table) => {
    table.text('container_type').notNullable();
    table.uuid('container_id').notNullable();
    table.text('subject_type').notNullable();
    table.uuid('subject_id').notNullable();
    table.timestamp('dirty_since', { useTz: true }).notNullable();
    table.jsonb('data').notNullable().defaultTo('{}');
    table.index(['dirty_since'], DIRTY_SINCE_INDEX);
  });

  await knex.raw(`
    ALTER TABLE async_notification
    ADD CONSTRAINT ${OLD_UNIQUE}
    UNIQUE (channel, kind, recipient_id, container_type, container_id)
  `);
}
