# Kettlebird store

The online shop for Kettlebird: a public store, and a back office for the two owners.
One small program, one data file. No other software to install except Node.js.

## Try it on your computer (2 minutes)

1. Install Node.js 24 or newer from https://nodejs.org
2. In this folder, copy `.env.example` to `.env` and put your own passwords in `ADMIN_USERS`.
3. Run `npm start`
4. Open http://localhost:3000 (the shop) and http://localhost:3000/admin (back office).

Without Stripe keys the shop runs in **test mode**: the payment page has a
"Pretend to pay" button and no real money moves. Emails are printed in the
terminal instead of being sent.

## What you can do in the back office

- **Orders**: new (paid) orders with the address and items. Press *Mark as shipped*
  and the customer gets an email.
- **Teas & products**: add, change text, price, stock and photo; *hide* a product you
  stopped selling (it disappears from the shop, old orders keep working).
- **Sizes**: tick *Sell in three sizes* on a tea. Each of 50 g, 100 g and 250 g has its
  own price and stock. Teapots and cups have no sizes.
- **Settings**: the shipping price (one flat price per order).

## Going live

You need three things. All have a free start and none needs a developer.

1. **A place to run it** — any small server or host that runs Node.js and keeps a disk
   (for the `data/` folder). Set `BASE_URL` to the public https address.
2. **Stripe** (online payments, https://stripe.com): create an account, copy the *secret key*
   into `STRIPE_SECRET_KEY`. In Stripe → Developers → Webhooks add the endpoint
   `https://YOUR-SHOP/webhook/stripe`, event `checkout.session.completed`
   (and `checkout.session.async_payment_succeeded`), and copy its signing secret into
   `STRIPE_WEBHOOK_SECRET`. Customers pay on Stripe's own page; card numbers never touch the shop.
3. **Resend** (emails, https://resend.com): create an account, verify your domain, put the key in
   `RESEND_API_KEY` and a sender in `MAIL_FROM`.

Use a long password for each of you in `ADMIN_USERS`, and serve the shop over https.

## Good to know

- **Stock is reserved when the customer goes to the payment page.** If they walk away, the
  stock comes back after 60 minutes (or at once if they press Cancel).
- **Shipping** is one flat price, default 4.90. Change it in Settings. Everything is shipped
  inside `COUNTRY` only; the checkout says so.
- **Backups**: copy the `data/` folder (database and photos). That is everything.
- **Changing the currency** (`CURRENCY`) only changes the label; set it before your first order.

## For developers

`npm test` runs all tests (Node's built-in runner, no dependencies). Code is in `src/`:
`catalog.js` (products/sizes), `orders.js` (basket, orders, stock), `payments.js`, `mailer.js`,
`auth.js`, `app.js` (routes), `views.js` (pages).
