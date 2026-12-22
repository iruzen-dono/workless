#!/usr/bin/env bash
# Put a dump back, and check the key it was taken with.
#
# Restoring is destructive: the database is dropped and rebuilt from the file.
# The queue worker and the scheduler are stopped first — they write, and a
# restore under a running worker produces rows nobody can explain.
#
# Usage:
#   ./scripts/restore.sh backups/workless-20261222-120000.dump
#   ./scripts/restore.sh backups/workless-20261222-120000.dump --yes
set -euo pipefail

cd "$(dirname "$0")/.."

DUMP="${1:-}"
CONFIRMED="${2:-}"

if [ -z "$DUMP" ] || [ ! -f "$DUMP" ]; then
  echo "usage: $0 <dump file> [--yes]" >&2
  echo "" >&2
  echo "available:" >&2
  ls -1t backups/*.dump 2>/dev/null | head -5 | sed 's/^/  /' >&2 || echo "  (none)" >&2
  exit 1
fi

if ! docker compose ps --status running --services 2>/dev/null | grep -qx postgres; then
  echo "restore: postgres is not running — start the stack first (make up)" >&2
  exit 1
fi

# A truncated or foreign file is refused before anything is dropped.
if ! docker compose exec -T postgres pg_restore -l < "$DUMP" > /dev/null 2>&1; then
  echo "restore: $DUMP is not a readable custom-format dump" >&2
  exit 1
fi

BASE="${DUMP%.dump}"
KEY="$BASE.appkey"

echo "This replaces the contents of database 'workless' with:"
echo "  $DUMP  ($(wc -c < "$DUMP" | tr -d ' ') bytes)"

if [ -f "$KEY" ]; then
  KEY_VALUE="$(grep -m1 '^APP_KEY=' "$KEY" | cut -d= -f2-)"
  CURRENT="$(docker compose exec -T backend printenv APP_KEY | tr -d '\r')"

  if [ -n "$KEY_VALUE" ] && [ "$KEY_VALUE" != "$CURRENT" ]; then
    echo ""
    echo "  ⚠ the APP_KEY in this backup differs from the one the stack runs."
    echo "    Restored credentials (integrations, Assistant provider keys) would be"
    echo "    unreadable until .env carries the backup's key:"
    echo ""
    echo "      $KEY_VALUE"
    echo ""
    echo "    It is in $KEY (0600). Replace APP_KEY in .env and restart the"
    echo "    backend before using any integration."
  fi
else
  echo ""
  echo "  ⚠ no .appkey next to this dump: if the current APP_KEY is not the one it"
  echo "    was taken with, every encrypted credential restores unreadable."
fi

if [ "$CONFIRMED" != "--yes" ]; then
  echo ""
  read -r -p "Type 'restore' to continue: " answer
  [ "$answer" = "restore" ] || { echo "aborted"; exit 1; }
fi

echo "== stopping the writers =="
docker compose stop queue-worker scheduler >/dev/null

echo "== restoring =="
# --clean --if-exists: the dump replaces the schema rather than merging into it.
# --no-owner --no-privileges: the dump was taken by `workless`, restored by
# `workless`; ownership clauses would only fail on a differently-named role.
docker compose exec -T postgres pg_restore \
  -U workless -d workless --clean --if-exists --no-owner --no-privileges < "$DUMP"

echo "== running the migrations the dump may predate =="
docker compose run --rm migrate php artisan migrate --force

echo "== restarting the writers =="
docker compose start queue-worker scheduler >/dev/null

echo ""
echo "restore done. Check it:"
echo "  docker compose exec backend php artisan tinker --execute=\"echo App\\Models\\Workflow::count().' workflows, '.App\\Models\\Execution::count().' executions';\""
