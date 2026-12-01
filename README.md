# Kettlebird store

Our online tea store. Today it shows our teas, teapots and cups, with a photo,
a short text, a price in Kč, and whether we have it in stock.

Customers can put teas, teapots and cups in a **basket**: they add a product
from its card, change the amount or take it out on the basket page, and see
the total (shipping comes later, at checkout). A customer can never put more in
the basket than we have in stock, and sold-out products cannot be added. The
basket is kept in the customer's own web browser (a cookie), not in our data
file, and it holds only which products and how many; prices, names and stock
always come fresh from our data, so a price change shows up in every basket.
No account is needed.

The whole store is one small program and one data file. You do not need any
other server or database.

## What you need (once)

1. **Node.js, version 24 or newer.** Download the "LTS" installer from
   <https://nodejs.org> and run it. To check it worked, open the Terminal app
   and type:

   ```
   node --version
   ```

   It should print `v24` or a higher number.

2. **This folder** on your computer.

## Install (once, and after each update of this folder)

Open the Terminal app, go into this folder, and type:

```
npm install
```

## Start the store

In the Terminal, inside this folder, type:

```
npm start
```

You will see a line that starts with
`Kettlebird store is running at http://localhost:3000`.
Open that address in your web browser: <http://localhost:3000>

If you also see an `ExperimentalWarning` about SQLite, that is harmless; the
store works normally.

The first time you start the store, it creates the data file
`data/kettlebird.db` and fills it with our sample products. Later starts keep
the data as it is; nothing is added twice.

**If you see "Port 3000 is already in use":** another program uses that
port. Close it, or start the store on another port:

```
PORT=3001 npm start
```

and open <http://localhost:3001> instead.

## Stop the store

Click the Terminal window where the store runs and press **Ctrl+C**.

## Back up

All the store's data is in **one file**: `data/kettlebird.db`.

To make a backup, stop the store, then copy that file somewhere safe (a USB
stick, or cloud storage), for example as `kettlebird-2026-12-01.db`.

To restore a backup, stop the store, copy your backup file back to
`data/kettlebird.db`, and start the store again.

## Start again from the sample products

Stop the store, delete the file `data/kettlebird.db`, and start the store. It
creates a fresh file with the sample products from `seed/products.json`.
**This removes all your changes**, so make a backup first.

## For developers

- Runs TypeScript directly with Node's type stripping (`node src/server.ts`);
  no build step and no runtime dependencies. Data is in SQLite via `node:sqlite`.
- Settings: `PORT` (default `3000`), `DB_PATH` (default `data/kettlebird.db`).
- Prices are stored as whole haléře (`price_halere`, 45000 = 450 Kč).
- Checks: `npm run typecheck`, `npm test` (unit), `npm run test:e2e` (Playwright).
