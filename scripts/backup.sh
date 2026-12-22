#!/usr/bin/env bash
# Dump the Workless database, and the key that makes half of it readable.
#
# A dump alone is a trap: integration credentials and Assistant provider keys
# are encrypted with APP_KEY. Restore the database without that exact key and
# every credential comes back as an unreadable blob — the rows are there, the
# secrets are not. So the key is written next to the dump, in its own 0600 file,
# and `restore.sh` puts it back.
#
# Usage:
#   ./scripts/backup.sh                 # into ./backups/
#   BACKUP_DIR=/mnt/nas/wl ./scripts/backup.sh
#   BACKUP_KEEP=14 ./scripts/backup.sh  # keep the last 14
set -euo pipefail

cd "$(dirname "$0")/.."

BACKUP_DIR="${BACKUP_DIR:-$PWD/backups}"
BACKUP_KEEP="${BACKUP_KEEP:-7}"
STAMP="$(date -u +%Y%m%d-%H%M%S)"

mkdir -p "$BACKUP_DIR"

if ! docker compose ps --status running --services 2>/dev/null | grep -qx postgres; then
  echo "backup: postgres is not running — start the stack first (make up)" >&2
  exit 1
fi

DUMP="$BACKUP_DIR/workless-$STAMP.dump"
KEY="$BACKUP_DIR/workless-$STAMP.appkey"

echo "== database =="
# -Fc: the custom format, so restore can be selective and parallel if it ever
# has to be. -T: no TTY, or the binary dump arrives mangled.
docker compose exec -T postgres pg_dump -U workless -d workless -Fc > "$DUMP"

if [ ! -s "$DUMP" ]; then
  echo "backup: pg_dump produced an empty file — nothing to keep" >&2
  rm -f "$DUMP"
  exit 1
fi

echo "== app key =="
# Read from the running API container rather than the .env on disk: that is the
# key the rows were actually encrypted with.
APP_KEY_VALUE="$(docker compose exec -T backend printenv APP_KEY | tr -d '\r')"

if [ -z "$APP_KEY_VALUE" ] || [ "$APP_KEY_VALUE" = "base64:" ]; then
  echo "backup: the backend has no APP_KEY — refusing to write a dump nothing could decrypt" >&2
  rm -f "$DUMP"
  exit 1
fi

( umask 077; printf 'APP_KEY=%s\n' "$APP_KEY_VALUE" > "$KEY" )
chmod 600 "$KEY" 2>/dev/null || true

# POSIX mode bits are advisory on NTFS: MSYS `chmod` reports success and leaves
# the file readable by everyone. Say it rather than pretend the key is guarded.
KEY_MODE="$(stat -c '%a' "$KEY" 2>/dev/null || echo '?')"

if [ "$KEY_MODE" != "600" ]; then
  echo "  ⚠ $KEY is mode $KEY_MODE, not 600: this filesystem does not enforce POSIX bits."
  echo "    On Windows, restrict the folder's NTFS permissions by hand — the file holds"
  echo "    the key that decrypts every credential in the dump."
fi

echo "== manifest =="
{
  echo "created_at=$STAMP"
  echo "database=workless"
  echo "format=custom"
  echo "app_key_file=$(basename "$KEY")"
  echo "bytes=$(wc -c < "$DUMP" | tr -d ' ')"
  echo "workless_version=$(git describe --tags --always 2>/dev/null || echo unknown)"
} > "$BACKUP_DIR/workless-$STAMP.manifest"

echo "== rotation (keep $BACKUP_KEEP) =="
# Rotation counts complete sets, not loose files: a dump without its key is not
# a backup, so both go together.
ls -1t "$BACKUP_DIR"/workless-*.dump 2>/dev/null | tail -n +$((BACKUP_KEEP + 1)) | while read -r old; do
  base="${old%.dump}"
  rm -f "$old" "$base.appkey" "$base.manifest"
  echo "  removed $(basename "$base")"
done

printf '\nbackup written:\n  %s\n  %s  (the key that opens the encrypted credentials in it)\n' "$DUMP" "$KEY"
