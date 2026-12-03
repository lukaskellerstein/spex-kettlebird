# Runbook: put a new version online

For: one of the two owners. Time: about 10 minutes.
First, make sure a recent backup exists ([backup.md](backup.md)).

## Steps
1. Open the project folder in the terminal.
2. `fly deploy --config deploy/fly.toml --dockerfile deploy/Dockerfile`
   (wait until it says the deployment is successful; the shop restarts in a few seconds)
3. Check it: open `https://<your-app-name>.fly.dev/` and `https://<your-app-name>.fly.dev/office/login/`.
4. Sign in and look at *New orders*.

Database changes are applied automatically on start. Your data and photos are on the disk and are
not touched by a deploy.

## If the new version is broken
1. `fly releases` shows the earlier versions.
2. `fly deploy --image <the image of the previous release>` puts the old one back.
3. If data looks wrong, follow [restore.md](restore.md).

## When something does not work
| What you see | What to do |
|---|---|
| The shop does not open | `fly status`, then `fly logs`. If the machine is stopped: `fly machine start`. |
| Customers pay but no order shows | Stripe dashboard → Webhooks → check for failed deliveries. Check `STRIPE_WEBHOOK_SECRET`. Stripe retries by itself for days; once fixed, orders appear. |
| An order says "Email problem" | Open the order in the back office and press *Send the email again*. If it keeps failing, check the `EMAIL_*` secrets. |
| You cannot sign in | Use *Forgot your password?*, or see [recover-access.md](recover-access.md). |
