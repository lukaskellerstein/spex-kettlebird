FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    DATABASE_PATH=/data/db.sqlite3 \
    MEDIA_ROOT=/data/media \
    BACKUP_DIR=/data/backups

RUN apt-get update \
    && apt-get install -y --no-install-recommends sqlite3 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY requirements.txt .
# awscli is only used by deploy/backup.sh to copy backups off-site.
RUN pip install --no-cache-dir -r requirements.txt awscli

COPY . .
# SECRET_KEY is only needed so collectstatic can load the settings; the real key
# is supplied at run time and never stored in the image.
RUN SECRET_KEY=build-only python manage.py collectstatic --noinput

# One persistent volume holds the database file, the photos and local backups.
VOLUME ["/data"]
EXPOSE 8000

# One worker with threads: SQLite has one writer, and the sign-in throttle lives in memory.
CMD ["sh", "/app/deploy/entrypoint.sh"]
