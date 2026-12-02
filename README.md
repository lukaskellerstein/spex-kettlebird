# Kettlebird online store

A small online shop for loose-leaf tea, teapots and cups. Customers browse, fill a basket and pay by card
without an account. The two owners run everything from a private back office at `/admin`.

## Day to day (no code needed)

1. Open `/admin` on your shop address and ask for a sign-in link with your email. Only the two owner emails can sign in.
2. **Products:** add a tea (name, kind, short text, price, photo), change price and stock, or hide a tea you no longer sell.
   Teas are sold in three sizes (50 g, 100 g, 250 g), each with its own price and stock: open a tea and use **Sizes** to add or hide one.
   Teapots and cups have one price and one stock, no sizes.
3. **Orders:** new orders are listed first. Open one to see what to pack and where to send it, then press **Mark as shipped**.

## Setting it up (once)

The shop is one web app plus one managed Postgres database. Choose any managed host that runs Node.js and Postgres
and deploys from this repository (for example Vercel or Render, with Neon or Supabase for the database). Pick low tiers:
the shop needs very little.

Set these **environment values** in the host's dashboard (see `.env.example`):

| Value | What it is |
|---|---|
| `DATABASE_URL` | Connection string of the managed Postgres. Backups and restore are the database provider's job; turn on automatic backups and try one restore before launch. |
| `OWNER_EMAILS` | The two owner emails, comma separated. To change who may sign in, change this value. |
| `SESSION_SECRET` | A long random text. |
| `APP_URL` | The public address of the shop, such as `https://shop.example.com`. |
| `SHOP_COUNTRY`, `SHOP_CURRENCY` | Home country (2 letters) and currency. We ship only inside this country. Default `DE` and `EUR`. |
| `SHIPPING_CENTS` | Flat shipping price in cents (default `500`). `FREE_SHIPPING_FROM_CENTS` makes shipping free above a basket value (off by default). |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | From your Stripe account. Use test keys first. Card details are typed only on Stripe's page. |
| `RESEND_API_KEY`, `MAIL_FROM` | From the email service that sends order confirmations. |
| `CRON_SECRET` | A long random text that protects the daily job. |
| `UPLOAD_DIR` or object storage | Photos are kept on disk by default. Hosts with temporary disks need persistent storage for `UPLOAD_DIR`. |

In Stripe, add a webhook to `https://<your shop>/api/webhook` for the events `checkout.session.completed` and
`checkout.session.expired`, and copy its signing secret into `STRIPE_WEBHOOK_SECRET`.

### The daily job

Once a day, call `GET https://<your shop>/api/cron/daily` with the header `Authorization: Bearer <CRON_SECRET>`
(every host has a "cron" setting for this). It releases stock held by abandoned checkouts, creates any order whose
payment arrived but whose confirmation was missed, and resends confirmation emails that failed. Running it twice is harmless.

### Before you open the shop

- [ ] Make a test purchase with Stripe test keys: pay, see the order in the back office, receive the email, see stock drop.
- [ ] Abandon a payment and check that stock comes back after 30 minutes.
- [ ] **Review and complete the draft pages** Terms, Privacy and Withdrawal (`app/(shop)/legal/[page]/page.tsx`). They are placeholders and not legal advice. Check VAT display and distance-selling rules for your country.
- [ ] Try one database restore.
- [ ] Switch to live Stripe keys.

## For developers

```
npm install
npm run dev      # embedded Postgres in ./data, fake payment page, mail printed to the console
npm test
npm run typecheck
```

Structure: `app/` routes, `modules/` (catalog, checkout, orders, backoffice, platform adapters), `db/` migrations, `jobs/` daily job.
Design decisions are in `_bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/`.
Orders are created only from the verified payment webhook; stock is held at checkout start and committed at payment.
