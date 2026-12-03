#!/bin/sh
# Nightly backup of the Kettlebird database and photos (research §11).
#
#   1. a consistent copy of the SQLite file using `sqlite3 .backup` (safe while the shop is running)
#   2. a tar archive of the photos
#   3. copied to off-site object storage (any S3-compatible bucket)
#   4. backups older than 30 days are deleted
#
# Settings come from environment variables (set them as host secrets, never in this file):
#   DATABASE_PATH   default /data/db.sqlite3
#   MEDIA_ROOT      default /data/media
#   BACKUP_DIR      default /data/backups (local staging folder on the volume)
#   BACKUP_S3_URL   e.g. s3://my-bucket/kettlebird   (needs the `aws` command and its credentials)
#   RETENTION_DAYS  default 30
set -eu

DATABASE_PATH="${DATABASE_PATH:-/data/db.sqlite3}"
MEDIA_ROOT="${MEDIA_ROOT:-/data/media}"
BACKUP_DIR="${BACKUP_DIR:-/data/backups}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
STAMP="$(date -u +%Y-%m-%d_%H%M%S)"
WORK="$BACKUP_DIR/$STAMP"

mkdir -p "$WORK"

echo "Backing up database..."
sqlite3 "$DATABASE_PATH" ".backup '$WORK/db.sqlite3'"
# Verify the copy before trusting it.
if [ "$(sqlite3 "$WORK/db.sqlite3" 'PRAGMA integrity_check;')" != "ok" ]; then
  echo "ERROR: the database copy failed its integrity check" >&2
  exit 1
fi

echo "Backing up photos..."
if [ -d "$MEDIA_ROOT" ]; then
  tar -czf "$WORK/media.tar.gz" -C "$(dirname "$MEDIA_ROOT")" "$(basename "$MEDIA_ROOT")"
else
  tar -czf "$WORK/media.tar.gz" --files-from /dev/null
fi

ARCHIVE="$BACKUP_DIR/kettlebird-$STAMP.tar.gz"
tar -czf "$ARCHIVE" -C "$WORK" db.sqlite3 media.tar.gz
rm -rf "$WORK"

if [ -n "${BACKUP_S3_URL:-}" ]; then
  echo "Copying off-site..."
  aws s3 cp "$ARCHIVE" "${BACKUP_S3_URL%/}/$(basename "$ARCHIVE")"
else
  echo "WARNING: BACKUP_S3_URL is not set; the backup stays on the same volume only." >&2
fi

echo "Removing local backups older than $RETENTION_DAYS days..."
find "$BACKUP_DIR" -name 'kettlebird-*.tar.gz' -mtime "+$RETENTION_DAYS" -delete

echo "Backup finished: $ARCHIVE"
