#!/bin/sh
# Replaces all data of the store with a backup: ./restore.sh backups/<file>.tar.gz
set -eu
if [ $# -ne 1 ] || [ ! -f "$1" ]; then
  echo "usage: ./restore.sh <backup file>" >&2
  exit 1
fi
file="$(cd "$(dirname "$1")" && pwd)/$(basename "$1")"
cd "$(dirname "$0")"
docker compose stop store
docker compose run --rm -T --no-deps store python -m app.backup restore < "$file"
docker compose up -d
echo "Restored $file. The store is running again."
