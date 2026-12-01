# Kettlebird

The online store of Kettlebird, a small family tea business. Today it shows
the catalog: our teas, grouped by kind, and our teapots and cups. Each product
has a photo, a short text, a price in Czech crowns, and if it is in stock.
Visitors can put products in a basket.

The store runs on this computer. It is one program and one data file.

The commands below are for the Terminal on a Mac. Type each command in the
Terminal, in this folder, and press Enter.

## What you need

- Node.js 26 or newer. Get it from <https://nodejs.org>.
  To see which version you have, run `node --version`.
- This folder.

You do not need to install anything else.

## Start the store

```sh
npm start
```

The store prints:

```text
Kettlebird is open at http://localhost:3000
```

Open <http://localhost:3000> in your browser.

The first time, the store makes its data file and fills it with sample
products. It tells you so.

## Stop the store

Press **Ctrl+C** in the Terminal where the store runs. The store finishes
what it is doing and prints `Kettlebird stopped`.

## The basket

Visitors put teas, teapots and cups in a basket with the "Add to basket"
button. On the basket page they change the amount, take a product out, and see
the total. Shipping is not in the total. There is no order button yet: it
comes with the checkout.

- The basket lives only in the visitor's browser, for 2 hours after the last
  change. You cannot see the baskets, and they are not in the data file.
- A basket does not hold stock. A product in a basket is still for sale to
  everyone. When the stock drops, the basket lowers the amount, or takes the
  product out when the stock is 0, and tells the visitor why.
- A basket never holds more than you have. When a visitor asks for more, the
  basket says how many you have, for example "We have only 5 of Sencha."

The basket is a small cookie in the visitor's browser. The store sets it only
when a visitor uses the basket, and it sets no other cookie. The cookie lasts
2 hours so that it is a strictly needed cookie under the EU rules, and the
store needs no cookie notice for it. Ask a developer before any other cookie is
added: a longer or another cookie needs the visitor's consent first.

## Where the data is

All the store data is in one file: `data/kettlebird.db`. That one file holds
the products, the prices, the stock, the photos and the settings. Baskets are
not in it.

## Make a backup

```sh
npm run backup
```

This makes a copy of the data file in the `backups` folder, with the date
and time in its name, for example `backups/kettlebird-2026-12-01-143005.db`.
It works while the store runs. It never replaces an older backup.

Copy the `backups` folder to a USB stick or to cloud storage now and then.

Do not copy `data/kettlebird.db` yourself while the store runs. If the store
writes at that moment, your copy can be broken. `npm run backup` is always
safe.

## Restore a backup

1. Stop the store with **Ctrl+C**.
2. Make a backup of the data you have now, in case you need it again:
   `npm run backup`
3. Copy the backup you want over the data file. Use the name of your backup:

   ```sh
   cp backups/kettlebird-2026-12-01-143005.db data/kettlebird.db
   ```

4. Start the store: `npm start`

## Start over with the sample products

```sh
npm run reset
```

This first makes a backup, and then puts back the sample products from the
`seed` folder. Everything you changed is replaced. The backup keeps it.

## The port is in use

If the store says `Port 3000 is already in use`, another program uses that
port. Start the store on another port:

```sh
PORT=3001 npm start
```

Then open <http://localhost:3001>.

## Prices

Prices are in whole Czech crowns, for example `189 Kč`. The sample products
are in `seed/catalog.json`.

## Be careful

- Do not copy the data file while the store runs. Use `npm run backup`.
- The command `git clean -fdx` deletes the `data` and `backups` folders,
  so it deletes all store data. Do not run it. If you must, copy the
  `backups` folder somewhere else first.

## For developers

```sh
npm install        # TypeScript, Playwright (only for the checks)
npm run check      # typecheck, unit and integration tests, browser tests
```

- The code runs on Node 26 as it is: no build step, and no runtime
  dependencies.
- Settings: `PORT` (default `3000`), `HOST` (default `127.0.0.1`, so only this
  computer can open the store), and `KETTLEBIRD_DB` (the path of the data
  file, default `data/kettlebird.db`).
- The browser tests start their own store on port 3100. If that port is busy,
  set `E2E_PORT`.
- The specs and the plans for the store are in `openspec/`.
