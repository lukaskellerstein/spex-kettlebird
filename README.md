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
- `seed/catalog.json` is the sample catalog for a new data file. The photos
  are in `public/photos/`.
- Prices are in Czech koruna, stored as whole haléř: 18900 is 189 Kč. The
  currency and the number format are set in `src/config.ts`.
- Environment: `PORT` (3000), `HOST` (127.0.0.1), `KETTLEBIRD_DB`
  (`data/kettlebird.db`, or `:memory:` for a throwaway store).
- Node 26 runs the `.ts` files directly, and has SQLite built in. So the store
  has no runtime packages.
