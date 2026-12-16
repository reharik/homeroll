-- Tripwire checks. Read by tripwire.sh; see README.md.
--
-- Each check is a header block followed by its query:
--
--   -- name:     short id (lowercase, digits, underscores)
--   -- decision: one sentence: what we chose not to build or fix
--   -- counts:   what the number measures, e.g. "Photos in the largest album"
--   -- alert_at: the threshold; the check trips when the value is >= this
--   -- ticket:   the Linear id that holds the deferred work
--   <SQL returning exactly one number, on as many lines as you like>
--
-- A check ends where the next "-- name:" begins. Queries run as tripwire_ro,
-- inside a read-only transaction. Plain "--" comments inside a query are fine.

-- name: full_accounts
-- decision: Storage is free for everyone and nobody is paying.
-- counts: Accounts over half their storage cap
-- alert_at: 10
-- ticket: HR-134
select count(*)
from "user" u
join (select owner_id, sum(size_bytes) used from media_item group by 1) m on m.owner_id = u.id
where m.used > u.storage_cap_bytes * 0.5;

-- name: albums_per_person
-- decision: The album lists fetch 50 and never page, so album 51 disappears.
-- counts: Most albums any one person belongs to, hidden single-photo albums included
-- alert_at: 40
-- ticket: HR-134
select coalesce(max(c), 0)
from (select user_id, count(*) c from album_member group by 1) x;

-- name: shared_albums_per_person
-- decision: The shared-albums list fetches 50 and never pages.
-- counts: Most albums shared with any one person
-- alert_at: 40
-- ticket: HR-134
select coalesce(max(c), 0)
from (
  select granted_to_user, count(distinct album_id) c
  from access_grant
  where kind = 'USER' and revoked_at is null and album_id is not null
  group by 1
) x;

-- name: grant_rebuild_size
-- decision: Each album change rebuilds all grant rows in one INSERT, which fails near 13,100 (live grants x photos) and is only logged.
-- counts: Largest album, live grants times photos
-- alert_at: 6000
-- ticket: HR-134
-- Upper bound: also counts expired grants and the grantee's own photos, which
-- the rebuild skips.
select coalesce(max(g * i), 0)
from (
  select
    a.id,
    (select count(*) from access_grant ag where ag.album_id = a.id and ag.revoked_at is null) g,
    (select count(*) from album_item ai where ai.album_id = a.id) i
  from album a
) x;

-- name: comments_per_target
-- decision: Comments fetch 50 with no paging, and replies past that are dropped.
-- counts: Most comments on any one photo or album
-- alert_at: 40
-- ticket: HR-139
select coalesce(max(c), 0)
from (
  select target_type, target_id, count(*) c
  from comment
  where deleted_at is null
  group by 1, 2
) x;

-- name: library_size
-- decision: The viewer's id list stops at 10,000 photos.
-- counts: Photos in the largest library
-- alert_at: 5000
-- ticket: HR-134
select coalesce(max(c), 0)
from (select owner_id, count(*) c from media_item where upper(status) = 'READY' group by 1) x;

-- name: album_size
-- decision: An album's id list stops at 10,000 photos.
-- counts: Photos in the largest album
-- alert_at: 5000
-- ticket: HR-134
select coalesce(max(c), 0)
from (select album_id, count(*) c from album_item group by 1) x;

-- name: missing_grants
-- decision: There is no outbox, so a failed event handler can leave shared users unable to see photos, with no repair.
-- counts: Photo-and-share pairs with no grant row
-- alert_at: 1
-- ticket: HR-134
-- Two cases are not missing. A USER grantee gets no grant row for photos they
-- own themselves (resolveAuthorizations.ts, granteeIsOwner). A grantee who has
-- not signed up yet (PENDING) has no grant rows until they do; seen on prod
-- 2026-12-16.
select count(*)
from access_grant ag
join album_item ai on ai.album_id = ag.album_id
join media_item mi on mi.id = ai.media_item_id
where ag.revoked_at is null
  and (ag.expires_at is null or ag.expires_at > now())
  and not (ag.kind = 'USER' and ag.granted_to_user = mi.owner_id)
  and not exists (
    select 1 from "user" gu
    where gu.id = ag.granted_to_user and upper(gu.user_status) = 'PENDING'
  )
  and not exists (
    select 1 from "grant" g
    where g.access_grant_id = ag.id and g.media_item_id = ai.media_item_id
  );

-- name: stale_pending_uploads
-- decision: Abandoned uploads are never swept and stay PENDING.
-- counts: Uploads still PENDING after a day
-- alert_at: 1
-- ticket: HR-106
-- media_item.created_at is timestamp WITHOUT time zone, hence the UTC
-- conversion. upper(): the column default is still lowercase 'pending'.
select count(*)
from media_item
where upper(status) = 'PENDING'
  and created_at < (now() at time zone 'UTC') - interval '1 day';
