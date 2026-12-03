# Runbook: restore from a backup

Goal: the shop is back with its data in **under 1 hour**, even on a clean machine.
Use this after data was lost or damaged, or to move to a new host.

You need: the backup file `kettlebird-<date>.tar.gz` from your bucket, and the secrets from
[start.md](start.md) step 3.

## A. Restore onto the existing app
1. Download the backup file from the bucket to your computer and unpack it:
   `tar -xzf kettlebird-<date>.tar.gz` — this gives `db.sqlite3` and `media.tar.gz`.
2. Stop the shop so nothing changes while you restore: `fly scale count 0`
3. Start a temporary helper that has the disk: `fly machine run ubuntu --volume kettlebird_data:/data --name restore-helper`
   (or `fly ssh console` if the app can still start).
4. Copy the files up (from your computer):
   `fly ssh sftp shell` then
   `put db.sqlite3 /data/db.sqlite3.restore` and `put media.tar.gz /data/media.tar.gz`
5. On the machine, swap them in (`fly ssh console`):
   ```
   rm -f /data/db.sqlite3-wal /data/db.sqlite3-shm
   mv /data/db.sqlite3 /data/db.sqlite3.before-restore    # keep the old one, just in case
   mv /data/db.sqlite3.restore /data/db.sqlite3
   rm -rf /data/media && tar -xzf /data/media.tar.gz -C /data
   ```
6. Remove the helper: `fly machine destroy restore-helper --force`
7. Start the shop again: `fly scale count 1`

## B. Restore on a brand-new host (clean machine)
1. Follow [start.md](start.md) steps 1–3 (new app, new disk, secrets) but **do not** create owners.
2. Do steps A.1 and A.3–A.7 above to put the database and photos on the new disk.
3. Update the Stripe webhook address to the new app ([start.md](start.md) step 4).

## C. Check that it worked
1. Open the shop: products and photos are there.
2. Sign in to `/office/login/` with your usual email and password and look at *All orders*:
   the orders from the backup are listed.
3. Make a small test purchase with Stripe in test mode, or at least open a product page.

Orders paid **after** the backup are not in it: look in the Stripe dashboard (*Payments*) for
payments newer than the backup and enter those customers' shipments by hand.
