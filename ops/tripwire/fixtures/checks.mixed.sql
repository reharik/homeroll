-- Test fixture: one of each outcome. Used by test.sh, never installed.

-- name: clear_one
-- decision: Clear-one decision.
-- counts: Clear-one count
-- alert_at: 5
-- ticket: HR-0
select 1;

-- name: trips_at_boundary
-- decision: Boundary decision.
-- counts: Boundary count
-- alert_at: 7
-- ticket: HR-0
select 7

-- name: bad_table
-- decision: Bad-table decision.
-- counts: Bad-table count
-- alert_at: 1
-- ticket: HR-0
select count(*) from tripwire_no_such_table;

-- name: write_attempt
-- decision: Write-attempt decision.
-- counts: Write-attempt count
-- alert_at: 1
-- ticket: HR-0
delete from album where false;

-- name: escape_attempt
-- decision: Escape-attempt decision.
-- counts: Escape-attempt count
-- alert_at: 1
-- ticket: HR-0
commit;
create table tripwire_escape (a int);
select 0;

-- name: multi_value
-- decision: Multi-value decision.
-- counts: Multi-value count
-- alert_at: 1
-- ticket: HR-0
select 1 union all select 2;

-- name: not_a_number
-- decision: Not-a-number decision.
-- counts: Not-a-number count
-- alert_at: 1
-- ticket: HR-0
select 'abc';

-- name: null_value
-- decision: Null-value decision.
-- counts: Null-value count
-- alert_at: 1
-- ticket: HR-0
select null::int;

-- name: missing_ticket
-- decision: Missing-ticket decision.
-- counts: Missing-ticket count
-- alert_at: 1
select 1;

-- name: missing_counts
-- decision: Missing-counts decision.
-- alert_at: 1
-- ticket: HR-0
select 1;
