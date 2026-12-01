# Design

## Context

See proposal.md for the motivation, and the specs `store-catalog` and
`app-runtime` for the behavior.

What is there today (checked on 2026-12-01):

- The repo has no app code: no `package.json`, no `src/`. It has `IDEA.md`,
  the OpenSpec setup, and Claude Code worktree hooks. `.gitignore` already
  ignores `node_modules/`, `dist/`, `build/` and `.env` files.
- The machine has Node 26.1.0. Its built-in SQLite is 3.53.0. Node 26 runs a
  `.ts` file directly and opens `node:sqlite` with no flag and no warning.
- Playwright is not in the repo. The machine has Playwright browser downloads
  in the user cache, so the browser download can be skipped if the revision
  matches.
- Work happens in parallel git worktrees, so two dev servers can want the same
  port.

Constraints:

- Two owners with no developer run the store. Each extra thing to install,
  build or update is a thing that can break for them.
- The store is in Czechia. Prices are in Czech crowns (CZK), in whole crowns.
  The page text is English. (Owners, 2026-12-01.)
- Later changes build on this app: basket (002), checkout (003), payment
  (004), back office (006, 007), sizes (009). The data model and the folder
  layout must not block them.

## Goals / Non-Goals

**Goals:**

- Run with Node alone: no build step, no `npm install` to run the store.
- One data file holds everything the store owns, photos included, so a backup
  is one file.
- A data file layout with a version, so later changes can add tables and
  columns safely.
- Server-rendered HTML with no client JavaScript.
- Tests that cover each spec scenario, with a real server and a real browser.

**Non-Goals:**

- No admin pages, no login, no forms. Products change only through the seed
  file and `npm run reset` in this change.
- No image upload, resize or format conversion.
- No HTTPS, no process manager, no service that starts with the computer.
- No translations. The page text is English.

## Decisions

### D1. Node 26 built-ins only, TypeScript run directly

The app uses `node:http`, `node:sqlite` and `node:test`. Node runs the `.ts`
files directly by type stripping, so there is no build step. The app has no
runtime npm dependencies.

- Every owner command goes through `bin/kettlebird.js`, a small launcher in
  plain JavaScript: `npm start` is `node bin/kettlebird.js start`, and
  `backup` and `reset` are the same with another word. The launcher checks
  the Node version first, and then imports the `.ts` code. An old Node cannot
  read a `.ts` file or `node:sqlite` at all, so the check must run before
  any of them (spec: Node version check). The launcher uses only old,
  plain syntax, so an old Node can read it.
- TypeScript is a dev dependency for `tsc --noEmit` only.
- Type stripping supports only erasable syntax. `tsconfig.json` turns on
  `erasableSyntaxOnly`, `verbatimModuleSyntax` and
  `allowImportingTsExtensions`, so `tsc` rejects `enum`, `namespace`,
  parameter properties, and imports without the `.ts` ending.
- The needed Node version is 26. It is in `package.json` `engines`, in
  `.node-version`, and in the start check (spec: Node version check).

Alternatives:

- Hono, Express or Fastify: a router and helpers, but an `npm install` before
  the first start, and updates to follow. The app has 3 routes now. A later
  change can adopt Hono if the routes grow. The data does not change with it.
- Next.js or another full-stack framework: a build step and many dependencies
  for one page.
- `tsx`, `ts-node`, or a compile to `dist/`: an extra tool or an extra step
  that Node 26 makes unneeded.

### D2. SQLite through `node:sqlite`, rollback journal

`DatabaseSync` from `node:sqlite` opens the data file. Every connection sets
`journal_mode = DELETE`, `foreign_keys = ON` and `busy_timeout = 5000`.

- `DELETE` journal mode, not WAL: WAL keeps `-wal` and `-shm` files next to
  the data file. With `DELETE`, a stopped store leaves exactly one file (spec:
  No side files after stop). WAL gives more parallel reads and writes. This
  store does not need them.
- The synchronous API is fine: one process, a small data file, and queries
  that take microseconds.

Alternatives:

- `better-sqlite3`: a native module that must match the Node version. It
  breaks on a Node upgrade without a rebuild.
- PostgreSQL: a second server for the owners to run and back up.
- A JSON file: no safe parallel writes, which orders (003) need.

### D3. Data layout, version 1

```sql
CREATE TABLE kinds (
  code     TEXT PRIMARY KEY,           -- green, black, oolong, herbal, teaware
  label    TEXT NOT NULL,              -- "Green tea" ... "Teapots and cups"
  position INTEGER NOT NULL UNIQUE     -- 1 to 5, the group order
);
CREATE TABLE photos (
  id           INTEGER PRIMARY KEY,
  content_type TEXT NOT NULL,          -- image/svg+xml, image/jpeg, ...
  etag         TEXT NOT NULL,          -- sha256 of data
  data         BLOB NOT NULL
);
CREATE TABLE products (
  id          INTEGER PRIMARY KEY,
  kind        TEXT NOT NULL REFERENCES kinds(code),
  name        TEXT NOT NULL,
  description TEXT NOT NULL,
  price_minor INTEGER NOT NULL CHECK (price_minor >= 0),  -- haléře: 18900 = 189 Kč
  stock       INTEGER NOT NULL CHECK (stock >= 0),
  photo_id    INTEGER REFERENCES photos(id)
);
CREATE TABLE settings (
  key   TEXT PRIMARY KEY,              -- currency = CZK, locale = cs-CZ
  value TEXT NOT NULL
);
```

- Prices are whole numbers of the smallest unit, the haléř (1 Kč = 100
  haléřů). So 189 Kč is `18900`, and it is exact. The payment step (004)
  counts in the smallest unit too.
- The store sells in whole crowns (spec: Price in Czech crowns). The seed
  check accepts only whole crowns. The format step uses
  `Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 0 })`
  with the `cs-CZ` locale and the `CZK` currency from `settings`. On Node
  26.1.0 that gives `189 Kč` and `1 290 Kč`, with no-break spaces. If a price
  has a haléř remainder, the format step throws an error. So a price never
  rounds without a sign.
- Currency and locale stay a store setting. The country is fixed, but the
  setting costs one table, and the code never hard-codes the currency.
- `kinds` is a table, not a `CHECK` list. SQLite cannot change a `CHECK`
  without a table rebuild. A later kind is one `INSERT`. Version 1 of the
  layout inserts the 5 rows. They are not in the seed.
- Photos are BLOBs in the data file, so the backup stays one file when 007
  adds uploads. SQLite reads small BLOBs (under about 100 KB) as fast as
  files.
- Stock is a count. The page shows only "In stock" or "Out of stock" (spec:
  Stock status). The back office (006, 007) changes the count.
- Sizes (009) move price and stock to a new table. That is 009's layout
  step, not this one.

### D4. Layout versions in `PRAGMA user_version`

`src/db/migrations.ts` holds an ordered list of steps. On each start:

1. Read `user_version`.
2. If it is higher than the last step: stop with a message, and do not write
   (spec: Data file version).
3. Run each missing step in its own transaction, and set `user_version` at the
   end of that step.

Alternative: a migration tool such as Knex. It is a dependency for 1 step.

### D5. Seed file and first start

`seed/catalog.json` and `seed/photos/` hold the sample data:

```json
{
  "store": { "currency": "CZK", "locale": "cs-CZ" },
  "products": [
    { "kind": "green", "name": "Sencha", "text": "A fresh, grassy green tea from Japan.",
      "price": "189", "stock": 12, "photo": "sencha.svg" }
  ]
}
```

- `price` is a string of whole crowns, such as `"189"`. The loader turns it
  into `18900` with a text check (digits only), not with a float, so no
  rounding can happen. It rejects `"189.50"` and `"189,50"`.
- The loader checks every product before it writes anything. The error names
  the product and the field (spec: Bad seed file stops the first start).
- First start: the store builds the new data file at a temporary path next to
  the real one (`kettlebird.db.creating`). It runs the layout steps, loads the
  seed, closes the file, and then renames it to the real path. If any step
  fails, it deletes the temporary file. So a failed first start leaves no data
  file.
- `npm run reset`: first a backup (D7). Then, in one transaction on the live
  file, it deletes products, photos and settings and loads the seed. This also
  works while the store runs.
- Sample photos: simple SVG drawings, one for each product, made for this
  repo. They are small, and have no license questions. Real photos come with
  the back office (007).
- The sample has at least 2 products in each of the 5 groups, and at least 2
  products with a stock of 0.
- The env setting `KETTLEBIRD_SEED_DIR` changes the seed folder, and
  `KETTLEBIRD_BACKUP_DIR` changes the backup folder (default `backups/`). Both
  are for tests only, so that a test never writes into the repo, and the owner
  guide does not list them.

### D6. HTTP server and pages

`src/server.ts` starts a `node:http` server with a small route table:

| Route | Answer |
|:--|:--|
| `GET /` | the catalog page |
| `GET /photos/:id` | the photo bytes from the data file |
| `GET /static/*` | files from `public/`: `styles.css`, `placeholder.svg` |
| anything else | 404 page with a link to `/` |

- Only `GET` and `HEAD`. Other methods get 405.
- The static handler resolves the path inside `public/` and refuses anything
  outside it.
- Each request reads from the data file, so the page shows the current data
  (spec: Catalog shows the current data).
- HTML responses send
  `Content-Security-Policy: default-src 'none'; style-src 'self'; img-src 'self'; frame-ancestors 'none'; base-uri 'none'`
  and `X-Content-Type-Options: nosniff`. No script can run, and the page loads
  nothing from another host (spec: Catalog works with no internet
  connection).
- Photo responses send `ETag`, `Cache-Control: no-cache`, and
  `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox`.
  So an SVG that someone opens directly cannot run a script.
- A `try`/`catch` around each request sends a short 500 page and writes the
  error to the console (spec: Errors do not show internal details).
- Listen on `HOST` (default `127.0.0.1`) and `PORT` (default `3000`). On
  `EADDRINUSE`, print the port and the `PORT` hint, and exit 1.
- On `SIGINT` and `SIGTERM`: `server.close()`, close idle connections, wait at
  most 5 seconds for open requests, close the data file, print
  `Kettlebird stopped`, and exit 0.

### D7. Backup and reset scripts

- `src/commands/backup.ts` runs `VACUUM INTO '<path>'` on the data file. The copy
  is a consistent snapshot, also while the store writes, and it is one file
  with no journal. The name is `backups/kettlebird-YYYY-MM-DD-HHMMSS.db` in
  local time. If that name exists, it adds `-2`, `-3` and so on.
- If there is no data file, the script says so and tells the owner to start
  the store once.
- Restore is by hand, in the owner guide: stop the store, copy the backup to
  `data/kettlebird.db`, start the store.

Alternative: copy the file with `cp`. A copy during a write can be broken.

### D8. HTML and styles

- `src/html.ts` has a tagged template `html` that escapes every value, unless
  the value is the result of another `html` call. Product text goes in only
  through it (spec: Product text shows as plain text).
- No client JavaScript. No web fonts. The page uses the system fonts, so it
  works offline.
- Each group is a `<section>` with an `<h2>`. Each product is an `<article>`
  with the name in an `<h3>`. Playwright finds them by role and name.
- The product list is a CSS grid with
  `repeat(auto-fill, minmax(min(100%, 16rem), 1fr))`. That gives one column at
  360 px and more on a wide screen, with no sideways scrolling.
- Photos have `width`, `height`, `alt` and `loading="lazy"`, and
  `object-fit: cover` in a fixed aspect ratio.
- "Out of stock" is a text label. The card of that product also gets a dimmed
  photo, but the text alone carries the meaning.

### D9. Folder layout

```text
package.json          scripts, engines, dev dependencies, "type": "module"
tsconfig.json         noEmit, strict, erasableSyntaxOnly
.node-version         26
bin/kettlebird.js     plain-JS launcher: Node check, then start, backup or reset
src/server.ts         start: open data, listen, stop
src/config.ts         PORT, HOST, KETTLEBIRD_DB, KETTLEBIRD_SEED_DIR,
                      KETTLEBIRD_BACKUP_DIR
                      (default paths from the repo folder, not the cwd)
src/db/open.ts        open the data file, pragmas, first start
src/db/migrations.ts  layout steps
src/seed.ts           read, check and load the seed
src/catalog.ts        read products, group, sort
src/money.ts          parse a price text, format a price
src/html.ts           escaping template
src/pages/            catalog, 404, 500 pages
src/routes.ts         route table, static files, photos
src/commands/         backup.ts, reset.ts
public/               styles.css, placeholder.svg
seed/                 catalog.json, photos/
tests/unit/           node:test, no server
tests/integration/    node:test, a real server on a free port, temp data file
tests/e2e/            Playwright, Chromium
tests/fixtures/seed/  a test seed: markup text, no photo, empty oolong group
README.md             the owner guide
```

### D10. Tests

- `npm test`: `node --test` over `tests/unit` and `tests/integration`.
  Integration tests start the server on port 0 with a data file in the
  system temp folder, so they never clash with a running store.
- `npm run test:e2e`: Playwright with Chromium. The web server runs on
  `E2E_PORT` (default 3100) with a fresh temp data file and the test seed.
- `npm run check`: `typecheck`, then `test`, then `test:e2e`.
- Each spec scenario maps to one test. The task list names the file.

## Risks / Trade-offs

- `node:sqlite` is not marked fully stable yet, and its API can change in a
  later Node major. → Pin Node 26 in `engines` and `.node-version`. Keep all
  calls to it in `src/db/`. The tests catch a change.
- Type stripping does not support all of TypeScript. → `tsc` with
  `erasableSyntaxOnly` fails on the parts it does not support.
- The synchronous SQLite calls block the server while they run. → Fine at
  this size. When 007 adds uploads, it must cap the photo size.
- SVG photos come from the store's own address. → The photo responses send a
  sandbox CSP. When 007 adds uploads, it must accept only JPEG, PNG and WebP.
- The `DELETE` journal is slower than WAL with many writers. → Two owners and
  a few visitors are far below that limit. A later change can switch to WAL
  and add a checkpoint before backup.
- An owner copies the data file while the store runs, and the copy is
  broken. → The owner guide says to use `npm run backup`, and says why.
- `data/` sits inside the repo folder, so `git clean -fdx` deletes it. → The
  owner guide warns about this. `KETTLEBIRD_DB` can move the file.
- Whole crowns only: a price such as 189,50 Kč cannot be entered. → Czech
  shops price in whole crowns. The data already counts in haléře, so a later
  change can drop the rule with no data change. The back office (006, 007)
  must use the same whole-crown check as the seed.
- The `Intl` format for `cs-CZ` comes from the ICU data in Node. A Node
  upgrade can change it, for example the kind of space. → The tests compare
  the exact text, so a change shows up as a failed test.

## Migration Plan

None. This is the first change, and there is no data yet. To undo it, remove
the new files. To start over with the data, delete `data/kettlebird.db`.
