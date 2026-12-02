#!/bin/sh
# Saves the database, photos and outbox into backups/. Works while the store runs.
set -eu
cd "$(dirname "$0")"
umask 077  # a backup holds customer addresses
mkdir -p backups
file="backups/kettlebird-$(date +%Y%m%d-%H%M%S).tar.gz"
docker compose run --rm -T --no-deps store python -m app.backup create > "$file.part"
mv "$file.part" "$file"
echo "Backup written to $file"
