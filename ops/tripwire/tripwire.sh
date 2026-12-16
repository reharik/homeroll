#!/usr/bin/env bash
# homeroll-tripwire: nightly checks on "fine for now, we're small" decisions.
#
# Runs every check in the checks file against the prod database, read-only,
# and reports through ONE Healthchecks ping per run:
#   all clear                   -> success ping
#   anything tripped or broken  -> /fail ping, body lists each one
#
# A check that errors, returns no rows, several rows or a non-number counts
# as a failure and is named in the body. It never passes silently.
#
# Usage:
#   homeroll-tripwire.sh [--dry-run] [--config FILE] [--checks FILE]
#
#   --dry-run   print every check with its value and threshold; ping nothing.
#               Exit 0 if nothing would alert, 1 if something would.
#   --config    settings file (default /etc/homeroll-tripwire.conf)
#   --checks    checks file (default: CHECKS_FILE from the settings file,
#               else /usr/local/share/homeroll-tripwire/checks.sql)
#
# Settings file (root-owned, 0600), sourced as shell:
#   PG_CONTAINER="..."      db container to docker exec into
#   PG_USER="tripwire_ro"   read-only role (see README.md)
#   PG_DB="..."
#   HEALTHCHECK_URL="https://hc-ping.com/<uuid>"   not needed for --dry-run
#   CHECKS_FILE="..."       optional
#
# Exit status (live run): 0 when the ping was delivered, whatever the checks
# found; non-zero only when the run could not report. Healthchecks raises a
# missed ping in that case.
set -euo pipefail

CONFIG="/etc/homeroll-tripwire.conf"
CHECKS_ARG=""
DRY_RUN=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run) DRY_RUN=1; shift ;;
    --config) CONFIG="${2:?--config needs a file}"; shift 2 ;;
    --checks) CHECKS_ARG="${2:?--checks needs a file}"; shift 2 ;;
    -h|--help) awk 'NR > 1 && /^#/ { sub(/^# ?/, ""); print; next } NR > 1 { exit }' "$0"; exit 0 ;;
    *) echo "unknown argument: $1" >&2; exit 2 ;;
  esac
done

# --- settings ---------------------------------------------------------------
if [[ ! -r "$CONFIG" ]]; then
  echo "tripwire: cannot read settings file $CONFIG" >&2
  exit 2
fi
# shellcheck source=/dev/null
source "$CONFIG"

: "${PG_CONTAINER:?PG_CONTAINER not set in $CONFIG}"
: "${PG_USER:?PG_USER not set in $CONFIG}"
: "${PG_DB:?PG_DB not set in $CONFIG}"
CHECKS_FILE="${CHECKS_ARG:-${CHECKS_FILE:-/usr/local/share/homeroll-tripwire/checks.sql}}"
STATEMENT_TIMEOUT="${STATEMENT_TIMEOUT:-60s}"

if [[ "$DRY_RUN" -eq 0 ]]; then
  : "${HEALTHCHECK_URL:?HEALTHCHECK_URL not set in $CONFIG}"
  if [[ "$HEALTHCHECK_URL" != https://* ]]; then
    echo "tripwire: HEALTHCHECK_URL must start with https://" >&2
    exit 2
  fi
fi

# --- pinging ----------------------------------------------------------------
REPORTED=0
ERRFILE="$(mktemp)"

ping_hc() { # ping_hc <suffix> [body]
  local suffix="$1" body="${2:-}"
  curl -fsS -m 10 --retry 3 --data-raw "$body" "${HEALTHCHECK_URL}${suffix}" > /dev/null
}

# Anything that kills the run before the final ping (a bug, docker gone)
# still reports a failure, as long as we have somewhere to send it.
on_exit() {
  local rc=$?
  rm -f "$ERRFILE"
  if [[ "$DRY_RUN" -eq 0 && "$REPORTED" -eq 0 && -n "${HEALTHCHECK_URL:-}" ]]; then
    ping_hc "/fail" "Tripwire run did not finish (exit ${rc}). See: journalctl -u homeroll-tripwire" || true
  fi
  return "$rc"
}
trap on_exit EXIT

if [[ "$DRY_RUN" -eq 0 ]]; then
  ping_hc "/start" || echo "tripwire: /start ping failed, continuing" >&2
fi

# --- parse the checks file --------------------------------------------------
NAMES=(); DECISIONS=(); COUNTS=(); ALERTS=(); TICKETS=(); QUERIES=()
PROBLEMS=() # one line each, go straight into the alert body

trim() { local s="$1"; s="${s#"${s%%[![:space:]]*}"}"; printf '%s' "${s%"${s##*[![:space:]]}"}"; }

parse_checks() {
  local line lineno=0 cur=-1 key val
  while IFS= read -r line || [[ -n "$line" ]]; do
    lineno=$((lineno + 1))
    if [[ "$line" =~ ^--[[:space:]]*name:(.*)$ ]]; then
      cur=${#NAMES[@]}
      NAMES+=("$(trim "${BASH_REMATCH[1]}")")
      DECISIONS+=(""); COUNTS+=(""); ALERTS+=(""); TICKETS+=(""); QUERIES+=("")
    elif [[ "$line" =~ ^--[[:space:]]*(decision|counts|alert_at|ticket):(.*)$ ]]; then
      key="${BASH_REMATCH[1]}"; val="$(trim "${BASH_REMATCH[2]}")"
      if [[ "$cur" -lt 0 ]]; then
        PROBLEMS+=("Checks file line ${lineno}: '${key}:' before any '-- name:'.")
        continue
      fi
      case "$key" in
        decision) [[ -z "${DECISIONS[cur]}" ]] || PROBLEMS+=("Check ${NAMES[cur]}: decision given twice."); DECISIONS[cur]="$val" ;;
        counts) [[ -z "${COUNTS[cur]}" ]] || PROBLEMS+=("Check ${NAMES[cur]}: counts given twice."); COUNTS[cur]="$val" ;;
        alert_at) [[ -z "${ALERTS[cur]}" ]] || PROBLEMS+=("Check ${NAMES[cur]}: alert_at given twice."); ALERTS[cur]="$val" ;;
        ticket) [[ -z "${TICKETS[cur]}" ]] || PROBLEMS+=("Check ${NAMES[cur]}: ticket given twice."); TICKETS[cur]="$val" ;;
      esac
    elif [[ "$cur" -lt 0 ]]; then
      # Preamble: only comments and blank lines are allowed before the first check.
      [[ "$line" =~ ^[[:space:]]*(--.*)?$ ]] \
        || PROBLEMS+=("Checks file line ${lineno}: SQL before the first '-- name:'.")
    else
      QUERIES[cur]+="${line}"$'\n'
    fi
  done < "$CHECKS_FILE"
}

if [[ ! -r "$CHECKS_FILE" ]]; then
  PROBLEMS+=("Cannot read checks file ${CHECKS_FILE}.")
else
  parse_checks
  [[ ${#NAMES[@]} -gt 0 ]] || PROBLEMS+=("Checks file ${CHECKS_FILE} has no checks.")
fi

# A malformed check is reported and skipped; the well-formed ones still run.
VALID=()
declare -A SEEN=()
for i in "${!NAMES[@]}"; do
  n="${NAMES[i]}"; bad=()
  [[ "$n" =~ ^[a-z0-9_]+$ ]] || bad+=("name must be lowercase letters, digits, underscores")
  # "k:" prefix: bash rejects an empty associative-array key.
  [[ -z "${SEEN["k:$n"]:-}" ]] || bad+=("name used twice")
  SEEN["k:$n"]=1
  [[ -n "${DECISIONS[i]}" ]] || bad+=("no decision")
  [[ -n "${COUNTS[i]}" ]] || bad+=("no counts")
  [[ "${ALERTS[i]}" =~ ^-?[0-9]+(\.[0-9]+)?$ ]] || bad+=("alert_at is not a number")
  [[ -n "${TICKETS[i]}" ]] || bad+=("no ticket")
  # Strip comments and blank lines to see whether any SQL is left.
  grep -qvE '^[[:space:]]*(--.*)?$' <<< "${QUERIES[i]}" || bad+=("no query")
  if [[ ${#bad[@]} -gt 0 ]]; then
    joined="$(printf '%s; ' "${bad[@]}")"
    PROBLEMS+=("Check ${n:-<unnamed>} is malformed: ${joined%; }.")
  else
    VALID+=("$i")
  fi
done

# --- run --------------------------------------------------------------------
run_query() { # run_query <sql>  -> value on stdout, psql error on stderr
  local sql="$1"
  sql="$(trim "$sql")"
  [[ "$sql" == *";" ]] || sql+=";"
  docker exec -i "$PG_CONTAINER" \
    psql -X -q -A -t -v ON_ERROR_STOP=1 -U "$PG_USER" -d "$PG_DB" <<SQL
set statement_timeout = '${STATEMENT_TIMEOUT}';
begin transaction read only;
${sql}
rollback;
SQL
}

TRIPPED=() # alert-body lines
ROWS=()    # dry-run table rows
row() { ROWS+=("$(printf '%-8s %-28s %14s %10s' "$@")"); }

for i in "${VALID[@]}"; do
  n="${NAMES[i]}"; alert="${ALERTS[i]}"; ticket="${TICKETS[i]}"
  set +e
  out="$(run_query "${QUERIES[i]}" 2> "$ERRFILE")"
  rc=$?
  set -e
  # Drop blank lines; a one-number result is exactly one non-blank line.
  out="$(grep -v '^[[:space:]]*$' <<< "$out" || true)"

  err=""
  if [[ "$rc" -ne 0 ]]; then
    err="$(grep -v '^[[:space:]]*$' "$ERRFILE" | head -n 3 | tr '\n' ' ' | cut -c1-300)"
    err="query failed: ${err:-psql exit ${rc}}"
  elif [[ -z "$out" ]]; then
    err="query returned nothing (no row, or NULL)"
  elif [[ "$(wc -l <<< "$out")" -gt 1 ]]; then
    err="query returned more than one value"
  elif [[ ! "$out" =~ ^-?[0-9]+(\.[0-9]+)?$ ]]; then
    err="query returned '$(cut -c1-80 <<< "$out")', not a number"
  fi

  if [[ -n "$err" ]]; then
    PROBLEMS+=("Check ${n} did not run: ${err}. See ${ticket}.")
    row ERROR "$n" "-" "$alert"
  elif awk -v v="$out" -v t="$alert" 'BEGIN { exit !(v + 0 >= t + 0) }'; then
    TRIPPED+=("${DECISIONS[i]} ${COUNTS[i]}: ${out}, alert at ${alert}. See ${ticket}.")
    row TRIPPED "$n" "$out" "$alert"
  else
    row ok "$n" "$out" "$alert"
  fi
done

# --- report -----------------------------------------------------------------
BODY=""
for line in "${TRIPPED[@]}" "${PROBLEMS[@]}"; do
  BODY+="${line}"$'\n'
done

if [[ "$DRY_RUN" -eq 1 ]]; then
  printf '%-8s %-28s %14s %10s\n' STATUS CHECK VALUE ALERT_AT
  for r in "${ROWS[@]}"; do printf '%s\n' "$r"; done
  echo
  if [[ -z "$BODY" ]]; then
    echo "All clear. A live run would send the success ping."
    exit 0
  fi
  echo "A live run would send the FAIL ping with this body:"
  printf '%s' "$BODY" | sed 's/^/  /'
  exit 1
fi

if [[ -z "$BODY" ]]; then
  ping_hc "" "All ${#VALID[@]} checks clear."
  echo "tripwire: all ${#VALID[@]} checks clear"
else
  ping_hc "/fail" "$BODY"
  echo "tripwire: alert sent"
  printf '%s' "$BODY"
fi
REPORTED=1
