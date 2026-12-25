#!/usr/bin/env bash
# Starts a throwaway Postgres, loads the migration, runs the app against it and drives it in Chrome.
set -euo pipefail
cd "$(dirname "$0")/.."
BIN="${PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | tail -1)}"
BIN="${BIN:-$(dirname "$(command -v initdb)")}"
DATA="$(mktemp -d)"; PORT=5544; WEB=8787
as_pg() { if [ "$(id -u)" = 0 ]; then su postgres -c "$1"; else bash -c "$1"; fi; }
[ "$(id -u)" = 0 ] && chown postgres "$DATA"
cleanup() { [ -n "${SERVER:-}" ] && kill "$SERVER" 2>/dev/null; as_pg "'$BIN/pg_ctl' -D '$DATA' -m immediate stop" >/dev/null 2>&1; rm -rf "$DATA"; }
trap cleanup EXIT
as_pg "'$BIN/initdb' -D '$DATA' -A trust -U postgres >/dev/null && '$BIN/pg_ctl' -D '$DATA' -o '-p $PORT -k /tmp -h \"\"' -l '$DATA/log' -w start >/dev/null"
SQL="psql -h /tmp -p $PORT -U postgres -v ON_ERROR_STOP=1 -q"
for f in db/migrations/*.sql; do $SQL -f "$f"; done
export DATABASE_URL="postgres://postgres@localhost:$PORT/postgres?host=/tmp"
export SETUP="$(psql -h /tmp -p $PORT -U postgres -Atc "select app.invite('writer')")" PSQL="psql -h /tmp -p $PORT -U postgres -At"
node test/results.mjs
node test/server.mjs $WEB & SERVER=$!
sleep 1
for s in ${SUITE:-e2e home}; do python3 "test/$s.py"; done
