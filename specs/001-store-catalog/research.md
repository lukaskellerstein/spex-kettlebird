# Research: Store catalog

**Feature**: `specs/001-store-catalog/spec.md` | **Date**: 2026-12-01

**Input from the owner**: "One small web app in TypeScript on Node, with SQLite,
because one process and one data file is the least that two people must run
and back up."

Every decision below follows from that sentence. The test for each pick is the
same: does it add a thing that the two owners must install, start, watch, or
back up? If yes, it needs a strong reason.

Facts were checked on 2026-12-01, on the Node.js docs and release pages, and on
the developer machine (Node v26.1.0, SQLite 3.53.0 inside Node).

---

## R1. Runtime: Node.js 26 LTS

**Decision**: Node.js 26, the Active LTS line since October 2026. The store
needs Node 26.0 or newer, and refuses to start on an older Node with a plain
message (see R10).

**Rationale**:

- Node 26 is LTS, with support until April 2029. The owners install it once
  from nodejs.org, with the normal macOS installer.
- Node 26 has the two built-in features this plan needs: TypeScript type
  stripping (R2) and `node:sqlite` (R3). Both run with no warning on the
  developer machine.
- Node 26 is the last release on the old schedule. From Node 27, one major
  release comes each year, and each one becomes LTS. The next LTS line is
  Node 27, in October 2027. Node 26 stays supported until April 2029, so there
  is no hurry to move.

**Alternatives considered**:

- Node 24 (Maintenance LTS): it has both features from 24.15, but it leaves
  maintenance in April 2028. No reason to start on the older line.
- Bun or Deno: both have built-in SQLite and TypeScript. But they are a second
  runtime to learn, and the owners' guide must then explain a less common tool.

## R2. TypeScript with no build step

**Decision**: Node runs the `.ts` files directly (type stripping, stable since
Node 24.12 and 25.2). TypeScript 7 (`tsc --noEmit`) checks the types in
development and in tests only. The code uses erasable syntax only.

**Rationale**:

- No build step means no `dist/` folder, and nothing for the owners to rebuild.
  What is in the repo is what runs.
- `tsconfig.json` sets `erasableSyntaxOnly`, `verbatimModuleSyntax`,
  `allowImportingTsExtensions`, `noEmit`, `strict`, and `module: nodenext`. So
  `tsc` rejects every construct that Node cannot strip.
- Imports name the file with its `.ts` ending, as Node needs.

**Rules for the code that follow from this**:

- No `enum`, no `namespace` with code, no constructor parameter properties.
  Use `as const` objects and unions.
- `--experimental-transform-types` is gone in Node 26. Do not depend on it.

**Alternatives considered**:

- `tsc` build to `dist/`: one more step and one more folder that can go stale.
- `tsx` or another loader: one more dependency for what Node now does alone.

## R3. SQLite access: built-in `node:sqlite`

**Decision**: `DatabaseSync` from `node:sqlite`. It ships with Node 26
(SQLite 3.53.0 on the developer machine). Its stability is "1.2 Release
candidate", and it shows no experimental warning.

**Rationale**:

- Nothing to compile. `better-sqlite3` is a native addon. When a new Node major
  comes out before a matching prebuilt binary, `npm install` falls back to a C++
  build. That needs Xcode tools, which the owners do not have.
- A synchronous API is fine here: one process, under 100 products, one page.
- It has what this plan needs: `exec`, `prepare` with `get`/`all`/`run`, BLOBs
  as `Uint8Array`, and a `backup()` function for later.

**Risks and how the plan handles them**:

- "Release candidate" means a small API change is still possible. All SQL calls
  sit in `src/db/`, so a change touches one folder. The integration tests run
  against the real module, so a change shows up at once.

**Alternatives considered**:

- `better-sqlite3`: the most used, but a native build (see above).
- An ORM (Drizzle, Prisma, Kysely): extra layers and, for Prisma, a separate
  engine. Two tables do not need it.

## R4. Web layer: Hono, server-rendered HTML, no browser JavaScript

**Decision**: `hono` 4.x (4.13.16 or newer) with `@hono/node-server` 2.x. The
server builds the whole page as HTML with the `html` tagged template from
`hono/html`. The page sends no JavaScript to the browser.

**Rationale**:

- Two small packages with no dependencies of their own. Plain JavaScript, so
  `npm ci` needs no compiler.
- This feature needs only 3 routes. But later specs need form parsing,
  cookies, CSRF protection, and login for the back office (002 to 007). Hono
  has all of these built in and kept up to date. Hand-written versions of these
  are where security bugs hide.
- `html` escapes every value by default. The page puts product names and texts
  into HTML, so escaping is the first defense (edge case "Pu'er", "抹茶").
- No browser JavaScript: the page is a list to read. It works on any phone, and
  it is fast.

**Rules that follow from this**:

- Use `html` from `hono/html` only. Do not use `raw()` on product data. Do not
  use `hono/jsx` or the `css` helper: several XSS advisories in 2026 were in
  those helpers, and JSX is not erasable syntax (R2).
- Pin `hono` to 4.13.16 or newer. That release fixes CVE-2026-126359.

**Alternatives considered**:

- Plain `node:http` with no dependencies: enough for this feature, and nothing
  to install. Rejected because later specs would then hand-write cookie,
  form, and CSRF code.
- Fastify or Express 5: larger, with more plugins to pick and keep up to date.
- A front-end framework (React, Astro, Next.js): a build step and a second
  process for a page that is a list.

## R5. All store data in one file

**Decision**: one SQLite file, `data/kettlebird.db`. It holds the products and
their photos. The photos are BLOBs in their own table. The `data` folder holds
nothing else.

**Rationale**:

- FR-020 asks for one place that is a full backup. One file in one folder is
  the smallest such place.
- The photos are small. Under 100 products at up to 2 MB each is under 200 MB,
  and the samples are far smaller. SQLite handles BLOBs of this size well.
- The photo table is separate, so the page query never reads photo bytes.

**SQLite settings**:

- `journal_mode = DELETE` (the SQLite default, set on purpose). When the store
  is stopped, the `.db` file alone is complete. WAL mode would leave
  `-wal` and `-shm` files next to it, and a copy without them can lose data.
- `foreign_keys = ON`, `synchronous = FULL`, and `STRICT` tables, so SQLite
  rejects a wrong type.

**Backup and restore, in the owners' words**:

- Backup: stop the store, then copy the whole `data` folder to a safe place.
- Restore: stop the store, put the copy back as the `data` folder, then start
  the store.
- The step copies the folder, not the file. If a computer crash left a
  `kettlebird.db-journal` file, the copy still has it, and SQLite repairs the
  file on the next start.

**Alternatives considered**:

- Photos as files in `data/photos/`: also one folder, but two kinds of data to
  keep in step. A copy made at the wrong moment can have a photo with no
  product, or the reverse.
- A backup command that runs while the store runs (`node:sqlite` `backup()`):
  a good later step. Not needed now, because the store does not write after the
  first start.

## R6. Schema versions and the first start

**Decision**: the schema version lives in `PRAGMA user_version`. A database
with version 0 is new. On a new database, one transaction creates the tables,
loads the sample products, and sets the version to 1.

**Rationale**:

- One transaction means a first start either ends with a full store or leaves
  nothing. If it fails, the next start tries again.
- The samples load only when the version is 0. So a later start never loads
  them again, even if all products are gone (FR-022).
- A database with a version higher than the code knows makes the store stop
  with a plain message. This protects data that a newer version wrote.

**Alternatives considered**:

- "Load samples when the product table is empty": breaks FR-022 once the back
  office (007) can remove products.
- A migration tool (Knex, umzug): too much for one schema step.

## R7. Sample products: one JSON file and photo files

**Decision**: `samples/products.json` lists the sample products.
`samples/photos/` holds their photos. The store reads and checks every sample
product before it writes anything. It lists every error, not only the first,
and does not start (FR-023). The file format is in
`contracts/sample-products.schema.json`.

**Rationale**:

- JSON is easy to change by hand, and Node reads it with no dependency.
- A hand-written check gives messages in plain words, with the product number
  and name, for example `Sample product 4 ("Sencha"): the price must be more
  than 0 Kč.`
- Tests point the store at their own sample folder (`KETTLEBIRD_SAMPLES`), so
  they can test a missing photo, an empty store, and every error.

**Sample photos**:

- They must be free to use. The plan uses simple images made for this project,
  not photos from the web. `samples/photos/CREDITS.md` says where each image
  comes from.
- JPEG or PNG, about 800 × 600 px, under 200 KB each.
- The owners replace them with real photos when the back office (007) comes.

**Alternatives considered**:

- A validation library (zod, valibot): one more dependency, and its messages
  need rewriting into plain words anyway.
- Sample data in SQL: harder to read and to change for a developer.

## R8. Prices: whole korunas, own formatter

**Decision**: a price is an integer number of korunas (`price_czk`). A small
function writes it: digits in groups of 3, a no-break space (U+00A0) between
groups and before `Kč`. For example `189 Kč` and `1 290 Kč`.

**Rationale**:

- Integers make every later sum exact (basket, 002).
- `Intl.NumberFormat('cs-CZ')` gives the same text today. But its spaces come
  from the ICU data in Node, and that data can change in a Node update. Then
  tests break for no real reason. An own 5-line function is stable.
- A no-break space keeps `1 290 Kč` on one line on a narrow phone.

**Alternatives considered**: storing haléře (price × 100). Not needed, because
the spec says whole korunas. A later change is one migration.

## R9. Alphabetical order

**Decision**: sort in the app with `Intl.Collator('en', { sensitivity: 'base',
numeric: true })`. Equal names keep the order of their id.

**Rationale**: SQLite's default order is by bytes. It puts every capital
letter before every small letter, and it does not know accents. The store
language is English (spec assumptions), so the English collator fits.

## R10. Start and stop for two people who are not developers

**Decision**:

- **Start**: double-click `Start Kettlebird.command` in the store folder. A
  Terminal window opens and says which address to open.
- **Stop**: close that window, or press Control-C in it.
- The `.command` file is a small shell script. It goes to its own folder,
  checks that Node is there, runs `npm ci --omit=dev` once if the packages are
  missing, and then runs `node bin/start.mjs`. If the store cannot start, the
  window stays open until the owner presses Return, so the message stays
  readable.
- `bin/start.mjs` is plain JavaScript. It checks the Node version first and
  gives a plain message if it is too old. Then it changes to the store folder
  and loads `src/main.ts`. A `.ts` file cannot give this message on an old
  Node, because the old Node fails before the first line runs.
- Developers use `npm start`, which runs the same `bin/start.mjs`.

**Rationale**:

- One double-click is one written step (FR-018). No commands to type.
- Closing the window sends SIGHUP. The store handles SIGINT, SIGTERM and
  SIGHUP the same way: stop taking requests, close the database, print "The
  store has stopped."

**Alternatives considered**:

- A background service (launchd, pm2): no window to close, so "stop" becomes a
  command. Harder to see if the store runs. Good for go-live, which is out of
  scope.
- Docker: a second program to install and keep running, for one process.
- A packaged app (Electron, `pkg`, Node single executable): no Node install,
  but a large build step for every change.

## R11. Network address

**Decision**: the store listens on `127.0.0.1`, port `4545`. The messages and
the owners' guide say `http://localhost:4545`. `PORT` and `HOST` change them.

**Rationale**:

- The store runs on the developer machine only (no hosting). `127.0.0.1` means
  no other computer on the network can open it.
- Port 4545 is rarely taken. 3000, 5000, 5173, 8000 and 8080 are often used by
  other tools on a developer machine. Port 5000 and 7000 are also used by
  AirPlay on macOS.
- `PORT` lets parallel worktrees and tests use other ports.

## R12. Messages in plain words

**Decision**: every start-up failure prints one plain message first: what is
wrong, and what to do. A line `Details for a developer:` and the technical error
come after it. The exit code is 1. All messages live in one module,
`src/messages.ts`. The full list is in `contracts/operator.md`.

**Rationale**:

- FR-024 asks for plain words. A developer who helps later still needs the
  stack trace, so it stays, below the plain part.
- One module makes the words easy to review and to test.
- A busy port has a likely cause for the owners: the store already runs in
  another window. The message says that.

## R13. Photos that are missing or broken

**Decision**: the page uses `/photos/{id}` for a product with a photo, and
`/static/placeholder.svg` for a product with no photo. If `/photos/{id}` cannot
give the photo (unknown id, read error), it answers with the placeholder image
instead of an error. Every `img` has the product name as `alt`, fixed `width`
and `height`, and a CSS `aspect-ratio`, so the layout does not move.

**Rationale**:

- FR-013 asks for a placeholder also when a photo "cannot load". Without
  browser JavaScript, the server is the place to swap it.
- Photo types are JPEG, PNG, or WebP, checked by their first bytes, not by the
  file name. SVG is not allowed as a product photo, because an SVG can carry
  script. The placeholder is the store's own file.

## R14. Tests and code checks

**Decision**:

| Check | Tool | Runs |
|:--|:--|:--|
| Unit and integration tests | `node:test` (built in) | `.ts` test files, directly |
| Process tests (start, stop, errors) | `node:test` + `child_process` | the real `bin/start.mjs` |
| Browser tests | `@playwright/test` | Chromium and WebKit, 360 px and 1280 px wide |
| Types | TypeScript 7 `tsc --noEmit` | whole repo |
| Lint and format | `@biomejs/biome` | whole repo |

**Rationale**:

- `node:test` runs TypeScript files with no extra tool.
- Hono's `app.request()` tests the routes without a network port.
- WebKit is the engine of Safari, the browser on the owners' Mac and iPhone.
- Biome does not need the TypeScript API, which TypeScript 7 does not offer
  yet. So typescript-eslint is not an option with TypeScript 7.
- All test tools are dev dependencies. The owners never install them
  (`npm ci --omit=dev`).

**Manual checks**: SC-004 and SC-005 need a person who is not a developer.
`quickstart.md` lists them.

## R15. Security baseline for a read-only page

**Decision**:

- Escape all product data in HTML (R4).
- `secureHeaders` from Hono, with a strict Content Security Policy:
  `default-src 'self'; img-src 'self'; style-src 'self'; object-src 'none';
  base-uri 'none'; frame-ancestors 'none'`. No inline style, no inline script.
- Listen on `127.0.0.1` only (R11).
- No cookies, no forms, no login in this feature (FR-017).
- The error page shows no technical text (FR-016). The details go to the
  Terminal window only.

**Rationale**: this feature only shows data. These rules cost almost nothing
now, and the later specs that take input build on them.

## Open items for later specs

These came up in research. They are not part of this feature.

- A backup command that works while the store runs (`node:sqlite` `backup()`),
  once the store writes orders (003).
- Hosting and HTTPS for go-live.
- Sizes (009) move price and stock into a table with one row for each size.
  The `product` table here keeps price and stock in columns until then.
