#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
umask 077
state=".local"
mkdir -p "$state"
if [[ ! -f "$state/credentials" ]]; then
  (
    set -C
    for key in LOCAL_DB_ADMIN LOCAL_PROBE_PASSWORD LOCAL_STORAGE_ID LOCAL_STORAGE_SECRET; do
      echo "$key=$(openssl rand -hex 16)"
    done > "$state/credentials"
  )
fi
# Use only this stack's private credentials, even when the shell has other projects loaded.
unset LOCAL_DB_ADMIN LOCAL_PROBE_PASSWORD LOCAL_STORAGE_ID LOCAL_STORAGE_SECRET
export MINGLE_LOCAL_RELEASE=local
dc() { docker compose --project-name mingle-infra --env-file "$state/credentials" -f compose.yaml "$@"; }
sql() { dc exec -T postgres psql -X -U postgres -v ON_ERROR_STOP=1 -At "$@"; }
probe() { dc exec -T probe node local-tools.mjs "$@"; }
smoke() {
  NODE_EXTRA_CA_CERTS="$PWD/$state/ca.crt" node smoke.mjs "https://localhost:${HTTPS_PORT:-49825}" "$MINGLE_LOCAL_RELEASE" "${1:-ready}"
}
up() {
  dc build probe
  dc up -d --wait --wait-timeout 90 postgres storage mail
  sql -d mingle < local.sql
  dc run -T --rm --no-deps probe node local-tools.mjs init
  dc up -d --no-build --wait --wait-timeout 90
  for attempt in {1..12}; do
    if dc exec -T gateway cat /data/caddy/pki/authorities/local/root.crt > "$state/ca.crt"; then break; fi
    sleep 1
  done
  smoke
  probe mail
}
recover() {
  local id restored snapshot
  id=$(openssl rand -hex 12)
  restored="restore_$id"
  snapshot=$(mktemp -d "$state/backup.XXXXXX")
  sql -d mingle -c "CREATE SCHEMA IF NOT EXISTS phase_zero;
    CREATE TABLE IF NOT EXISTS phase_zero.fixture (id text PRIMARY KEY);
    INSERT INTO phase_zero.fixture VALUES ('$id');"
  dc exec -T postgres pg_dump -U postgres -d mingle -Fc -n phase_zero > "$snapshot/db.dump"
  probe backup "$id" > "$snapshot/object"
  (cd "$snapshot" && shasum -a 256 db.dump object > SHA256SUMS && shasum -a 256 -c SHA256SUMS)
  dc exec -T postgres createdb -U postgres "$restored"
  dc exec -T postgres pg_restore --exit-on-error -U postgres -d "$restored" < "$snapshot/db.dump"
  [[ "$(sql -d "$restored" -c "SELECT id FROM phase_zero.fixture WHERE id='$id'")" == "$id" ]]
  probe restore "$id" < "$snapshot/object"
  dc exec -T postgres dropdb -U postgres "$restored"
  sql -d mingle -c "DELETE FROM phase_zero.fixture WHERE id='$id';"
  echo "PASS isolated database restore, object restore, anonymous denial and checksums ($snapshot)"
}
switch_release() {
  export MINGLE_LOCAL_RELEASE="$1"
  dc up -d --no-deps --no-build --wait --wait-timeout 75 probe
  smoke
}
drill() (
  set -e
  smoke
  recover
  trap 'dc start storage >/dev/null; switch_release local' EXIT
  dc stop -t 5 storage
  smoke outage
  dc start storage
  smoke
  MINGLE_LOCAL_RELEASE=candidate dc build probe
  switch_release candidate
  switch_release local
  trap - EXIT
  echo 'PASS dependency outage, recovery, candidate release and rollback'
)
case "${1:-status}" in
  up) up ;;
  check) smoke; probe mail ;;
  drill) drill ;;
  status) dc ps ;;
  down) dc down ;;
  *) echo 'Usage: infra/local.sh up|check|drill|status|down' >&2; exit 2 ;;
esac
