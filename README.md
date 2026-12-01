# Kettlebird

The online store of Kettlebird: loose-leaf tea, teapots and cups.

- **Store** for customers: teas by kind, photo, text, price, stock. Basket,
  checkout without an account, online payment, confirmation email.
- **Basket**: it stays in the customer's browser for 30 days, until the order
  is paid. It is not on our server, so another phone, computer or browser (or a
  private window) starts with an empty basket.
- **Back office** for the two of us at `/admin`: new orders, "mark as shipped",
  products, sizes, prices, stock, photos, shipping price.
- **Sizes**: every tea comes in 50 g, 100 g and 250 g, each with its own price
  and stock. Teapots and cups have one size.

It is one program (Node.js) and one data file (SQLite). To run it, you start
one program. To back it up, you copy one file.

---

## Try it on your computer

You need [Node.js](https://nodejs.org) version 24 or newer.

```sh
npm install
npm run seed                       # adds 12 demo products (only into an empty store)
npm run user add you@example.com   # asks for a password (10 characters or more)
npm start
```

Open <http://localhost:3000> for the store and <http://localhost:3000/admin>
for the back office.

Without Stripe settings the store shows a **test payment page**: you click
"Pay (test)" and no money moves. Without email settings, emails are printed in
the terminal instead of sent.

---

## Every day

| You want to | Go to |
|:--|:--|
| See new orders | Back office → **Orders** → "To ship" (oldest first) |
| Ship an order | Open the order → write the tracking number (optional) → **Mark as shipped**. The customer gets an email. |
| Cancel an order that you will not ship | Open the order → **Cancel and refund this order** → tick the box → **Cancel the order and refund**. The customer gets the full amount back, and an email. The stock goes back. |
| Add a tea | **Products** → choose the category → **Add**. Fill in the price and stock for each size. |
| Not sell one size | Untick **Sell** next to that size. |
| Change a price or stock | **Products** → click the product → change → **Save** |
| Stop selling a tea | Open it → tick **Hide from the store** → **Save**. Old orders stay as they were. |
| Add a photo | Open the product → **Add a photo**. The browser makes it smaller before upload. |
| Change the shipping price | **Settings** |
| Make shipping free above an amount | **Settings** → **Free shipping from** → write the amount, for example `1000` → **Save settings**. An order of exactly that amount ships free too. Empty: shipping is never free. |
| Change the "About us" page | **Settings** (who you are, contact, shipping times, returns) |

Good to know:

- **Stock goes down at checkout**, not at payment. So two people cannot buy
  the last packet. If the customer does not pay within about 30 minutes, the
  order is cancelled by itself and the stock goes back.
- **Stock edits are safe while customers buy.** If the page showed 10, you type
  15, and a customer bought 2 in the meantime, the stock becomes 13.
- **Refunds.** The store refunds only the full amount, and only for an order
  that is not shipped yet. For a part of the money, or for a parcel that comes
  back, refund it in the Stripe dashboard. The store does not see refunds made
  there, so the order stays as it was.
- Prices include VAT. The store does not split out VAT.
- You get an email for every paid order (to `SHOP_EMAIL`).

---

## How online payment works

We use [Stripe](https://stripe.com). At checkout, the store sends the customer
to a Stripe payment page. The customer pays there by card (or Apple Pay, Google
Pay and others that you turn on in Stripe). Stripe then tells the store "this
order is paid", and the store sends the confirmation. We never see card
numbers. Stripe takes a fee per payment and pays the rest to your bank account.

Set it up once:

1. Make a Stripe account. Fill in the business and bank details.
2. Stripe dashboard → **Developers → API keys** → copy the **Secret key**
   into `STRIPE_SECRET_KEY`.
3. Stripe dashboard → **Developers → Webhooks → Add endpoint**:
   - URL: `https://<your store address>/stripe/webhook`
   - Events: `checkout.session.completed`,
     `checkout.session.async_payment_succeeded`,
     `checkout.session.async_payment_failed`, `checkout.session.expired`
   - Copy its **Signing secret** into `STRIPE_WEBHOOK_SECRET`.
4. Try everything with **test keys** first (`sk_test_…`, test card
   `4242 4242 4242 4242`). Then switch to the live keys.

---

## Email

The store sends four emails: the order confirmation, the "on its way" email,
the "order cancelled" email after a refund, and the new-order alert to you. Your mail provider (the one that hosts your
domain's email) gives you **SMTP settings**. Put them into `SMTP_URL`, like
this: `smtps://user%40yourdomain:password@smtp.provider.example:465`
(write `@` in the user name as `%40`).

If the mail server is down, the store tries again later. The order page in the
back office shows if each email went out, and has a **Send again now** button.

---

## Put it online

The store needs: a computer that is always on, Node.js 24 or the Docker image,
a disk that keeps the data folder, and https.

**Settings.** Copy `.env.example` to `.env` and fill it in. Each line has an
explanation. Keep `.env` secret.

**Option A: a hosting platform that runs Docker images** (for example Fly.io,
Railway, Render). Use the `Dockerfile` in this folder. Attach a persistent
disk (volume) at `/app/data`. Put the values from `.env.example` into the
platform's "environment variables" or "secrets". Add a person:
`npm run user add you@example.com`, run in the platform's console.

**Option B: a small Linux server.** Install Node.js 24 and
[Caddy](https://caddyserver.com) (Caddy gets the https certificate by itself).

```sh
git clone <this repository> /srv/kettlebird && cd /srv/kettlebird
npm ci --omit=dev
cp .env.example .env    # then fill it in
npm run user add you@example.com
```

`/etc/caddy/Caddyfile`:

```
kettlebird.example {
    reverse_proxy localhost:3000
}
```

`/etc/systemd/system/kettlebird.service`:

```ini
[Unit]
Description=Kettlebird store
After=network.target

[Service]
WorkingDirectory=/srv/kettlebird
ExecStart=/usr/bin/npm start
Restart=always
User=kettlebird

[Install]
WantedBy=multi-user.target
```

Then `systemctl enable --now kettlebird`. The log: `journalctl -u kettlebird`.

When the store starts with `NODE_ENV=production`, it checks the settings. If
Stripe, email or https is missing, it stops and prints what to fix.

---

## Backups

- The store writes a backup **every day** into `data/backups/` and keeps the
  last 14 (`BACKUP_KEEP`).
- Those backups are on the same disk as the store. If the disk dies, they die
  too. So, once a week: back office → **Settings** → **Download all data now**,
  and keep the file somewhere else (your computer, a cloud drive).
- From the command line: `npm run backup` or `npm run backup /some/path.sqlite`.

**Restore:** stop the store, replace `data/kettlebird.sqlite` with the backup
file, start the store.

---

## Update to a new version

```sh
npm run backup
git pull
npm ci --omit=dev
systemctl restart kettlebird     # or redeploy on the hosting platform
```

The store updates the data file by itself when it starts.

---

## For developers

- `src/main.ts` starts everything. `src/app.ts` wires the parts.
- `src/db.ts` holds the schema as migrations. Add new ones at the end.
- `src/orders.ts` has the order life: pending → paid → shipped, or cancelled.
  A refunded order is cancelled too, with `refunded_at` set.
- Money is always whole cents (integers).
- `npm run check` runs the typecheck and all tests (`node --test`, no network).
- Node runs the TypeScript directly (type stripping): no build step. Use only
  erasable syntax: no `enum`, no parameter properties.
