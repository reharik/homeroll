# Tripwire

We make decisions of the form "fine for now, we're small". The tripwire tells us
when one of them stops being true. Every night it runs a short list of SQL checks
against the prod database. If a check reaches its threshold, Healthchecks.io
alerts with the decision behind it and the Linear ticket that holds the deferred
work:

```
The album lists fetch 50 and never page, so album 51 disappears. Most albums any one person belongs to, hidden single-photo albums included: 41, alert at 40. See HR-134.
```

It runs on the EC2 box as its own systemd timer at 09:15 UTC, after the
database backup (08:30 plus up to 5 minutes of random delay). It reports to
Healthchecks the same way the backup does. It does not run in the media worker,
because worker sweeps only run when the queue is idle and would go quiet during
a backlog.

| File                        | On the box                                         |
| --------------------------- | -------------------------------------------------- |
| `tripwire.sh`               | `/usr/local/bin/homeroll-tripwire.sh`              |
| `checks.sql`                | `/usr/local/share/homeroll-tripwire/checks.sql`    |
| `tripwire.conf.example`     | `/etc/homeroll-tripwire.conf` (root, 0600, filled) |
| `homeroll-tripwire.service` | `/etc/systemd/system/`                             |
| `homeroll-tripwire.timer`   | `/etc/systemd/system/`                             |
| `test.sh`, `fixtures/`      | not installed; local test only                     |

## What a run does

- Runs every check in `checks.sql`. Each query runs on its own as the
  `tripwire_ro` role, inside `begin transaction read only` with a 60-second
  statement timeout.
- A check **trips** when its value is greater than or equal to `alert_at`.
- A check that errors, returns no row or NULL, returns more than one value or
  returns a non-number counts as a failure and is named in the alert. So is a
  malformed entry in `checks.sql`. The other checks still run.
- It sends **one ping per run**, after a `/start` ping:
  - **All clear:** the success ping.
  - **Anything tripped or failed:** the `/fail` ping. Its body has one line per
    tripped check and one per failure.
- If the run dies before reporting, it sends `/fail` from its exit trap. If it
  can't ping at all, Healthchecks notices the missing ping.

### Why it can't write

There are three layers. The role is the one that guarantees it:

1. **`tripwire_ro` has only `pg_read_all_data`.** It can't write to any table,
   and on Postgres 15+ it can't create anything in `public`.
2. The role defaults to `default_transaction_read_only = on`.
3. Every query runs inside `begin transaction read only`.

A query could still escape layers 2 and 3, for example by issuing
`commit; set default_transaction_read_only = off`. Layer 1 still holds.
`test.sh` checks each layer separately.

## Add a check

Append one entry to `checks.sql`. Nothing else changes.

```sql
-- name: albums_per_person
-- decision: The album lists fetch 50 and never page, so album 51 disappears.
-- counts: Most albums any one person belongs to, hidden single-photo albums included
-- alert_at: 40
-- ticket: HR-134
select coalesce(max(c), 0)
from (select user_id, count(*) c from album_member group by 1) x;
```

- **`name`**: lowercase letters, digits and underscores; unique.
- **`decision`**: one sentence: what we chose not to build or fix.
- **`counts`**: what the number measures, in a few words, such as "Photos in
  the largest album". The alert line is "`<decision> <counts>: <value>, alert
  at <alert_at>. See <ticket>.`"
- **`alert_at`**: a number. The check trips at `>=`.
- **`ticket`**: the Linear id.
- **The query** starts on the next line and runs until the next `-- name:`. It
  may span lines and contain `--` comments. It must return exactly one number,
  so wrap aggregates that can be NULL in `coalesce(..., 0)`.

Before shipping it:

1. Run the query against the local db (`make db/psql`).
2. Run `bash ops/tripwire/test.sh`. Its first step dry-runs the real
   `checks.sql` and fails if any check errors.
3. Copy the new `checks.sql` to the box. Nothing needs restarting; the next run
   reads it.

## Test locally

```bash
bash ops/tripwire/test.sh
# or, if more than one homeroll db container is running:
DB_CONTAINER=homeroll-dev-db-1 bash ops/tripwire/test.sh
```

The test runs against the dev Postgres container:

- It creates a throwaway role, `tripwire_ro_test`, with the same grants as
  prod's `tripwire_ro`, and drops it on exit.
- A stub `curl` goes first on `PATH`, so nothing reaches Healthchecks.
- It covers: all clear, a tripped check, every failure kind, a malformed entry,
  write and escape attempts, an unreachable database, and missing files.

It exits 0 only if everything passes.

## Install on the box

1. **Create a Healthchecks check** for the tripwire, separate from the backup's.
   Set its schedule to cron `15 9 * * *`, time zone UTC, with a 1-hour grace
   period. Copy its ping URL.

2. **Create the read-only role.** Run this once, as `postgres`:

   ```bash
   docker exec -i betaname-prod-db-1 psql -U postgres -d photo-app -v ON_ERROR_STOP=1 <<'SQL'
   create role tripwire_ro login;
   grant pg_read_all_data to tripwire_ro;
   alter role tripwire_ro set default_transaction_read_only = on;
   SQL
   ```

   The role has no password. It logs in through the container's local socket,
   which `pg_hba.conf` trusts. Any TCP login outside 127.0.0.1 needs a password,
   so it can't get in that way.

   Check that it can read and can't write. The second and third commands
   **must** fail with `permission denied`:

   ```bash
   docker exec betaname-prod-db-1 psql -U tripwire_ro -d photo-app -c 'select count(*) from album'
   docker exec betaname-prod-db-1 psql -U tripwire_ro -d photo-app \
     -c 'set default_transaction_read_only = off' -c 'delete from album where false'
   docker exec betaname-prod-db-1 psql -U tripwire_ro -d photo-app \
     -c 'set default_transaction_read_only = off' -c 'create table tripwire_escape (a int)'
   ```

   If the `create table` succeeds, the database still grants `CREATE` on
   `public` to everyone, which is the pre-Postgres-15 default. Drop the table
   and close that hole before continuing:

   ```bash
   docker exec betaname-prod-db-1 psql -U postgres -d photo-app \
     -c 'drop table tripwire_escape' -c 'revoke create on schema public from public'
   ```

3. **Copy the files to the box** from `ops/tripwire/`, then install them:

   ```bash
   sudo install -m 0755 -o root -g root tripwire.sh /usr/local/bin/homeroll-tripwire.sh
   sudo install -d -m 0755 /usr/local/share/homeroll-tripwire
   sudo install -m 0644 -o root -g root checks.sql /usr/local/share/homeroll-tripwire/checks.sql
   sudo install -m 0600 -o root -g root tripwire.conf.example /etc/homeroll-tripwire.conf
   sudo install -m 0644 -o root -g root homeroll-tripwire.service homeroll-tripwire.timer /etc/systemd/system/
   ```

4. **Fill in the settings.** Edit `/etc/homeroll-tripwire.conf` with
   `sudo -e /etc/homeroll-tripwire.conf` and set `HEALTHCHECK_URL` to the ping
   URL from step 1. The other values are already right for prod.

5. **Dry-run** to see which checks would fire today. This pings nothing:

   ```bash
   sudo /usr/local/bin/homeroll-tripwire.sh --dry-run
   ```

   It prints every check with its value and threshold, then either "All clear"
   or the exact body the fail ping would carry. It exits 1 if anything would
   alert. If a check fires today for a known reason, raise its `alert_at` or
   accept the alert before going on.

6. **Run it once for real**, then confirm the ping shows up in Healthchecks:

   ```bash
   sudo systemctl daemon-reload
   sudo systemctl start homeroll-tripwire.service
   journalctl -u homeroll-tripwire -n 30
   ```

7. **Enable the timer:**

   ```bash
   sudo systemctl enable --now homeroll-tripwire.timer
   systemctl list-timers | grep -E 'tripwire|backup'
   ```

## Exit status

- **Live run**: 0 when the ping was delivered, whatever the checks found.
  Non-zero when the run couldn't report: 2 for missing or invalid settings,
  otherwise curl's or the shell's exit code.
- **`--dry-run`**: 0 when nothing would alert, 1 when something would, 2 for
  missing or invalid settings.

A tripped check doesn't fail the systemd unit. The alert goes through
Healthchecks. A failed unit means the run couldn't report.
