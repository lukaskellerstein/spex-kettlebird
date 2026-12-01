# Kettlebird

The online store of Kettlebird, a small family tea business (see `IDEA.md`).

- **Store** (in Czech) for customers: teas grouped by kind (green, black,
  oolong, herbal), teapots and cups. Each tea comes in 50 g, 100 g and 250 g,
  each size with its own price and stock. A basket, a checkout without an
  account, online payment, and a confirmation email. Shipping inside Czechia
  only: 99 Kč per order, free when the goods cost more than 1 000 Kč (so
  exactly 1 000 Kč still pays shipping). Both amounts are in `src/config.ts`.
  The basket tells the customer how much is missing for free shipping. Each
  order keeps the shipping it was sold with, so a later change of the rule does
  not change old orders.
- **Back office** at `/admin` for the two owners: add and edit products and
  photos, change prices and stock, hide a product, see new orders, mark an
  order as shipped, see withdrawals, fill in the seller details, change your
  password, download a backup.
- **Legal pages**: terms, privacy, and an online withdrawal form. See below.

It is one Node.js process and one SQLite data file. There is no build step and
no runtime dependency: Node runs the TypeScript directly, and SQLite is built
into Node.

## Run it

You need Node.js 24 or newer (tested on 26.1).

```sh
npm install      # only the type checker and Node types, for development
npm run seed     # optional: 12 demo products, so there is something to click
npm start
```

Open <http://localhost:3000>. The store listens on `127.0.0.1` only, so other
computers cannot reach it.

### First setup

On the first start, the terminal prints a one-time setup code:

```
  No owner accounts yet. Open the back office and use this one-time setup code:
      ABCD-EFGH
```

Open <http://localhost:3000/admin>, type the code, and create both owner
accounts. Each owner types their own password (at least 10 characters). After
that, the setup page is gone, and each owner signs in with their email and
password. A new code is printed on each start until the setup is done.

## Where things are

| What | Where |
|:--|:--|
| All data: products, photos, orders, accounts | `data/kettlebird.db` (one file) |
| Every email (without SMTP), or every email that failed (with SMTP) | `outbox/*.eml` — open with any mail program |
| Backups made with `npm run backup` | `backups/` |

All three folders are ignored by git.

## Payments (test mode)

There is no real payment provider yet. A fake provider runs inside the app,
offline, and moves no money. At checkout the customer goes to a page marked
**TESTOVACÍ REŽIM** and picks the outcome: pay, fail, or cancel.

How the store treats an order:

1. The order is created, and its items leave the stock at once. So two
   customers cannot buy the last piece.
2. **Paid** → the customer gets a confirmation email, the owners get a "new
   order" email, and the order shows under *K odeslání* in the back office.
3. **Failed or cancelled** → the order is cancelled, the stock comes back, and
   the basket is still there for a new try.
4. **No payment in 30 minutes** → the same as failed. The payment is also
   closed at the provider, so it cannot be paid later.
5. If money still arrives for a cancelled order, the order becomes paid again
   and gets a red **Pozor** note for the owners (check the stock).

The basket stays in the customer's browser until its order is paid. It is a
cookie that lives 30 days, so it survives a closed browser and the next
morning. A customer who leaves the payment page finds the same basket later.
If that customer orders again while the first order still waits for payment,
the store first closes the first payment and cancels that order. So one basket
cannot be paid twice. The basket does not move to another device or browser.

"Skladem" in the back office is what the store can still sell: paid and
pending orders are already taken out. When an owner changes the number, the
store applies only the difference to the number the form showed (for example
+10 after a delivery). So sales during the edit are not lost.

At checkout, a second submit of the same form (double click, or Back and send
again) leads to the first order, and an order is refused if prices changed
after the customer saw the total.

### Add a real provider later

The store talks to payments only through `PaymentProvider` in
`src/payments/provider.ts`. To use a real one (GoPay, Comgate, Stripe, …):

1. Write a class that implements `PaymentProvider` (create a payment, read its
   status, cancel it, read the payment id from a notification call).
2. Pick it in `src/payments/index.ts`.
3. Set `BASE_URL` to the public address, so the provider can call
   `/platba/notifikace` and send customers back.

The store never trusts the browser or the notification body. It always asks the
provider for the status.

## Email

Without settings, the store sends nothing. It writes each email as an `.eml`
file into `outbox/`. To send real email, give the store the SMTP server of your
mail hosting (or of a sending service) in environment variables:

| Variable | Meaning | Default |
|:--|:--|:--|
| `SMTP_HOST` | the mail server, for example `smtp.seznam.cz` | not set: outbox only |
| `SMTP_SECURITY` | `starttls`, `tls`, or `none` (only for `localhost`) | `starttls` |
| `SMTP_PORT` | the port | 587, 465 for `tls`, 25 for `none` |
| `SMTP_USER`, `SMTP_PASSWORD` | the sign-in of the mailbox | no sign-in |
| `SHOP_EMAIL` | the sender address; must be a mailbox the server lets you send from | `obchod@kettlebird.example` |
| `BASE_URL` | its host name is the name the store gives in the SMTP hello | `http://localhost:3000` |

```sh
SMTP_HOST=smtp.example.cz SMTP_USER=obchod@kettlebird.cz SMTP_PASSWORD='…' \
SHOP_EMAIL=obchod@kettlebird.cz BASE_URL=https://kettlebird.cz npm start
```

The first lines in the terminal show which way email goes. With SMTP, an
email that the server refuses (or a server that is down) is not lost: it lands
in `outbox/` with `unsent` in its name, and the error is in the log. Send it
again from any mail program. The store does not try again by itself.

The code: `src/mail/smtp.ts` (the SMTP client, no extra package) and the
`Mailer` interface in `src/mail/mailer.ts`. Emails that go out:

- order confirmation → customer (after payment)
- new order → the shop address (`SHOP_EMAIL`)
- order shipped → customer
- withdrawal received → customer (at once), and a copy to the shop address

## Legal pages

Before the store goes live, fill in *Údaje obchodu* in the back office: the
seller's name, IČO, address, and if the seller pays VAT. Until then, every
back office page shows a red warning, and the store pages show `[chybí …]`
where a fact is missing.

What the store has:

- `/obchodni-podminky`: the terms, with the model withdrawal form at the end.
- `/ochrana-osobnich-udaju`: privacy and cookies. The store sets only the
  cookies it needs, so it asks for no cookie consent.
- `/odstoupeni`: "Odstoupit od smlouvy zde", the online withdrawal form. EU law
  asks for it since 19 June 2026 (Directive 2023/2673). It has two steps, and
  the customer gets a receipt email at once.
- The footer of every store page names the seller and links the three pages.

At checkout the customer must tick the terms box, and the button says
"Objednat s povinností platby". Each order keeps the version of the terms that
its customer accepted. The confirmation email carries the terms as a text
attachment.

A withdrawal needs the number and the email of a paid order, so the form never
sends email to a stranger. The order then shows the withdrawal in red until an
owner marks it as handled. The store does not send money back by itself:
return it through the payment provider or by bank transfer.

Orders that were never paid lose the customer's name, email and address after
1 year. The privacy page promises this.

The texts live in `src/legal.ts`. They are a starting point, not legal advice.
A lawyer must read them before the store goes live. When you change the terms,
set `TERMS_VERSION` in that file to the date the new text applies.

## Backup and restore

Everything is in `data/kettlebird.db`. Two ways to copy it while the store runs:

- Back office → *Účet a záloha* → **Stáhnout zálohu**
- `npm run backup` (or `npm run backup -- /path/to/folder`)

Keep copies off this computer. To restore: stop the store, replace
`data/kettlebird.db` with the backup file, and start the store again.

Do not copy `data/kettlebird.db` with the file manager while the store runs.
The two ways above make a copy that is always consistent.

## Settings

All are optional environment variables.

| Variable | Default | Meaning |
|:--|:--|:--|
| `PORT` | `3000` | Port of the web server |
| `HOST` | `127.0.0.1` | Network interface |
| `BASE_URL` | `http://localhost:PORT` | Address in email links and for the payment return |
| `DATA_DIR` | `data` | Folder of the data file |
| `OUTBOX_DIR` | `outbox` | Folder for outgoing emails |
| `SHOP_EMAIL` | `obchod@kettlebird.example` | Sender of emails, receiver of "new order" emails |
| `UNPAID_ORDER_MINUTES` | `30` | How long an unpaid order holds its stock |

## Development

```sh
npm run dev        # restarts on file change
npm run check      # type check + all tests
```

```
src/
  main.ts            start the server
  app.ts             wire everything together
  config.ts          settings
  db.ts              SQLite, schema migrations, backup
  catalog.ts         products, sizes, photos
  orders.ts          orders, stock hold and release
  services.ts        payment flow, expiry of unpaid orders, emails
  seller.ts          seller details (name, IČO, address) from the back office
  legal.ts           texts of the terms and the privacy page
  withdrawals.ts     withdrawals from a contract (odstoupení od smlouvy)
  format.ts          money (stored as haléře) and dates
  http/              tiny router, HTML templates with escaping
  shop/              store pages and basket
  admin/             back office pages, sign-in, sessions
  payments/          PaymentProvider interface and the fake provider
  mail/              Mailer interface, outbox and SMTP mailers, email texts
public/              CSS and icons
scripts/             seed and backup
test/                unit tests and end-to-end flows over HTTP
```

Money is stored as integer haléře (1 Kč = 100 haléřů). Prices are final prices
for the customer.

## Not built yet

- A lawyer's check of the texts in `src/legal.ts`.
- Invoices and VAT.
- Refunds through the payment provider. Owners return money by hand.
- A real payment provider, hosting, and a domain. Email over SMTP is built, but not yet tried with a real mail server.
