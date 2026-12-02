# Kettlebird store

An online store for Kettlebird tea: a shop for customers and a back office for the two owners.
It has **no dependencies** (nothing to `npm install`). It needs only [Node.js](https://nodejs.org) 24 or newer.
Data lives in one folder, `data/` (a database file, the photos, and saved emails).

## Try it in two minutes

```
npm run seed                          # a few sample teas (optional)
npm run admin -- add you@example.com  # asks for a password (10+ characters)
npm start
```

Open <http://localhost:3000> for the shop and <http://localhost:3000/admin> for the back office.
Out of the box the shop is in **test mode**: the payment page is a pretend page and no money moves.

## What it does

- **Shop:** teas by kind (green, black, oolong, herbal) plus teapots & cups. Photo, text, price, stock
  ("In stock" / "Only 3 left" / "Sold out"). Basket, checkout without an account (name, address, email),
  online payment, confirmation email. Shipping only inside one country.
- **Sizes:** every tea is sold in 50 g, 100 g and 250 g, each with its own price and stock. Teapots and cups have one price.
- **Back office:** add a tea, change text / price / stock / photo, hide a tea you no longer sell (nothing is deleted, old orders stay correct),
  see new orders (marked "new"), open an order for the address, and press *Mark as shipped*. The customer gets a "shipped" email.
- **Only two admins** can exist, and they can only be created on the command line, never from the website.

## Going live

Put these settings in a file called `.env` next to `package.json` (see `.env.example`).

| Setting | Meaning |
|---|---|
| `BASE_URL` | The public address, e.g. `https://kettlebird.example`. Use https. |
| `SHIP_COUNTRY`, `CURRENCY` | Country we ship to (default Germany) and currency (default EUR). |
| `SHIPPING_FLAT_CENTS`, `FREE_SHIPPING_FROM_CENTS` | Shipping price and the order value from which it is free (default 4.90 and 50.00). |
| `PAYMENT_PROVIDER` | `mock` (test) or `stripe`. |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | From your Stripe account, see below. |
| `SMTP_URL`, `MAIL_FROM`, `OWNER_EMAIL` | Mail account for confirmations; `OWNER_EMAIL` also gets a note for each new order. |

### How online payment works (short version)

We use **Stripe Checkout**. After the customer presses "Continue to payment" they are sent to a page hosted by Stripe,
where they enter their card (or other methods you switch on in Stripe). Card numbers never reach our server.
When the payment succeeds, Stripe tells our shop (a "webhook"), the order turns to *paid*, and the confirmation email goes out.
Stripe keeps a small fee per payment (look at their current price list) and pays the money out to your bank account.

Set-up: create a Stripe account, copy the secret key (`sk_live_...`) into `STRIPE_SECRET_KEY`, and in Stripe's dashboard add a
webhook to `https://YOUR-ADDRESS/webhooks/stripe` for the event `checkout.session.completed`
(and `checkout.session.async_payment_succeeded`); copy its signing secret (`whsec_...`) into `STRIPE_WEBHOOK_SECRET`.
Then set `PAYMENT_PROVIDER=stripe`. Try it first with Stripe's *test* keys and the test card `4242 4242 4242 4242`.
The shop refuses to start if `stripe` is chosen without the keys.

### Shipping price

The default is a flat 4.90 and free from 50.00. It is a guess: look at what your parcel service really charges per
parcel (a tea order is light) and change the two numbers. Weight-based prices are not built in.

### Email

Without `SMTP_URL`, emails are only saved in `data/outbox/` so you can see them. Before going live, get SMTP details from
your mail provider and set e.g. `SMTP_URL=smtps://user:password@smtp.example.com:465`.

### Running it for real

Run `npm start` on any small server (or a cheap VPS) and keep it running with your system's service manager (systemd, pm2, ...).
Put a web server such as Caddy in front of it for https. **Back up the `data/` folder** (copy it while the shop is idle, or use `sqlite3 data/kettlebird.db ".backup copy.db"`).
Stock for an unpaid order is held for 60 minutes (`RESERVATION_MINUTES`), then given back.

## For developers

```
npm test        # end-to-end tests: shop, back office, payment, webhook, stock
```

`src/shop.js` holds the rules, `src/app.js` the routes, `src/views.js` the pages, `src/payment.js` and `src/mail.js` the outside world.
