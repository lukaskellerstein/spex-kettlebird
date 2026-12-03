# Kettlebird store

A small online tea store. Customers browse teas, fill a basket and pay without an account.
You manage products and orders in a back office. No `npm install` needed: it only needs
**Node.js 22.5 or newer** (https://nodejs.org).

## Try it (5 minutes)

```
cp .env.example .env      # then edit .env: set the two admin passwords!
npm run seed -- --demo    # creates the tea kinds and a few sample products
npm start
```

- Shop: http://localhost:3000
- Back office: http://localhost:3000/admin (log in with a name:password from `ADMINS` in `.env`)

Leave out `--demo` to start with an empty shop (the kinds green / black / oolong / herbal / teapots / cups are always created).

## Running the shop

Everything lives in the `data/` folder: the database, your photos, and a copy of every email sent.
**Back up `data/`** (copy the folder) and you have backed up the shop. Keep `npm start` running on a
small server (any VPS, or a service like Fly.io/Railway/Render with a persistent disk) behind HTTPS
(e.g. Caddy or the host's built-in HTTPS), and set `BASE_URL` in `.env` to your real address.

## Back office

- **Orders**: new, paid orders show under "To ship". Open one to see the address, pack it, then press
  *Mark as shipped*; the customer gets an email.
- **Products**: add, edit text/price/stock, upload a photo, or tick *Hide from the shop* to stop selling
  without deleting. Teas have three sizes (50 g / 100 g / 250 g), each with its own price and stock — leave a
  size empty if you don't sell it. Teapots and cups have a single price and stock.

## Payment

How it works: the customer is sent to a payment provider's page, enters card details *there* (your shop never
sees card numbers), and the provider tells the shop it was paid. You then get the money in your bank account
minus a fee (typically around 1.5% + a few cents).

- `PAYMENT_PROVIDER=test` (default): a pretend payment page, for trying things out.
- `PAYMENT_PROVIDER=stripe`: real payments with [Stripe](https://stripe.com). Create an account, copy the
  secret key into `STRIPE_SECRET_KEY`. Also add a webhook in the Stripe dashboard pointing to
  `https://YOUR-SITE/webhooks/stripe` (event `checkout.session.completed`) and put its signing secret in
  `STRIPE_WEBHOOK_SECRET`. Try it first with Stripe's test keys (`sk_test_...`).

Stock is held while a customer pays and returned if they cancel or do not pay within 60 minutes.

## Shipping charge

Set in `.env` (in cents): `SHIPPING_CENTS=590` is charged on every order, and orders from
`FREE_SHIPPING_OVER_CENTS=5000` ship free. We cannot know your carrier's prices — look at what your
post office charges for a small parcel (tea is light) and set the flat rate to roughly that; the free
threshold nudges people to buy a bit more. Change the numbers and restart.

## Email

Out of the box, emails are only saved in `data/outbox/`. To really send them, set `SMTP_URL` to the
account of your email provider, e.g. `smtp://user:password@smtp.example.com:587` (or `smtps://...:465`), and
`MAIL_FROM`. Set `SHOP_OWNER_EMAIL` to also get an email for every new order.

## Tests

`npm test`
