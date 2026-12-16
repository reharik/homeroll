#!/usr/bin/env bash
# Local test for tripwire.sh, against the dev Postgres container.
#
#   bash ops/tripwire/test.sh                 # finds the dev db container
#   DB_CONTAINER=homeroll-dev-db-1 bash ops/tripwire/test.sh
#
# Creates a throwaway role (tripwire_ro_test) with the same grants as prod's
# tripwire_ro and drops it on exit. A stub `curl` goes first on PATH and records
# every ping, so nothing reaches Healthchecks. Exits 0 only if every assertion
# passes.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCRIPT="${HERE}/tripwire.sh"
ROLE="tripwire_ro_test"

if [[ -z "${DB_CONTAINER:-}" ]]; then
  mapfile -t found < <(docker ps --filter label=com.docker.compose.service=db \
    --format '{{.Names}}' | grep '^homeroll-' || true)
  if [[ ${#found[@]} -ne 1 ]]; then
    echo "Found ${#found[@]} homeroll db containers (${found[*]:-none}); set DB_CONTAINER." >&2
    exit 2
  fi
  DB_CONTAINER="${found[0]}"
fi
DB_NAME="$(docker exec "$DB_CONTAINER" sh -c 'echo "$POSTGRES_DB"')"
echo "Using container ${DB_CONTAINER}, database ${DB_NAME}"

WORK="$(mktemp -d)"
admin_psql() {
  docker exec -i "$DB_CONTAINER" sh -c 'psql -X -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
}
cleanup() {
  admin_psql <<< "drop table if exists tripwire_escape; drop role if exists ${ROLE};" || true
  rm -rf "$WORK"
}
trap cleanup EXIT

# Same statements as the README's role setup, under a test name.
admin_psql <<SQL
drop role if exists ${ROLE};
create role ${ROLE} login;
grant pg_read_all_data to ${ROLE};
alter role ${ROLE} set default_transaction_read_only = on;
SQL

# Stub curl: log "<url>\t<body>" per call, body newlines escaped.
mkdir -p "${WORK}/bin"
cat > "${WORK}/bin/curl" <<'STUB'
#!/usr/bin/env bash
body="" url=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --data-raw) body="$2"; shift 2 ;;
    -m|--retry) shift 2 ;;
    -*) shift ;;
    *) url="$1"; shift ;;
  esac
done
printf '%s\t%s\n' "$url" "${body//$'\n'/\\n}" >> "$CURL_LOG"
STUB
chmod +x "${WORK}/bin/curl"
export PATH="${WORK}/bin:${PATH}" CURL_LOG="${WORK}/curl.log"
HC="https://hc.example.test/abc"

write_config() { # write_config <file> <container> [hc-url]
  cat > "$1" <<CONF
PG_CONTAINER="$2"
PG_USER="${ROLE}"
PG_DB="${DB_NAME}"
HEALTHCHECK_URL="${3:-}"
CONF
}
write_config "${WORK}/live.conf" "$DB_CONTAINER" "$HC"
write_config "${WORK}/dry.conf" "$DB_CONTAINER"
write_config "${WORK}/nodb.conf" "tripwire-no-such-container" "$HC"

FAILS=0
pass() { echo "  PASS  $1"; }
fail() { echo "  FAIL  $1"; FAILS=$((FAILS + 1)); }
check() { local desc="$1"; shift; if "$@"; then pass "$desc"; else fail "$desc"; fi; }
run() { # run <name> <args...>  -> sets RC, output in $WORK/<name>.out
  : > "$CURL_LOG"
  set +e; bash "$SCRIPT" "${@:2}" > "${WORK}/$1.out" 2>&1; RC=$?; set -e
}
log_has() { grep -qF -- "$1" "$CURL_LOG"; }
out_has() { grep -qF -- "$2" "${WORK}/$1.out"; }
calls() { [[ "$(wc -l < "$CURL_LOG")" -eq "$1" ]]; }

echo "1. dry run of the real checks.sql"
run real --dry-run --config "${WORK}/dry.conf" --checks "${HERE}/checks.sql"
cat "${WORK}/real.out"
check "every real check runs without error" bash -c "! grep -q '^ERROR' '${WORK}/real.out' && ! grep -q 'did not run\|malformed' '${WORK}/real.out'"
check "all 9 real checks listed" test "$(grep -cE '^(ok|TRIPPED) ' "${WORK}/real.out")" -eq 9
check "dry run pings nothing" calls 0

echo "2. live run, all clear"
run ok --config "${WORK}/live.conf" --checks "${HERE}/fixtures/checks.ok.sql"
check "exit 0" test "$RC" -eq 0
check "start ping" log_has "${HC}/start"$'\t'
check "success ping with body" log_has "${HC}"$'\t'"All 2 checks clear."
check "no fail ping" bash -c "! grep -qF '${HC}/fail' '$CURL_LOG'"
check "exactly two pings" calls 2

echo "3. live run, mixed results"
run mixed --config "${WORK}/live.conf" --checks "${HERE}/fixtures/checks.mixed.sql"
check "exit 0 (alert delivered)" test "$RC" -eq 0
check "one fail ping, no success ping" bash -c "[[ \$(grep -cF '${HC}/fail' '$CURL_LOG') -eq 1 ]] && ! grep -qF '${HC}'$'\t' '$CURL_LOG'"
check "tripped line is exact" log_has "Boundary decision. Boundary count: 7, alert at 7. See HR-0."
for n in bad_table write_attempt escape_attempt multi_value not_a_number null_value; do
  check "error named: $n" log_has "Check ${n} did not run:"
done
check "malformed entry named" log_has "Check missing_ticket is malformed: no ticket."
check "missing counts named" log_has "Check missing_counts is malformed: no counts."
check "clear check not in body" bash -c "! grep -qF 'Clear-one decision' '$CURL_LOG'"
check "write blocked by the read-only transaction" log_has "cannot execute DELETE in a read-only transaction"
check "escape table was not created" bash -c "[[ -z \$(docker exec '$DB_CONTAINER' sh -c 'psql -X -At -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" -c \"select to_regclass('\''tripwire_escape'\'')\"') ]]"

echo "4. dry run, mixed results"
run mixed_dry --dry-run --config "${WORK}/dry.conf" --checks "${HERE}/fixtures/checks.mixed.sql"
check "exit 1 (would alert)" test "$RC" -eq 1
check "pings nothing" calls 0
check "shows the tripped row" out_has mixed_dry "TRIPPED  trips_at_boundary"
check "shows the would-be body" out_has mixed_dry "Boundary decision. Boundary count: 7, alert at 7. See HR-0."

echo "5. database unreachable"
run nodb --config "${WORK}/nodb.conf" --checks "${HERE}/fixtures/checks.ok.sql"
check "exit 0 (alert delivered)" test "$RC" -eq 0
check "fail ping names both checks" bash -c "grep -F '${HC}/fail' '$CURL_LOG' | grep -qF 'Check first did not run' && grep -F '${HC}/fail' '$CURL_LOG' | grep -qF 'Check second did not run'"

echo "6. missing settings file"
run noconf --config "${WORK}/does-not-exist.conf"
check "exit 2" test "$RC" -eq 2
check "pings nothing" calls 0

echo "7. missing checks file"
run nochecks --config "${WORK}/live.conf" --checks "${WORK}/does-not-exist.sql"
check "fail ping names the file" log_has "Cannot read checks file ${WORK}/does-not-exist.sql."

echo "8. the role cannot write even with read-only switched off"
role_try() { # role_try <sql>  -> psql stderr
  docker exec -i "$DB_CONTAINER" psql -X -q -v ON_ERROR_STOP=1 -U "$ROLE" -d "$DB_NAME" \
    -c 'set default_transaction_read_only = off' -c "$1" 2>&1 || true
}
check "DELETE: permission denied" bash -c "grep -qF 'permission denied for table album' <<< \"\$1\"" _ "$(role_try 'delete from album where false')"
check "CREATE TABLE: permission denied" bash -c "grep -qF 'permission denied for schema public' <<< \"\$1\"" _ "$(role_try 'create table tripwire_escape (a int)')"

echo
if [[ "$FAILS" -eq 0 ]]; then echo "ALL PASS"; else echo "${FAILS} FAILED"; exit 1; fi
