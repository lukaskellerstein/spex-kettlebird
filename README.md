# Kettlebird — our online store

The store shows our teas, grouped by kind, and our teapots and cups. Each one
has a photo, a short text, a price, and shows if we have it in stock.

Visitors put teas, teapots and cups in a basket. In the basket they change the
amount, take a product out, and see the total. A product that is out of stock
cannot go in.

At the checkout, a visitor gives a name, an email and an address in Czechia,
and makes no account. The store saves the order, with its products, the
shipping charge and the total, and takes the products from the stock. The
visitor then sees a page with the order number. There is no payment yet, and
no confirmation email.

## Shipping charge

Every order pays one flat shipping charge, for the whole order. It is in
`src/config.ts`, as `shippingCents`, in haléře: `9900` is `99 Kč`. To change
it, change that number, and start the store again. Orders that are already
saved keep the charge they had.

The store is one small program and one data file. It runs on this computer.

## Run the store

You need **Node.js 26** (the "LTS" version) once. Get it from
<https://nodejs.org>, and install it like any other app.

1. Open the Terminal app.
2. Go to the store folder: type `cd `, drag the folder into the window, and press Enter.
3. Type `npm start` and press Enter.
4. Open <http://localhost:3000> in your browser.

To stop the store, click the Terminal window and press `Ctrl+C`.

The first start makes the data file and fills it with sample teas.

## Your data

Everything the store knows is in one file: `data/kettlebird.db`. The teas,
their texts, prices, stock, and photos are all in it. So are the orders, with
the names, addresses and emails of your customers.

**Back it up.** While the store runs, or when it is stopped, type:

```sh
npm run backup
```

This saves a copy in the `backups` folder, with the date and time in its name.
Copy that file to a safe place, for example a USB stick or a cloud folder.

**Bring a backup back.** Stop the store. Copy the backup file to
`data/kettlebird.db`, over the old one. Start the store.

**Start again with the sample teas.** Stop the store. Delete
`data/kettlebird.db`. Start the store. This also deletes every order.

## If something goes wrong

| You see | Do this |
|:--|:--|
| `Port 3000 is busy` | The store already runs in another window, or another program uses the port. Close it, or type `PORT=3001 npm start` and open <http://localhost:3001>. |
| `command not found: npm` | Node.js is not installed. Install it (see above), then open a new Terminal window. |
| The page shows "Something went wrong" | Look at the Terminal window. The error is there. |

## For developers

- **Stack:** TypeScript on Node 26, with no runtime dependencies. Node runs the
  `.ts` files as they are (type stripping). The database is SQLite, through
  Node's own `node:sqlite`. Pages are HTML from the server, with no JavaScript
  in the browser.
- **Settings:** environment variables `PORT` (default `3000`), `HOST` (default
  `127.0.0.1`), and `KETTLEBIRD_DB` (default `data/kettlebird.db`, or
  `:memory:`). The store name, the currency and the shipping charge are in
  `src/config.ts`.
- **Country and currency:** the store sells only inside Czechia, in Czech
  crowns (CZK). Prices are whole numbers in haléře: `18900` is `189 Kč`.
- **Schema changes:** add `migrations/NNNN-name.sql` with the next number. The
  store runs new migrations at start, each in a transaction. SQLite's
  `user_version` holds the number of the last one.
- **Sample data:** `seed/catalog.json` and `seed/photos/`. The store loads them
  only when it makes a new database.
- **The basket** lives in the `basket` cookie in the visitor's browser
  (`HttpOnly`, `SameSite=Lax`), so the database holds nothing for a visitor.
  The cookie lasts 2 hours after the last change. A basket cookie that lasts
  longer needs cookie consent in the EU (WP29 Opinion 04/2012). The cookie has only product ids and amounts: `4:2|11:1`. Prices and
  stock come from the database on every request (`priceBasket` in
  `src/basket.ts`). A line never counts more than the stock. A line that went
  out of stock stays, but counts 0. The forms post to `/basket/add`,
  `/basket/update` and `/basket/remove`, and the store refuses a post from
  another site (`Sec-Fetch-Site`, `Origin`).
- **The checkout** is `src/checkout.ts`, with `GET /checkout` and
  `POST /checkout`. The address is a street with a house number, a town, and a
  Czech postal code (5 digits, first digit 1 to 7). The country is fixed. The
  email check is only its form. A basket with a line that is out of stock now,
  or above the stock of now, goes back to `/basket?refused=stock`.
  `placeOrder` checks the stock again, saves the order and takes the stock in
  one transaction, so the last teapot goes to one order only. It also refuses
  a total that is not the one the visitor saw (a price changed in between).
  The form has a random `key`, so a second click gives the same order, not a
  second one. The order page is `/orders/<token>`: a random 22-character link,
  so nobody reads another customer's address from an order number. The orders
  are in the tables `orders` and `order_lines`. A line keeps the product name
  and price of the time of the order. A saved order takes its products from
  the stock before any payment (decided 2026-12-01), so the payment (004) must
  put the stock back for an order that is never paid.

```sh
npm install        # dev tools only: TypeScript, Playwright
npm run dev        # start, and restart on every change
npm run check      # type check
npm test           # unit tests (node:test)
npm run test:e2e   # browser tests (Playwright), on port 4310
npm run verify     # all three
```

| Folder | What is in it |
|:--|:--|
| `src/` | The store: `server.ts` starts it, `app.ts` answers requests, `basket.ts` is the basket, `checkout.ts` is the checkout and the orders, `views/` makes the HTML. |
| `migrations/` | The database schema, one SQL file for each change. |
| `seed/` | The sample products and their photos. |
| `public/` | The stylesheet and the icon. |
| `scripts/` | `backup.ts`. |
| `tests/` | `unit/` for `node:test`, `e2e/` for Playwright. |
