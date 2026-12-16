-- Test fixture: everything clear. Used by test.sh, never installed.

-- name: first
-- decision: First decision.
-- counts: First count
-- alert_at: 10
-- ticket: HR-0
select count(*) from album where false;

-- name: second
-- decision: Second decision.
-- counts: Second count
-- alert_at: 2.5
-- ticket: HR-0
-- a comment inside the query
select 2.4;
