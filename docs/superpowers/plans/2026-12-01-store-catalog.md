# 001 Store Catalog Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One Czech page that shows every Kettlebird item in five groups, with photo, text, CZK price and stock, plus the commands that let two owners start, stop and back up the store.

**Architecture:** A Hono app on Node 26, run straight from `.ts` files by Node's type stripping, with no build step. Data lives in one `node:sqlite` file under `data/`, with `PRAGMA user_version` migrations. The page is HTML and CSS rendered on the server with Hono's escaping `html` template. There is no client-side JavaScript.

**Tech Stack:** Node 26, TypeScript 7.0 (type check only), `hono` 4.13, `@hono/node-server` 2.1, `node:sqlite`, `node:test`, Playwright 1.65 (Chromium).

**Spec:** `docs/superpowers/specs/2026-12-01-store-catalog-design.md`

## Global Constraints

- `package.json` has `"engines": { "node": ">=26" }` and `"type": "module"`.
- Only erasable TypeScript: no `enum`, no `namespace`, no parameter properties, no JSX. Relative imports end in `.ts`.
- `tsconfig.json` turns on `erasableSyntaxOnly`, `allowImportingTsExtensions`, `verbatimModuleSyntax`, `strict` and `noEmit`.
- Runtime packages: only `hono` (4.13.x) and `@hono/node-server` (2.1.x). Dev packages: `typescript` (7.0.x), `@types/node` (26.x), `@playwright/test` (1.65.x).
- The words that customers see are Czech, and the page has `<html lang="cs">`. Code, comments, tests, the README and command output are in English.
- No client-side JavaScript. No build step.
- The server listens on `127.0.0.1:3000` by default.
- The owners' data lives only in `data/`, which is gitignored. Tests never touch the real `data/`. They use temporary folders and port 3100.
- Prices are integers in haléře. Only `formatPrice` turns them into text.
- **Do not commit.** The owner commits (owner's rule). At the end of each task, `git status --short` must list only the files of that task.

## Review Focus

1. **The store starts twice, so port 3000 is busy.** The second start prints `Port 3000 is busy. Is the store already running? Stop it, or start it with PORT=3001 npm start.` and exits with code 1, with no stack trace. Test: Task 6.
2. **`npm run backup` runs before the store ever started.** There is no data file. The command prints a plain message, exits with code 1, and leaves no empty backup folder. Test: Task 7.
3. **Two backups run in the same minute.** The second one goes to `…-HHMM-2`. It never overwrites the first. Test: Task 7.
4. **The seed is broken on the first start** (bad JSON, or a row that breaks a `CHECK`). The start fails with a message that names the seed file, and no half-made `kettlebird.db` stays behind. So the next start seeds again. Test: Task 4.
5. **The data file comes from newer code** (`user_version` is higher than the code knows, for example after a checkout of an older branch). The store refuses to start with a plain message and does not change the file. Test: Task 2.

---

## File map

| File | Responsibility | Task |
|:--|:--|:--|
| `package.json`, `tsconfig.json`, `.gitignore` | project setup | 1 |
| `src/money.ts` | `formatPrice` | 1 |
| `src/db.ts` | open a database, migrations | 2 |
| `src/catalog.ts` | kinds, product type, read and insert products, grouping | 3 |
| `seed/products.json`, `seed/photos/*.jpg`, `scripts/draw-sample-photos.ts` | sample data and drawings | 4 |
| `src/seed.ts`, `src/store.ts` | read the seed, open the data folder, seed a new file | 4 |
| `src/views/*.ts`, `src/app.ts`, `public/styles.css` | the page, the 404 page, routes | 5 |
| `src/config.ts`, `src/server.ts`, `playwright.config.ts`, `tests/e2e/catalog.spec.ts` | start and stop, browser tests | 6 |
| `src/backup.ts`, `src/backup-command.ts`, `README.md` | backup, owner docs | 7 |

Unit tests live in `tests/unit/<module>.test.ts`. They use `node:test` and `node:assert/strict`, and `mkdtempSync(join(tmpdir(), 'kettlebird-'))` for temporary folders.

---

### Task 1: Project setup and price format

**Files:**
- Create: `package.json`, `tsconfig.json`, `src/money.ts`, `tests/unit/money.test.ts`
- Modify: `.gitignore` (add `data/`, `test-results/`, `playwright-report/`)

**Interfaces:**
- Produces: `formatPrice(halere: number): string` in `src/money.ts`.
- Produces: the npm scripts `typecheck` (`tsc`) and `test:unit` (`node --test "tests/unit/**/*.test.ts"`). For now, `test` runs `npm run typecheck && npm run test:unit`. Task 6 adds `test:e2e`.

- [ ] **Step 1: Create `package.json` and `tsconfig.json`, then install**

`package.json`: `"name": "kettlebird"`, `"private": true`, plus the engines, type and scripts above.
`tsconfig.json`: `target` and `module`/`moduleResolution` `esnext`/`nodenext`/`nodenext`, `"types": ["node"]`, `"skipLibCheck": true`, plus the 5 flags from Global Constraints. `include`: `["src", "tests", "scripts", "playwright.config.ts"]`.

Run: `npm install hono@~4.13 @hono/node-server@~2.1 && npm install -D typescript@~7.0 @types/node@26 @playwright/test@~1.65`
Expected: `package-lock.json` is created, with 0 vulnerabilities.

- [ ] **Step 2: Write the failing test `tests/unit/money.test.ts`**

```ts
const NBSP = ' ';
test('whole crowns show no decimals', () => {
  assert.equal(formatPrice(22000), `220${NBSP}Kč`);
  assert.equal(formatPrice(129000), `1${NBSP}290${NBSP}Kč`);
});
test('other prices show two decimals', () => {
  assert.equal(formatPrice(21950), `219,50${NBSP}Kč`);
});
test('rejects a price that is not a whole number of haléře', () => {
  assert.throws(() => formatPrice(10.5), RangeError);
});
```

- [ ] **Step 3: Run it to see it fail**

Run: `npm run test:unit`
Expected: FAIL, because `src/money.ts` does not exist.

- [ ] **Step 4: Implement `formatPrice(halere: number): string`**

Use one module-level `Intl.NumberFormat('cs-CZ', { style: 'currency', currency: 'CZK', trailingZeroDisplay: 'stripIfInteger' })` on `halere / 100`. Throw `RangeError` when `!Number.isInteger(halere)`.

- [ ] **Step 5: Run the checks**

Run: `npm test`
Expected: `tsc` prints nothing, and 3 tests pass.

---

### Task 2: Database and migrations

**Files:**
- Create: `src/db.ts`, `tests/unit/db.test.ts`

**Interfaces:**
- Produces: in `src/db.ts`:
  - `openDatabase(path: string): DatabaseSync`. It opens the file (or `':memory:'`) and runs `PRAGMA foreign_keys = ON`.
  - `migrate(db: DatabaseSync): void`
  - `schemaVersion(db: DatabaseSync): number`
  - `MIGRATIONS: readonly string[]`

- [ ] **Step 1: Write the failing tests `tests/unit/db.test.ts`**

- `migrate brings a new database to the latest version`: after `migrate`, `schemaVersion(db) === MIGRATIONS.length`, and the table `products` exists.
- `migrate twice changes nothing`: a second `migrate` does not throw, and the version is the same.
- `refuses a database from newer code`: set `PRAGMA user_version = 99`. Then `migrate` throws an error whose message contains `newer version of the store`, and `schemaVersion` is still 99.
- `CHECK rules refuse bad rows`: each of these inserts throws:
  - `kind = 'green'` with `pack_grams` NULL
  - `kind = 'teaware'` with `pack_grams = 100`
  - `stock = -1`
  - `price_halere = 0`
  - `kind = 'white'`
  - `slug = 'Sencha Kagoshima'`
  - `price_halere = 220.5` (the table is STRICT)
- A valid tea row and a valid teaware row insert without error.

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/unit/db.test.ts`
Expected: FAIL, because `src/db.ts` does not exist.

- [ ] **Step 3: Implement `src/db.ts`**

Migration 1 is exactly this SQL. The `IS NOT NULL` matters: SQLite lets a `CHECK` pass when its result is NULL.

```sql
CREATE TABLE products (
  id           INTEGER PRIMARY KEY,
  slug         TEXT    NOT NULL UNIQUE CHECK (slug <> '' AND slug NOT GLOB '*[^a-z0-9-]*'),
  kind         TEXT    NOT NULL CHECK (kind IN ('green', 'black', 'oolong', 'herbal', 'teaware')),
  name         TEXT    NOT NULL CHECK (name <> ''),
  description  TEXT    NOT NULL,
  price_halere INTEGER NOT NULL CHECK (price_halere > 0),
  pack_grams   INTEGER CHECK (
                 (kind =  'teaware' AND pack_grams IS NULL) OR
                 (kind <> 'teaware' AND pack_grams IS NOT NULL AND pack_grams > 0)),
  stock        INTEGER NOT NULL DEFAULT 0 CHECK (stock >= 0)
) STRICT;
```

`migrate` works like this:
- It reads `user_version`. If the version is higher than `MIGRATIONS.length`, it throws `The data file is from a newer version of the store (schema ${v}). This code knows schema ${MIGRATIONS.length}. Update the code, or restore an older backup.`
- It runs each missing migration in its own `BEGIN` / `COMMIT`, together with `PRAGMA user_version = n`, and does `ROLLBACK` on error.

- [ ] **Step 4: Run the checks**

Run: `npm test`
Expected: all tests pass.

---

### Task 3: Catalog — kinds, products and grouping

**Files:**
- Create: `src/catalog.ts`, `tests/unit/catalog.test.ts`

**Interfaces:**
- Consumes: `openDatabase`, `migrate` (Task 2).
- Produces: in `src/catalog.ts`:

```ts
export type Kind = 'green' | 'black' | 'oolong' | 'herbal' | 'teaware';
export interface KindInfo { kind: Kind; heading: string; menuLabel: string; anchor: string }
export const KINDS: readonly KindInfo[]; // in page order, values below
export interface Product {
  id: number; slug: string; kind: Kind; name: string; description: string;
  priceHalere: number; packGrams: number | null; stock: number;
}
export type NewProduct = Omit<Product, 'id'>;
export interface CatalogGroup { info: KindInfo; products: Product[] }
export function listProducts(db: DatabaseSync): Product[];
export function insertProducts(db: DatabaseSync, items: readonly NewProduct[]): void; // one transaction
export function groupCatalog(products: readonly Product[]): CatalogGroup[];
```

`KINDS`, in this order:

| kind | heading | menuLabel | anchor |
|:--|:--|:--|:--|
| `green` | `Zelené čaje` | `Zelené` | `zelene` |
| `black` | `Černé čaje` | `Černé` | `cerne` |
| `oolong` | `Oolongy` | `Oolongy` | `oolongy` |
| `herbal` | `Bylinné čaje` | `Bylinné` | `bylinne` |
| `teaware` | `Konvice a šálky` | `Konvice a šálky` | `konvice-a-salky` |

- [ ] **Step 1: Write the failing tests `tests/unit/catalog.test.ts`**

- `groupCatalog keeps the page order`: products of all 5 kinds, given in reverse order. The `info.kind` of the groups is `['green', 'black', 'oolong', 'herbal', 'teaware']`.
- `groupCatalog leaves out empty groups`: only `green` and `teaware` products give exactly 2 groups.
- `groupCatalog sorts names in Czech order`: green products named `Chai`, `Hojicha`, `Cejlon`, `Čajová směs` come out as `['Cejlon', 'Čajová směs', 'Hojicha', 'Chai']`.
- `groupCatalog of nothing is empty`: `[]` gives `[]`.
- `insertProducts and listProducts round-trip`: insert 2 items into a migrated `:memory:` database. `listProducts` returns them with camelCase fields, a numeric `id`, and `packGrams: null` for teaware.
- `insertProducts is all or nothing`: one valid item and one with `stock: -1` → the call throws, and `listProducts` returns `[]`.

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/unit/catalog.test.ts`
Expected: FAIL, because `src/catalog.ts` does not exist.

- [ ] **Step 3: Implement `src/catalog.ts`**

`groupCatalog` sorts with one module-level `new Intl.Collator('cs')`. `listProducts` maps snake_case columns to the `Product` fields.

- [ ] **Step 4: Run the checks**

Run: `npm test`
Expected: all tests pass.

---

### Task 4: Sample data, drawings, and opening the data folder

**Files:**
- Create: `seed/products.json`, `scripts/draw-sample-photos.ts`, `seed/photos/<slug>.jpg` (13 files)
- Create: `src/seed.ts`, `src/store.ts`, `tests/unit/seed.test.ts`, `tests/unit/store.test.ts`
- Modify: `package.json` (add the script `"draw-photos": "node scripts/draw-sample-photos.ts"`)

**Interfaces:**
- Consumes: `openDatabase`, `migrate`, `insertProducts`, `NewProduct`.
- Produces:
  - `src/seed.ts`:
    - `readSeed(file: string): NewProduct[]`. It throws if the JSON does not parse, or if it is not an array.
    - `copySeedPhotos(fromDir: string, toDir: string): void`. It creates `toDir` and never overwrites a file there.
  - `src/store.ts`:
    - `DB_FILE_NAME = 'kettlebird.db'`
    - `interface Store { db: DatabaseSync; dataDir: string; photosDir: string; close(): void }`
    - `openStore(paths: { dataDir: string; seedDir: string }): Store`

- [ ] **Step 1: Write `seed/products.json`**

It holds an array of `NewProduct`. Use exactly these 13 items. Write a Czech `description` of 1 or 2 short sentences for each. The first two descriptions are fixed, because the browser tests check them.

| slug | kind | name | packGrams | priceHalere | stock | description |
|:--|:--|:--|--:|--:|--:|:--|
| `sencha-kagoshima` | green | Sencha Kagoshima | 100 | 22000 | 12 | `Svěží a travnatá, z jihu Japonska.` |
| `gyokuro` | green | Gyokuro | 50 | 39000 | 0 | `Sladká, stíněná před sklizní.` |
| `gunpowder` | green | Gunpowder | 100 | 15000 | 20 | |
| `assam-mangalam` | black | Assam Mangalam | 100 | 18000 | 15 | |
| `darjeeling-first-flush` | black | Darjeeling First Flush | 50 | 29000 | 6 | |
| `earl-grey` | black | Earl Grey | 100 | 16000 | 25 | |
| `tie-guan-yin` | oolong | Tie Guan Yin | 50 | 26000 | 8 | |
| `dong-ding` | oolong | Dong Ding | 50 | 28000 | 0 | |
| `mata-peprna` | herbal | Máta peprná | 50 | 9000 | 30 | |
| `rooibos` | herbal | Rooibos | 100 | 12000 | 18 | |
| `hermanek` | herbal | Heřmánek | 50 | 8000 | 10 | |
| `litinova-konvice` | teaware | Litinová konvice 0,8 l | null | 129000 | 3 | |
| `porcelanovy-salek` | teaware | Porcelánový šálek 0,2 l | null | 29000 | 12 | |

- [ ] **Step 2: Write `scripts/draw-sample-photos.ts`, and run it once**

This is a dev-only script. It reads `seed/products.json`. For each item, it builds an SVG:
- for a tea: a leaf in one color for each kind
- for teaware: the outline of a teapot when the slug contains `konvice`, otherwise a cup

It renders the SVG in Playwright Chromium on a 600 × 600 page. Then it saves `seed/photos/<slug>.jpg` with `page.screenshot({ type: 'jpeg', quality: 80 })`. The shapes and colors are your call.

Run: `npm run draw-photos`
Expected: 13 files in `seed/photos/`, each one less than 50 KB. Look at 2 of them with an image viewer.

- [ ] **Step 3: Write the failing tests**

`tests/unit/seed.test.ts`:
- `the real seed is valid`: `readSeed('seed/products.json')` gives 13 items. They load with `insertProducts` into a migrated `:memory:` database. All 5 kinds are present. At least 2 items have `stock` 0, in 2 different kinds. At least 1 item has `priceHalere >= 100000`.
- `every seed item has a drawing`: for each slug, `seed/photos/<slug>.jpg` exists, is less than 50 000 bytes, and starts with the bytes `FF D8`.
- `readSeed names the problem`: a file with `{` throws. A file with `{}` throws with a message that contains `array`.
- `copySeedPhotos never overwrites`: the target already has `a.jpg` with the content `owner`. After the copy, `a.jpg` still holds `owner`, and `b.jpg` is copied.

`tests/unit/store.test.ts`. Each test uses a temporary `dataDir` and a temporary `seedDir` with a 2-item `products.json` and 2 photos:
- `a new data folder gets the seed and its photos`: `listProducts` gives 2 items, and `data/photos/` has 2 files.
- `an existing data file is not seeded again`: open the store, delete all products, close it, and open it again. `listProducts` gives `[]`.
- `a broken seed leaves no data file`: the seed has a row with `stock: -1`. `openStore` throws with a message that contains the seed file path. `kettlebird.db` does not exist after the error. With a fixed seed, the next `openStore` gives 2 items.
- `close() closes the database`: after `close()`, `store.db.prepare('SELECT 1')` throws.

- [ ] **Step 4: Run them to see them fail**

Run: `node --test tests/unit/seed.test.ts tests/unit/store.test.ts`
Expected: FAIL, because the modules do not exist.

- [ ] **Step 5: Implement `src/seed.ts` and `src/store.ts`**

`openStore` does these steps in order:
1. Create `dataDir`.
2. Note if `dataDir/kettlebird.db` exists.
3. `openDatabase` it, then `migrate`.
4. If the file is new: `insertProducts(readSeed(seedDir/products.json))`, then `copySeedPhotos(seedDir/photos, dataDir/photos)`.
5. Create `dataDir/photos` if it is missing.

If step 4 fails, close the database, delete `kettlebird.db` and `kettlebird.db-journal`, and throw `Could not load the sample data from ${file}: ${err.message}`.

- [ ] **Step 6: Run the checks**

Run: `npm test`
Expected: all tests pass.

---

### Task 5: The page, the 404 page, and the routes

**Files:**
- Create: `src/views/catalog-page.ts`, `src/views/not-found-page.ts`, `src/views/layout.ts`, `src/app.ts`, `public/styles.css`, `tests/unit/app.test.ts`

**Interfaces:**
- Consumes: `formatPrice`, `listProducts`, `groupCatalog`, `CatalogGroup`, `Product`, `insertProducts` (tests).
- Produces:
  - `src/views/catalog-page.ts`:
    - `priceLine(p: Pick<Product, 'priceHalere' | 'packGrams'>): string`
    - `catalogPage(groups: readonly CatalogGroup[]): Html`
  - `src/views/not-found-page.ts`: `notFoundPage(): Html`
  - `type Html = ReturnType<typeof html>` (from `hono/html`) lives in `src/views/layout.ts`.
  - `src/app.ts`:
    - `interface AppDeps { db: DatabaseSync; photosDir: string; publicDir: string }`
    - `createApp(deps: AppDeps): Hono`

The routes:
- `GET /` returns `catalogPage(groupCatalog(listProducts(db)))`.
- `GET /styles.css` is served from `publicDir`.
- `GET /photos/*` uses `serveStatic` from `@hono/node-server/serve-static` with `root: photosDir` and `rewriteRequestPath` that strips `/photos`.
- `notFound` returns `notFoundPage()` with status 404.

The markup that the tests rely on. The rest is your call.
- `<html lang="cs">` and `<title>Kettlebird — sypané čaje, konvice a šálky</title>`. The page links `/styles.css`.
- The header holds `<h1>Kettlebird</h1>` and the tagline `Sypané čaje, konvice a šálky`.
- When at least one group exists, the header has `<nav aria-label="Skupiny">` with one `<a href="#{anchor}">{menuLabel}</a>` for each group.
- In `<main>`, each group is `<section id="{anchor}">` with `<h2>{heading}</h2>` and a `<div class="products">`.
- Each item is `<article class="product" id="{slug}">`. It gets the extra class `is-out-of-stock` when `stock === 0`. It contains, in this order:
  1. `<img src="/photos/{slug}.jpg" alt="{name}" width="600" height="600">` (no lazy loading)
  2. `<h3 class="product-name">`
  3. `<p class="product-description">`
  4. `<p class="product-price">{priceLine}</p>`
  5. `<p class="product-stock">Skladem</p>`, or `Není skladem`
- When there are no items: no `nav`, and `<main>` holds only `<p class="empty">Zatím tu nic není.</p>`.
- The 404 page holds `<h1>Stránka nenalezena</h1>` and `<a href="/">Zpět do obchodu</a>`.

`public/styles.css`:
- `.products` is a CSS grid with `repeat(auto-fill, minmax(240px, 1fr))`, so a 390 px phone shows one column.
- `.is-out-of-stock img { opacity: 0.5; }`
- `.product-price` and `.product-stock` use `white-space: nowrap`.
- The look follows the spec: a light background, dark text, one green accent, the system font.

- [ ] **Step 1: Write the failing tests `tests/unit/app.test.ts`**

Build the app with a migrated `:memory:` database, a temporary `photosDir` and `publicDir: 'public'`. Call `app.request(path)`.

- `priceLine`: `{ priceHalere: 22000, packGrams: 100 }` gives `'100 g · 220 Kč'`. `{ priceHalere: 129000, packGrams: null }` gives `'1 290 Kč'`.
- `the page escapes product text`: a product named `<b>Test</b>` with the description `a & b`. The body contains `&lt;b&gt;Test&lt;/b&gt;` and `a &amp; b`, and does not contain `<b>Test</b>`.
- `the page is Czech`: the body contains `<html lang="cs">`.
- `an empty store says so`: with no products, the body contains `Zatím tu nic není.`, and has no `<nav` and no `<h2`.
- `only groups with items show`: with 1 green product, the body has exactly one `<h2>` (`Zelené čaje`) and one menu link `href="#zelene"`.
- `out of stock is marked`: a product with `stock: 0` has `is-out-of-stock` and `Není skladem`. A product with `stock: 1` has `Skladem`.
- `photos are served from the photos folder`: write `photosDir/x.jpg`. `GET /photos/x.jpg` gives 200 with `content-type` `image/jpeg`.
- `the photo route stays in its folder`: `GET /photos/../kettlebird.db` and `GET /photos/%2e%2e/kettlebird.db` both give 404.
- `unknown paths give the Czech 404 page`: `GET /nope` gives 404, and the body contains `Stránka nenalezena` and `href="/"`.
- `the stylesheet is served`: `GET /styles.css` gives 200 with a `text/css` content type.

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/unit/app.test.ts`
Expected: FAIL, because `src/app.ts` does not exist.

- [ ] **Step 3: Implement the views, `src/app.ts` and `public/styles.css`**

Build all markup with `html` from `hono/html`. Never use `raw` on product data.

- [ ] **Step 4: Run the checks**

Run: `npm test`
Expected: all tests pass.

---

### Task 6: Start, stop, and browser tests

**Files:**
- Create: `src/config.ts`, `src/server.ts`, `tests/unit/config.test.ts`, `tests/unit/server.test.ts`, `playwright.config.ts`, `tests/e2e/catalog.spec.ts`
- Modify: `package.json`. Add `"start": "node src/server.ts"` and `"test:e2e": "playwright test"`. Change `test` to `npm run typecheck && npm run test:unit && npm run test:e2e`.

**Interfaces:**
- Consumes: `openStore` (Task 4), `createApp` (Task 5).
- Produces: in `src/config.ts`:
  - `interface Config { port: number; host: string; dataDir: string; seedDir: string; publicDir: string }`
  - `readConfig(env: NodeJS.ProcessEnv): Config`. The defaults are:
    - `PORT` → 3000
    - `HOST` → `127.0.0.1`
    - `KETTLEBIRD_DATA_DIR` → `<repo>/data`
    - `seedDir` → `<repo>/seed`
    - `publicDir` → `<repo>/public`

  `<repo>` comes from `import.meta.url`, not from the current folder.

`src/server.ts` is the entry point. It does this:
- It calls `readConfig(process.env)`, then `openStore`, `createApp`, and `serve({ fetch: app.fetch, port, hostname: host })`.
- After it listens, it prints `Kettlebird runs at http://localhost:${port}` and `Press Ctrl+C to stop.`. When `host` is not `127.0.0.1`, the URL shows the host.
- On `SIGINT` or `SIGTERM`, it closes the server, calls `store.close()`, and exits with 0.
- On `EADDRINUSE`, it prints the message from Review Focus 1 to stderr and exits with 1.
- Any other start error prints only `err.message` to stderr and exits with 1.

- [ ] **Step 1: Write the failing unit tests**

`tests/unit/config.test.ts`:
- `defaults`: `readConfig({})` gives port 3000 and host `127.0.0.1`, and `dataDir` ends with `/data` and is absolute.
- `PORT and the data folder come from the environment`: `readConfig({ PORT: '3100', KETTLEBIRD_DATA_DIR: '/x' })` gives port 3100 and `dataDir` `/x`.
- `a bad PORT is refused`: `readConfig({ PORT: 'abc' })` throws with `PORT must be a number from 1 to 65535, got "abc"`. The same happens for `'0'` and `'70000'`.

`tests/unit/server.test.ts`. Each test spawns `node src/server.ts` with a temporary `KETTLEBIRD_DATA_DIR`:
- `starts, serves, and stops on Ctrl+C`: use a free port. Wait for `Kettlebird runs at` on stdout. `fetch('/')` gives 200. Send `SIGINT`, and the exit code is 0 within 5 s.
- `a busy port gives a plain message`: hold the port with a `net` server first. The child exits with 1 within 10 s. Its stderr contains `Port ${port} is busy` and does not contain `    at `.

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/unit/config.test.ts tests/unit/server.test.ts`
Expected: FAIL, because the modules do not exist.

- [ ] **Step 3: Implement `src/config.ts` and `src/server.ts`**

- [ ] **Step 4: Run the unit tests**

Run: `npm run test:unit`
Expected: all tests pass.

- [ ] **Step 5: Write `playwright.config.ts` and `tests/e2e/catalog.spec.ts`**

The config:
- `testDir: 'tests/e2e'`, Chromium only, `baseURL: 'http://127.0.0.1:3100'`.
- `webServer`: `command: 'node src/server.ts'`, `url: 'http://127.0.0.1:3100'`, `reuseExistingServer: false`.
- Its `env` holds `PORT: '3100'` and `KETTLEBIRD_DATA_DIR: process.env.KETTLEBIRD_E2E_DIR ??= mkdtempSync(join(tmpdir(), 'kettlebird-e2e-'))`. So the server gets a new folder and loads the real seed.

The tests:
- `groups show in order`: `main h2` has the texts `['Zelené čaje', 'Černé čaje', 'Oolongy', 'Bylinné čaje', 'Konvice a šálky']`. `nav a` has `['Zelené', 'Černé', 'Oolongy', 'Bylinné', 'Konvice a šálky']`.
- `a tea in stock`: in `#sencha-kagoshima`:
  - `img` is visible, with `alt` `Sencha Kagoshima`
  - `.product-description` is `Svěží a travnatá, z jihu Japonska.`
  - `.product-price` is `100 g · 220 Kč`
  - `.product-stock` is `Skladem`
- `a tea out of stock`: `#gyokuro` has the class `is-out-of-stock`, `.product-stock` is `Není skladem`, and the `img` has the CSS `opacity` `0.5`.
- `teaware has no weight`: `#litinova-konvice .product-price` is `1 290 Kč`.
- `Czech order inside a group`: `#zelene .product-name` has `['Gunpowder', 'Gyokuro', 'Sencha Kagoshima']`.
- `a menu link jumps to its group`: click `Konvice a šálky`. The URL ends with `#konvice-a-salky`, and `#konvice-a-salky` is in the viewport.
- `every photo loads`: every `img` on the page has `complete === true` and `naturalWidth > 0`.
- `phone shows one column`: at viewport 390 × 844, `#gunpowder` and `#gyokuro` have the same box `x`. At 1280 × 800, their `x` differs.
- `unknown path`: `page.goto('/nope')` gives status 404. `h1` is `Stránka nenalezena`, and the link `Zpět do obchodu` has `href` `/`.

- [ ] **Step 6: Run all checks**

Run: `npm test`
Expected: `tsc` is clean, all unit tests pass, and 9 Playwright tests pass.

- [ ] **Step 7: Look at it by hand**

Run `KETTLEBIRD_DATA_DIR=$TMPDIR/kb npm start`, then open `http://localhost:3000` at desktop width and at phone width. Check that it looks like a calm tea shop. Stop it with `Ctrl+C`. The real `data/` folder stays untouched.

---

### Task 7: Backup and the owners' README

**Files:**
- Create: `src/backup.ts`, `src/backup-command.ts`, `tests/unit/backup.test.ts`, `README.md`
- Modify: `package.json` (add `"backup": "node src/backup-command.ts"`)

**Interfaces:**
- Consumes: `DB_FILE_NAME` (Task 4), `readConfig` (Task 6), `backup` from `node:sqlite`.
- Produces: in `src/backup.ts`:
  - `backupName(now: Date): string`. It gives `kettlebird-YYYY-MM-DD-HHMM` in local time.
  - `backupStore(dataDir: string, now: Date): Promise<string>`. It returns the absolute path of the new backup folder.

`backupStore` works like this:
- It throws `Nothing to back up: ${dbPath} does not exist. Start the store once with npm start.` before it creates any folder.
- It creates `dataDir/backups/<name>` with a non-recursive `mkdirSync`. On `EEXIST`, it tries `<name>-2`, then `<name>-3`, and so on.
- It writes `kettlebird.db` there with `backup(new DatabaseSync(dbPath, { readOnly: true }), target)`.
- It copies `dataDir/photos` to `photos/`, recursively, if that folder exists.

`src/backup-command.ts` prints `Backup saved to ${path}` and `Copy this folder to a USB stick or a cloud folder, too.`. On error, it prints only `err.message` to stderr and exits with 1.

- [ ] **Step 1: Write the failing tests `tests/unit/backup.test.ts`**

- `backupName uses local date and time`: `new Date(2026, 11, 1, 9, 5)` gives `kettlebird-2026-12-01-0905`.
- `backup copies the database and the photos`: `openStore` with the real `seed/` into a temporary `dataDir`. Then `backupStore`. The copy opens with `DatabaseSync` and has 13 products, and `photos/` has 13 files.
- `backup works while the store is open`: the same as above, without `close()` before the backup.
- `two backups in the same minute`: the same `now` twice gives `…-0905` and `…-0905-2`. Both hold a `kettlebird.db`.
- `nothing to back up`: an empty `dataDir` rejects with `Nothing to back up`, and `dataDir/backups` does not exist.

- [ ] **Step 2: Run them to see them fail**

Run: `node --test tests/unit/backup.test.ts`
Expected: FAIL, because `src/backup.ts` does not exist.

- [ ] **Step 3: Implement `src/backup.ts` and `src/backup-command.ts`**

- [ ] **Step 4: Write `README.md` for the two owners**

Write it in plain English, for macOS, in this order:
1. What you need: Node 26 or newer. Check it with `node --version`.
2. First time only: `npm install`. It needs the internet.
3. Start: `npm start`, then open `http://localhost:3000`. Show the 2 lines that it prints.
4. Stop: `Ctrl+C`.
5. Port busy: what the message means, and `PORT=3001 npm start`.
6. Back up: `npm run backup`, what it prints, and where the folder goes. Warn that `data/backups/` is on the same disk, so the owners must copy the folder to a USB stick or a cloud folder.
7. Restore: stop the store, copy `kettlebird.db` and `photos/` from a backup folder into `data/`, start the store.
8. Swap a photo: save a JPEG named `<slug>.jpg` over the drawing in `data/photos/`, then reload the page. The slug is the item's address on the page, for example `…/#sencha-kagoshima`.
9. Where your data lives: `data/`. Never delete it.

Add a short "For developers" part at the end: `npm test`, `npm run draw-photos`, and a link to the spec.

- [ ] **Step 5: Run all checks, and try the README by hand**

Run: `npm test`
Expected: all checks pass.

Then follow README steps 3, 4, 6 and 7 by hand in a temporary data folder (`KETTLEBIRD_DATA_DIR=$TMPDIR/kb npm start`). Each command must print what the README says it prints.
