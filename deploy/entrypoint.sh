#!/bin/sh
# Container start: prepare the volume, run migrations, start the nightly backup loop, run the app.
set -eu

mkdir -p "${MEDIA_ROOT:-/data/media}" "${BACKUP_DIR:-/data/backups}"
python manage.py migrate --noinput

# Nightly backup at BACKUP_HOUR_UTC (default 02:30 UTC). A failed backup is logged, never fatal.
(
  while true; do
    now=$(date -u +%s)
    target=$(date -u -d "today ${BACKUP_HOUR_UTC:-02:30}" +%s 2>/dev/null || echo $((now + 86400)))
    [ "$target" -le "$now" ] && target=$((target + 86400))
    sleep $((target - now))
    sh /app/deploy/backup.sh || echo "BACKUP FAILED - see docs/runbooks/backup.md" >&2
  done
) &

exec gunicorn kettlebird.wsgi:application --bind 0.0.0.0:8000 --workers 1 --threads 8 --access-logfile -
