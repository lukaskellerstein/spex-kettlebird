# Kettlebird — our online store

This is the Kettlebird store. Today it shows our teas, teapots and cups on one
page, in Czech, with prices and stock. Customers can put items in a basket and
see the total. It runs on this Mac.

All commands below go into the **Terminal** app, in the folder of this
project.

## 1. What you need

Node 26 or newer. To check it, type:

```
node --version
```

You see a version like `v26.1.0`. If the first number is lower than 26, or
you see `command not found`, install Node from <https://nodejs.org>.

## 2. First time only

Get the parts that the store needs. This needs the internet.

```
npm install
```

## 3. Start the store

```
npm start
```

You see:

```
Kettlebird runs at http://localhost:3000
Press Ctrl+C to stop.
```

Open <http://localhost:3000> in your browser. Keep the Terminal window open
while the store runs.

The first start also creates the folder `data/` with a few sample teas.

## 4. Stop the store

In the Terminal window of the store, press **Ctrl+C**. You see
`Kettlebird stopped.`

## 5. If the port is busy

If you see:

```
Port 3000 is busy. Is the store already running? Stop it, or start it with PORT=3001 npm start.
```

then the store probably runs already, in another Terminal window. Stop it
there. Or start a second store on another port:

```
PORT=3001 npm start
```

## 6. Make a backup

You can do this while the store runs.

```
npm run backup
```

You see something like:

```
Backup saved to /Users/you/kettlebird/data/backups/kettlebird-2026-12-01-1430
Copy this folder to a USB stick or a cloud folder, too.
```

Each backup is a new folder with today's date and time in its name. It holds
the database (`kettlebird.db`) and all photos (`photos/`). A second backup in
the same minute gets `-2` at the end. No backup ever overwrites another.

**Important:** `data/backups/` is on the same disk as the store. If the disk
breaks, the backups are gone too. So copy each backup folder to a USB stick
or a cloud folder.

## 7. Put a backup back

1. Stop the store (Ctrl+C).
2. Open the backup folder, for example
   `data/backups/kettlebird-2026-12-01-1430/`.
3. Copy `kettlebird.db` and the folder `photos/` from it into `data/`.
   Replace the files that are there.
4. Start the store (`npm start`).

## 8. Use a real photo

Each item has a photo in `data/photos/`. The sample items have simple
drawings. To use a real photo:

1. Find the item's name for the file. It is the end of the item's address on
   the page, for example `sencha-kagoshima` in
   `http://localhost:3000/#sencha-kagoshima`. It is also the name of its
   drawing: `data/photos/sencha-kagoshima.jpg`.
2. Save your photo as a JPEG with exactly that name, over the drawing.
3. Reload the page. You do not need to restart the store.

A square photo looks best.

## 9. Where your data lives

Everything that belongs to you is in the folder `data/`:

- `data/kettlebird.db`: the teas, prices and stock
- `data/photos/`: the photos
- `data/backups/`: the backups

Never delete `data/`. An update of the store's code never touches it.

## 10. The basket

- Customers can put teas, teapots and cups in a basket, change the amounts,
  and see the total. The total does not include shipping.
- A customer can never put more pieces of an item in the basket than you
  have in stock. Items out of stock cannot go in.
- The basket lives only in the customer's browser, for 2 hours after their
  last page. The store keeps no baskets, so there is nothing to back up.
- The basket never takes stock away. There is no checkout yet, so customers
  still send their order by email or phone.

## For developers

- `npm test` runs the type check, the unit tests and the browser tests
  (Playwright, Chromium on port 3100). Install the browser once with
  `npx playwright install chromium`.
- `npm run draw-photos` draws the sample photos in `seed/photos/` again,
  after a change to `seed/products.json`.
- `KETTLEBIRD_DATA_DIR=/some/folder npm start` runs the store on another
  data folder. The tests use this, so they never touch `data/`.
- Design: [docs/superpowers/specs/2026-12-01-store-catalog-design.md](docs/superpowers/specs/2026-12-01-store-catalog-design.md)
- Basket design: [docs/superpowers/specs/2026-12-01-basket-design.md](docs/superpowers/specs/2026-12-01-basket-design.md)
