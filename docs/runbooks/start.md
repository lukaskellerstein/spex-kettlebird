# Runbook: start the shop (first time)

For: one of the two owners, with a computer and a terminal. No programming needed.
Time: about 1 hour the first time. You only do this once.

You need accounts at: **Fly.io** (hosting), **Stripe** (payments), an **email provider** that
offers SMTP (for example Postmark, Mailgun or Brevo), and an **S3-compatible bucket** for backups
(for example Backblaze B2 or AWS S3).

## 1. Install the tools
1. Install the Fly command: follow https://fly.io/docs/flyctl/install/
2. Sign in: `fly auth login`

## 2. Create the app and its disk
1. Open the folder `deploy/` of this project in the terminal.
2. Choose a name, for example `kettlebird-shop`. Put it in `deploy/fly.toml` (the line `app = ...`,
   and the three web addresses that end in `.fly.dev`).
3. `fly apps create kettlebird-shop`
4. `fly volumes create kettlebird_data --size 1 --region ams`

## 3. Set the secrets
Secrets live on the host, never in the project files. Run (replace the values):

```
fly secrets set SECRET_KEY="<a long random text, 50+ characters>"
fly secrets set STRIPE_SECRET_KEY="sk_live_..."  STRIPE_WEBHOOK_SECRET="whsec_..."
fly secrets set EMAIL_HOST="smtp.your-provider.com" EMAIL_PORT=587 \
    EMAIL_HOST_USER="..." EMAIL_HOST_PASSWORD="..." \
    DEFAULT_FROM_EMAIL="Kettlebird <orders@your-domain>"
fly secrets set BACKUP_S3_URL="s3://your-bucket/kettlebird" \
    AWS_ACCESS_KEY_ID="..." AWS_SECRET_ACCESS_KEY="..."
```

Tip: start with Stripe **test** keys (`sk_test_...`), try a purchase, and switch to live keys only
when everything works.

## 4. Connect Stripe
1. In the Stripe dashboard open *Developers → Webhooks → Add endpoint*.
2. Address: `https://<your-app-name>.fly.dev/webhooks/stripe/`
3. Events to send: `checkout.session.completed` and `checkout.session.expired`.
4. Copy the *signing secret* (starts with `whsec_`) and set it as `STRIPE_WEBHOOK_SECRET` (step 3).

## 5. Deploy and create the two owners
1. Follow [deploy.md](deploy.md) to put the shop online.
2. Create each owner (you will be asked for a password, twice):
   `fly ssh console -C "python manage.py create_owner you@example.com"`
   Then once more for the second owner.
3. Open `https://<your-app-name>.fly.dev/office/login/` and sign in.

## 6. Before you open to customers
- In *Settings* confirm the **shipping charge** (it starts at 5.00 as a placeholder) and write the
  **Terms** and **Privacy** texts.
- Add your products with photos.
- Make one real test purchase with a Stripe test card (`4242 4242 4242 4242`), check you receive the
  confirmation email and the "new order" email, and see the order in the back office.
- Run a backup once ([backup.md](backup.md)) and check the file arrives in your bucket.

If something does not work, see the table at the end of [deploy.md](deploy.md).
