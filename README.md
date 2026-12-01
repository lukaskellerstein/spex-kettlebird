# Kettlebird

Our online tea store. Customers see our teas, put them in a basket, and pay
online without an account. We run the shop from a small back office.

It is one program and one data file:

- **The program** is a small Node.js web app (TypeScript, no build step).
- **The data file** (`data/kettlebird.db`, SQLite) holds everything: products,
  photos, orders, emails, logins, settings. To back up the shop, copy this one
  file. `npm run backup` does that safely while the shop runs.

What the store does is described in [IDEA.md](IDEA.md).

---

## Try it on your computer

You need [Node.js](https://nodejs.org) 24 or newer.

```sh
npm ci                     # install, once
npm run seed               # add 10 demo products
npm run user:add           # create your back office login
npm run dev                # start the store
```

Open <http://localhost:3000> for the store and <http://localhost:3000/admin>
for the back office.

On your computer the store is in **test mode**: a yellow bar says so, the
payment page is a pretend one with a "Pay" button, and emails are printed in
the terminal instead of sent.

---

## Put it online

### What you need

| Thing | What for | Example |
|:--|:--|:--|
| A small Linux server | Runs the store | Any VPS with 1 GB RAM |
| A domain name | The store's address | `shop.kettlebird.example` |
| A Stripe account | Takes card payments | <https://stripe.com> |
| An email account with SMTP | Sends order emails (confirmed, shipped, cancelled) | Your email provider's "SMTP" or "app password" page |

### Steps

1. Install Node.js 24 or newer and [Caddy](https://caddyserver.com) on the
   server. Caddy gives the store HTTPS by itself.
2. Copy this folder to the server, for example to `/srv/kettlebird`. Then:
   ```sh
   cd /srv/kettlebird
   npm ci --omit=dev
   mkdir -p data backups
   cp .env.example .env
   ```
   The service file expects a user named `kettlebird` that owns this folder.
3. Fill in `.env`. Every line has a comment. Start with Stripe **test** keys
   (`sk_test_...`).
4. Create the two logins, one for each of us:
   ```sh
   npm run user:add
   ```
5. Start the store as a service, so it runs after a restart:
   ```sh
   sudo cp deploy/kettlebird.service /etc/systemd/system/
   sudo systemctl enable --now kettlebird
   ```
6. Point Caddy to the store: copy `deploy/Caddyfile` to `/etc/caddy/Caddyfile`,
   put your domain in it, and run `sudo systemctl reload caddy`.
7. Set up the Stripe webhook. Stripe uses it to tell the store that a payment
   arrived, or that a refund failed.
   - Stripe dashboard → Developers → Webhooks → Add endpoint.
   - URL: `https://<your domain>/webhooks/stripe`
   - Events: `checkout.session.completed`,
     `checkout.session.async_payment_succeeded`,
     `checkout.session.async_payment_failed`, `checkout.session.expired`,
     `refund.failed`.
   - Already set up before? Add `refund.failed` to the endpoint.
   - Copy the signing secret (`whsec_...`) into `STRIPE_WEBHOOK_SECRET` in
     `.env`, then `sudo systemctl restart kettlebird`.
8. Buy something with the Stripe test card `4242 4242 4242 4242` (any future
   date, any CVC). Check that the order shows under **New** in the back
   office and that the confirmation email arrives.
9. Write the legal texts in the back office under **Legal** (see
   [Legal texts](#legal-texts)). Until they are done, the back office and the
   server log show a warning.
10. When all works: put the live key (`sk_live_...`) and the live webhook
    secret into `.env`, and restart.

If the store does not start, `journalctl -u kettlebird -n 50` shows why. The
store refuses to start with a setting that is missing or unsafe, and it says
which one.

---

## Daily work in the back office

- **Orders → New**: paid orders that wait to ship, oldest first. Open one,
  pack it, press **Mark as shipped**. The customer gets an email that the
  order is on its way (untick the box if they picked it up in person).
  If the carrier gave you a tracking number, or a link to follow the parcel,
  paste it into **Tracking number or link** first. It goes into the email
  and onto the customer's order page.
- **Add or fix the tracking later** (you forgot it, or made a typo): open
  the order under **Shipped**, change the text in the tracking box, and
  press **Save tracking**. The customer's order page shows the new text at
  once. Leave the box ticked to send the customer an email with it. An empty
  text removes the tracking, and sends no email.
- **Cancel a paid order** (the customer changed their mind, or a tea ran
  out): open it under **New** and press **Cancel and refund**. Stripe gives
  the whole payment back, the items go back into stock, and the customer gets
  an email (untick the box if you already told them). The money can take a
  few days to reach the customer.
  - Did you refund an order by hand in the Stripe dashboard? Press the
    button anyway. The store sees the earlier refund and only cancels the
    order.
  - A shipped order cannot be cancelled here. For a return, refund it in the
    Stripe dashboard.
  - Rarely, a refund fails days later, for example because the card was
    closed. The order then shows **refund failed** and a red note, and you
    get an email (at `SHOP_NOTIFY_EMAIL`, or else at your back office
    logins). The customer does not have the money. Pay it back another way,
    for example by bank transfer. The note says if the customer disputed the
    payment: then the bank pays them, and you must not pay again.
- **Orders → Waiting for payment**: the customer is on the payment page. If
  nobody pays in 40 minutes, the order cancels itself and the items go back
  into stock.
- **Products**: add a product, change text, price and stock, add a photo.
  Teas have three sizes (50 g, 100 g, 250 g), each with its own price and
  stock. Leave a price empty if you do not sell that size. Teapots and cups
  have one price. **Hide** a product that you stopped selling. Old orders
  keep their names and prices.
  - Stock is what you can still sell. Orders take from it, and an unpaid
    order gives it back. If that happens while the edit page is open, the
    store keeps it and adds only your change. Example: the page shows 5,
    10 packs arrive, you type 15. Meanwhile an order took 2. The store saves
    13, and tells you that the stock moved.
- **Shipping**: one price for one parcel, and the order total from which
  shipping is free.
- **Legal**: the VAT choice and the four legal pages. See below.
- **Account**: change your password.

A forgotten password: on the server, run `npm run user:password`.

---

## Backups

Run this every night (for example with `crontab -e` as the store user):

```cron
30 3 * * * cd /srv/kettlebird && npm run backup >/dev/null && find backups -name '*.db' -mtime +30 -delete
```

This keeps 30 days of backups in `backups/`. **Also copy them off the
server** now and then (for example to your own computer with `scp`). A backup
on the same disk does not help if the disk dies.

To restore: stop the store (`sudo systemctl stop kettlebird`), copy a backup
over `data/kettlebird.db`, delete `data/kettlebird.db-wal` and
`data/kettlebird.db-shm` if they exist, and start the store again.

---

## How payment works

1. The customer fills in name, email and address, and presses **Go to
   payment**.
2. The store saves the order as "waiting for payment" and keeps the items
   for 40 minutes, so nobody else can buy the last one.
3. Stripe shows its own payment page. Card numbers never touch our server.
4. Stripe tells the store (webhook) that the money arrived. The order moves
   to **New**, and the customer gets the confirmation email.
5. If the customer gives up, the order cancels itself and the items go back
   into stock.

Stripe takes a fee for each payment. See their pricing page for your country.

## The basket

The basket stays in the customer's browser for 30 days, until they place the
order. The store never empties it on its own:

- A tea that is out of stock, or that you hide, stays in the basket. The
  basket marks it ("Out of stock right now"), leaves it out of the total, and
  asks the customer to remove it before checkout. When the tea is back, the
  mark goes away.
- A quantity that is more than you have stays as it is. The customer lowers
  it before checkout.
- A size or product that you delete leaves the basket, with a message. It
  cannot come back.
- If the customer leaves the payment page with the Back button, the held items
  are still theirs. When they press **Order and pay** again, the old payment
  page stops working, and the new order takes its place.
- When the customer pays, the ordered items leave the basket. This also works
  if they close the tab before the "Thank you" page: on their next visit, the
  store sees the paid order, takes its items out of the basket, and says so.
  Items they added after the checkout stay.

A basket lives in one browser. It does not follow the customer from their
laptop to their phone.

## Shipping price

The store counts in Kč. A new store charges 99 Kč for one parcel, and ships
free from an order of 1 000 Kč (the goods only, without shipping). An order
of exactly 1 000 Kč ships free. Change both any time under **Shipping**: what
you save there wins over these starting values.

For another country or currency, set `SHOP_COUNTRY`, `CURRENCY` and `LOCALE`
in `.env`.

## Legal texts

A shop that sells to consumers must tell them who runs it, the terms of sale,
how to send items back, and what happens with their data. The rules differ by
country, and the facts (your address, company and VAT numbers) are yours. So
the store does not come with these texts. You write them under **Legal** in
the back office:

| Page | Address | What goes on it |
|:--|:--|:--|
| Legal notice | `/legal-notice` | Who runs the shop, address, email, company and VAT numbers |
| Terms | `/terms` | How an order, payment and delivery work |
| Returns | `/returns` | The right to cancel (EU: usually 14 days) and how to return |
| Privacy | `/privacy` | Which customer data you keep, why, how long, who else gets it |

Every store page links the four pages in the footer, and the checkout links
the terms, returns and privacy pages next to the payment button. The order
confirmation email carries the whole Returns text, because the law asks you
to give customers the return rules in a form they can keep.

On the same page, say if you are registered for VAT. The store then shows "All
prices include VAT." (or that you charge no VAT) in the basket, at checkout,
in the footer, and in the order email. Ask your accountant which one is right.

Please have someone who knows the rules in your country check the texts
before you go live.

---

## For developers

- `npm test` runs all tests (`node:test`, no extra tools). `npm run typecheck`
  runs TypeScript. `npm run check` runs both.
- Node runs the `.ts` files directly (type stripping), so only erasable
  TypeScript is allowed: no `enum`, no `namespace`, no constructor
  parameter properties.
- Only one runtime dependency: `nodemailer`. SQLite (`node:sqlite`), HTTP,
  tests, and crypto are built into Node.
- Money is always an integer number of cents.

| Folder | What is in it |
|:--|:--|
| `src/server.ts` | Starts the HTTP server and the minute jobs |
| `src/app.ts` | Request → Response; routes, errors, security headers |
| `src/db.ts` | Database and migrations (add new ones at the end) |
| `src/catalog.ts`, `src/orders.ts`, `src/auth.ts`, `src/legal.ts` | The shop's rules |
| `src/store/` | Customer pages: products, basket, checkout |
| `src/admin/` | Back office pages |
| `src/payments/` | Payment providers (Stripe, fake) and webhook |
| `src/email/` | Outbox, SMTP, email texts |
| `test/` | Tests |
