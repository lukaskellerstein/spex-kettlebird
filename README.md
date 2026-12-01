# Kettlebird — our online store

The store shows our teas, and our teapots and cups, grouped by kind. Each item
has a photo, a short text, a price, and if we have it in stock.

Visitors put items in a basket, change the amounts, and see the total. An item
that is out of stock cannot go in. The basket stays in the visitor's browser
for 2 hours after the last change. We do not see it, and it is not in the data
file.

The 2 hours are on purpose. EU rules let a basket cookie skip the cookie
consent step only if it lasts no more than a couple of hours. The store has no
consent step. Do not make it longer before the store has one.

At the checkout, the visitor gives a name, an email, and an address in
Czechia. They make no account. The store saves the order with its items, the
shipping and the total, takes the items off the stock, and empties the basket.
The visitor then sees the order on its own page. Only that page's link opens
it.

If an item in the basket is out of stock now, or we have fewer than the
visitor wants, the checkout does not take the order. The visitor goes back to
the basket, which says what to change.

Shipping is one charge for each order, whatever is in it: 99 Kč for now. That
amount is a placeholder until you settle it. Your developer changes it in one
place, and orders that are already saved keep their charge.

Not ready yet: payment, the confirmation email, and a page where you see the
orders. The orders are in the data file, but you cannot see them in the store.
Do not open the store to customers before these are done.

The store is one small program and one data file. Nothing else needs to run.

## What you need

- **Node.js 26 or newer.** Get the "LTS" version from <https://nodejs.org>.
  To check what you have, type `node --version` in Terminal.
- **This folder** on your computer.

You do not need to install anything else to run the store.

## Start the store

1. Open Terminal in this folder.
2. Type `npm start` and press Enter.
3. Open <http://localhost:3000> in your browser.

The first time, the store makes a new data file and fills it with sample teas.

## Stop the store

In the Terminal window where the store runs, press `Ctrl` + `C`.

## Your data

Everything the store knows is in one file: `data/kettlebird.db`.
Do not open it or change it by hand.

## Make a backup

Make a backup before every change to the store, and once a week.

```sh
npm run backup
```

This puts a copy into the `backups/` folder, with the date and time in the
name. It is safe to do while the store runs.

A backup on the same computer does not help if the computer breaks. To put
the copy somewhere else, for example on a USB stick, give the folder:

```sh
npm run backup -- /Volumes/USB-STICK/kettlebird
```

## Go back to a backup

1. Stop the store.
2. Copy the backup file over `data/kettlebird.db`.
3. Start the store.

## Start over with the sample teas

1. Stop the store.
2. Rename `data/kettlebird.db`, for example to `data/old-kettlebird.db`.
3. Start the store. It makes a new data file with the sample teas.

## If something goes wrong

- **"Port 3000 is in use"**: the store already runs in another Terminal
  window, or another program uses that port. Stop the other one, or start the
  store on another port: `PORT=3001 npm start`.
- **"node: command not found"**: Node.js is not installed. See "What you
  need".
- **Any other error**: make a copy of the whole Terminal text, and send it to
  your developer.

## For developers

```sh
npm install        # TypeScript and Playwright, for the checks only
npm run dev        # start, and restart on every change
npm run check      # type check, unit tests, browser tests
```

- `src/server.ts` starts the store. `src/app.ts` answers the requests.
- `src/db.ts` holds the schema. Add a new step to `MIGRATIONS`. Never change
  a step that has shipped.
- `src/basket.ts` is the basket. It lives in a cookie with product ids and
  amounts only; prices and stock always come from the database. The forms
  post to `/basket/add`, `/basket/set` and `/basket/remove`.
- `src/orders.ts` is the checkout. `readCustomer` checks the form (Czech
  postal code, email form only). `placeOrder` prices the basket again and, in
  one transaction, saves `orders` and `order_lines` and takes the stock. It
  saves nothing if a line is short of stock, or if the total is not the one
  the visitor saw (the form sends it back as `total`). An order line keeps the
  name and the price of its day.
- `GET /checkout` shows the form, and `POST /checkout` places the order. A
  basket that is empty or short of stock goes back to `/basket`. A placed
  order goes to `/order/<token>`: 16 random bytes, so nobody can guess the
  page of another order. No new cookie.
- The shipping charge is `shipping.flatCents` in `src/config.ts`.
- `seed/catalog.json` is the sample catalog for a new data file. The photos
  are in `public/photos/`.
- Prices are in Czech koruna, stored as whole haléř: 18900 is 189 Kč. The
  currency and the number format are set in `src/config.ts`.
- Environment: `PORT` (3000), `HOST` (127.0.0.1), `KETTLEBIRD_DB`
  (`data/kettlebird.db`, or `:memory:` for a throwaway store).
- Node 26 runs the `.ts` files directly, and has SQLite built in. So the store
  has no runtime packages.
