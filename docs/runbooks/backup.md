# Runbook: backups

## What happens by itself
Every night at 02:30 UTC the shop makes a backup of the **database** (all orders, products and
owners) and the **product photos**, copies it to your off-site bucket and keeps 30 days.
You do not need to do anything, but check it **once a week** (below).

## Check that backups are working (1 minute, weekly)
1. Open your bucket (Backblaze, AWS, ...) in the web browser.
2. Look for a file named `kettlebird-<today or yesterday>.tar.gz` that is not tiny.
3. If the newest file is older than 2 days, make a backup by hand (next section) and then see
   *When something does not work* in [deploy.md](deploy.md).

## Make a backup by hand
Do this before every deploy and before changing anything big.

1. `fly ssh console -C "sh /app/deploy/backup.sh"`
2. It prints `Backup finished: ...`. If it prints `ERROR`, do not continue; ask for help.

The file is also kept on the shop's disk in `/data/backups`.

## What is inside
One `.tar.gz` file with two parts: `db.sqlite3` (the database) and `media.tar.gz` (the photos).
To restore, see [restore.md](restore.md).

## Changing the settings
The bucket address and keys are the host secrets `BACKUP_S3_URL`, `AWS_ACCESS_KEY_ID` and
`AWS_SECRET_ACCESS_KEY` (change them with `fly secrets set ...`). Never write them into a file in
the project.
