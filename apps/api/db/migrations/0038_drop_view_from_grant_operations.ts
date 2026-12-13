import type { Knex } from 'knex';

/**
 * Drop `VIEW` from the allowed values of `access_grant.operations` and `grant.operations`.
 *
 * 0004 allowed `VIEW`, `COMMENT`, `DOWNLOAD`. `VIEW` is not an `Operation` member any more
 * (viewing is implied by having a grant at all), so a row carrying it would fail smart-enum
 * revival on read. This tightens both check constraints to the operations a grant can
 * actually hold.
 *
 * Constraint-only: the data must already be free of `VIEW` (stripped by hand in prod before
 * deploying). If any row still has it, ADD CONSTRAINT fails and the migration rolls back,
 * which is the intended signal.
 */

const ALLOWED = `ARRAY['COMMENT', 'DOWNLOAD']::text[]`;
const PREVIOUS = `ARRAY['VIEW', 'COMMENT', 'DOWNLOAD']::text[]`;

const replaceChecks = async (knex: Knex, allowed: string): Promise<void> => {
  await knex.raw(
    `ALTER TABLE "access_grant" DROP CONSTRAINT IF EXISTS access_grant_operations_check`,
  );
  await knex.raw(`
    ALTER TABLE "access_grant"
    ADD CONSTRAINT access_grant_operations_check
    CHECK (
      cardinality(operations) > 0
      AND operations <@ ${allowed}
    )
  `);

  await knex.raw(`ALTER TABLE "grant" DROP CONSTRAINT IF EXISTS grant_operations_check`);
  await knex.raw(`
    ALTER TABLE "grant"
    ADD CONSTRAINT grant_operations_check
    CHECK (
      operations IS NULL
      OR (
        cardinality(operations) > 0
        AND operations <@ ${allowed}
      )
    )
  `);
};

export async function up(knex: Knex): Promise<void> {
  await replaceChecks(knex, ALLOWED);
}

export async function down(knex: Knex): Promise<void> {
  await replaceChecks(knex, PREVIOUS);
}
