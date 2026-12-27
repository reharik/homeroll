import type { Knex } from 'knex';

/**
 * HR-135 (table part): event identity, direct entity links, and the bell's list index on
 * in_app_notification; drop the precomputed `surface`.
 *
 * up:
 * - event_id / correlation_id (NOT NULL): added nullable, backfilled, then tightened.
 *   Existing rows get a fresh event_id and correlation_id = that event_id (two statements:
 *   in a single UPDATE, `correlation_id = event_id` would read the pre-update null).
 * - media_item_id (FK, cascade) / album_id (FK, set null) / comment_id (FK, cascade):
 *   backfilled from container_* / subject_* only where the target row still exists
 *   (joined, not copied), so the new FKs never see an orphan. Everything else stays null.
 *   No rows are deleted.
 * - reaction_kind: text like `kind`, no backfill.
 * - Replay key (viewer_id, container_*, subject_*) replaced by (viewer_id, event_id).
 * - surface and container_type / container_id / subject_type / subject_id dropped (after
 *   the backfill reads them). Indexes on (viewer_id, created_at DESC) (bell list), correlation_id,
 *   media_item_id, comment_id. The plain (viewer_id) index is dropped: the list index leads with
 *   viewer_id and covers it.
 *
 * down:
 * - surface is recomputed with the rule inAppWriter used to write it (kind + whether the
 *   viewer owns the replied-on media item), fallback SHARED_ALBUMS (the writer's else
 *   branch), then set NOT NULL again.
 * - container_* / subject_* are rebuilt per kind from media_item_id / album_id / comment_id,
 *   then set NOT NULL again. ALBUM_SHARED's subject was historically the album or the
 *   authorization; the authorization id is gone, so it comes back as the album. A row whose
 *   link is null (target deleted) can't be rebuilt: NOT NULL fails and the rollback aborts.
 * - The plain (viewer_id) index is recreated.
 * - The old replay key is re-added. If rows written since up() repeat its column tuple,
 *   ADD CONSTRAINT fails and the rollback aborts — intended signal, nothing is deleted.
 *
 * No import from @packages/contracts — see 0031's closing note.
 */

const OLD_REPLAY_KEY = 'unseen_activity_replay_key'; // stale prefix, from 0022
const EVENT_KEY = 'in_app_notification_viewer_id_event_id_unique';
const LIST_INDEX = 'in_app_notification_viewer_id_created_at_index';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('in_app_notification', (table) => {
    table.uuid('event_id').nullable();
    table.uuid('correlation_id').nullable();
    table
      .uuid('media_item_id')
      .nullable()
      .references('id')
      .inTable('media_item')
      .onDelete('CASCADE');
    table.uuid('album_id').nullable().references('id').inTable('album').onDelete('SET NULL');
    table.uuid('comment_id').nullable().references('id').inTable('comment').onDelete('CASCADE');
    table.text('reaction_kind').nullable(); // smart-enum .value, like `kind`
  });

  await knex.raw(
    `UPDATE in_app_notification SET event_id = gen_random_uuid() WHERE event_id IS NULL`,
  );
  await knex.raw(
    `UPDATE in_app_notification SET correlation_id = event_id WHERE correlation_id IS NULL`,
  );

  await knex.raw(`
    UPDATE in_app_notification n
    SET media_item_id = mi.id
    FROM media_item mi
    WHERE mi.id = CASE
      WHEN n.container_type = 'MEDIA_ITEM' THEN n.container_id
      WHEN n.subject_type = 'MEDIA_ITEM' THEN n.subject_id
    END
  `);
  await knex.raw(`
    UPDATE in_app_notification n
    SET album_id = a.id
    FROM album a
    WHERE a.id = CASE
      WHEN n.container_type = 'ALBUM' THEN n.container_id
      WHEN n.subject_type = 'ALBUM' THEN n.subject_id
    END
  `);
  await knex.raw(`
    UPDATE in_app_notification n
    SET comment_id = c.id
    FROM comment c
    WHERE n.subject_type = 'COMMENT' AND c.id = n.subject_id
  `);

  await knex.schema.alterTable('in_app_notification', (table) => {
    table.uuid('event_id').notNullable().alter();
    table.uuid('correlation_id').notNullable().alter();
  });

  await knex.raw(`ALTER TABLE in_app_notification DROP CONSTRAINT ${OLD_REPLAY_KEY}`);

  await knex.schema.alterTable('in_app_notification', (table) => {
    table.dropColumn('surface');
    table.dropColumn('container_type');
    table.dropColumn('container_id');
    table.dropColumn('subject_type');
    table.dropColumn('subject_id');
    table.dropIndex(['viewer_id']); // in_app_notification_viewer_id_index, from 0022
    table.unique(['viewer_id', 'event_id'], { indexName: EVENT_KEY });
    table.index(['correlation_id']);
    table.index(['media_item_id']);
    table.index(['comment_id']);
  });

  await knex.raw(
    `CREATE INDEX ${LIST_INDEX} ON in_app_notification (viewer_id, created_at DESC)`,
  );
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw(`DROP INDEX IF EXISTS ${LIST_INDEX}`);

  await knex.schema.alterTable('in_app_notification', (table) => {
    table.text('surface').nullable();
    table.text('container_type').nullable();
    table.uuid('container_id').nullable();
    table.text('subject_type').nullable();
    table.uuid('subject_id').nullable();
    table.index(['viewer_id']); // in_app_notification_viewer_id_index, as 0022 made it
  });

  // Same rule inAppWriter used; fallback is its else branch. A reply's container was
  // its media item, now media_item_id.
  await knex.raw(`
    UPDATE in_app_notification n
    SET surface = CASE
      WHEN n.kind = 'COMMENT_POSTED' THEN 'RECENT'
      WHEN n.kind = 'REPLY_POSTED' AND EXISTS (
        SELECT 1 FROM media_item mi WHERE mi.id = n.media_item_id AND mi.owner_id = n.viewer_id
      ) THEN 'RECENT'
      ELSE 'SHARED_ALBUMS'
    END
  `);

  // container_* / subject_* rebuilt from the entity links, per kind, as the strategies
  // wrote them. Reactions: container == subject (the comment if there is one, else the
  // media item).
  await knex.raw(`
    UPDATE in_app_notification n
    SET
      container_type = CASE
        WHEN n.kind IN ('COMMENT_POSTED', 'REPLY_POSTED') THEN 'MEDIA_ITEM'
        WHEN n.kind IN ('ITEM_ADDED', 'ALBUM_SHARED') THEN 'ALBUM'
        WHEN n.comment_id IS NOT NULL THEN 'COMMENT'
        ELSE 'MEDIA_ITEM'
      END,
      container_id = CASE
        WHEN n.kind IN ('COMMENT_POSTED', 'REPLY_POSTED') THEN n.media_item_id
        WHEN n.kind IN ('ITEM_ADDED', 'ALBUM_SHARED') THEN n.album_id
        ELSE COALESCE(n.comment_id, n.media_item_id)
      END,
      subject_type = CASE
        WHEN n.kind IN ('COMMENT_POSTED', 'REPLY_POSTED') THEN 'COMMENT'
        WHEN n.kind = 'ITEM_ADDED' THEN 'MEDIA_ITEM'
        WHEN n.kind = 'ALBUM_SHARED' THEN 'ALBUM'
        WHEN n.comment_id IS NOT NULL THEN 'COMMENT'
        ELSE 'MEDIA_ITEM'
      END,
      subject_id = CASE
        WHEN n.kind IN ('COMMENT_POSTED', 'REPLY_POSTED') THEN n.comment_id
        WHEN n.kind = 'ITEM_ADDED' THEN n.media_item_id
        WHEN n.kind = 'ALBUM_SHARED' THEN n.album_id
        ELSE COALESCE(n.comment_id, n.media_item_id)
      END
  `);

  await knex.schema.alterTable('in_app_notification', (table) => {
    table.text('surface').notNullable().alter();
    // Fails (and aborts the rollback) if a row's entity link is null — e.g. its album
    // was deleted (SET NULL) — so its container/subject can't be rebuilt. Intended
    // signal, as with the replay key below; nothing is deleted.
    table.text('container_type').notNullable().alter();
    table.uuid('container_id').notNullable().alter();
    table.text('subject_type').notNullable().alter();
    table.uuid('subject_id').notNullable().alter();
    // dropping the columns also drops their FKs, indexes and the (viewer_id, event_id) key
    table.dropColumn('reaction_kind');
    table.dropColumn('comment_id');
    table.dropColumn('album_id');
    table.dropColumn('media_item_id');
    table.dropColumn('correlation_id');
    table.dropColumn('event_id');
  });

  await knex.raw(`
    ALTER TABLE in_app_notification
    ADD CONSTRAINT ${OLD_REPLAY_KEY}
    UNIQUE (viewer_id, container_type, container_id, subject_type, subject_id)
  `);
}
