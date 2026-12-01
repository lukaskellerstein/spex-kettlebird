---

description: "Task list for feature 001, the store catalog"
---

# Tasks: Store catalog

**Input**: Design documents from `specs/001-store-catalog/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/ (http-routes.md, store-page.md, operator.md, sample-products.schema.json), quickstart.md

**Tests**: Included. The plan's interim rule says "Each requirement has a test, or a named manual check", and `quickstart.md` part B lists what the automated tests must cover. Inside each phase, write the tests first and see them fail before the code that makes them pass.

**Organization**: Tasks are grouped by user story, so each story can be built and tested on its own.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel with the other [P] tasks of the same batch (different files, no dependency on an unfinished task).
- **[Story]**: The user story of the task (US1, US2, US3, US4).
- Every task names its exact file path.

## Path conventions

- One project at the repo root (plan.md "Structure Decision").
- Code: `src/`, `bin/`, `public/`. Sample data: `samples/`. Tests: `tests/`.
- Code rules for every `.ts` file (research R2, R4):
  - Erasable syntax only: no `enum`, no `namespace` with code, no constructor parameter properties. Use `as const` objects and unions.
  - Imports name the file with its `.ts` ending, for example `import { GROUPS } from './groups.ts'`. Type-only imports use `import type`.
  - HTML is built only with `html` from `hono/html`. Never `raw()` on product data. Never `hono/jsx` or the `css` helper.
- Test files end in `.test.ts` (run by `node:test`) or `.spec.ts` (run by Playwright). Helper files in `tests/` have no such ending, so no runner picks them up.

---

## Phase 1: Setup (shared infrastructure)

**Purpose**: Project files, tools, and scripts.

- [X] T001 Create the folders of the plan at the repo root: `bin/`, `src/catalog/`, `src/db/`, `src/samples/`, `src/web/pages/`, `public/`, `samples/photos/`, `tests/unit/`, `tests/integration/`, `tests/process/`, `tests/e2e/`, `tests/fixtures/` (git keeps no empty folder, so the files come in later tasks)
- [X] T002 Create `package.json` at the repo root: `"name": "kettlebird"`, `"private": true`, `"type": "module"`, `"engines": { "node": ">=26" }`, and scripts `"start": "node bin/start.mjs"`, `"test": "node --test \"tests/unit/**/*.test.ts\" \"tests/integration/**/*.test.ts\" \"tests/process/**/*.test.ts\""`, `"test:e2e": "playwright test"`, `"typecheck": "tsc --noEmit"`, `"lint": "biome check ."`. Then run `npm install hono@^4.13.16 @hono/node-server@^2` and `npm install -D typescript@^7 @types/node@^26 @playwright/test @biomejs/biome`, which writes `package-lock.json` (needs registry.npmjs.org). Check that `hono` in `package.json` is `^4.13.16` or higher (CVE-2026-126359 fix, research R4)
- [X] T003 [P] Create `tsconfig.json`: `"strict": true`, `"erasableSyntaxOnly": true`, `"verbatimModuleSyntax": true`, `"allowImportingTsExtensions": true`, `"noEmit": true`, `"module": "nodenext"`, `"moduleResolution": "nodenext"`, `"target": "esnext"`, `"lib": ["esnext"]`, `"types": ["node"]`, `"skipLibCheck": true`, `"include": ["src", "tests", "playwright.config.ts"]` (research R2)
- [X] T004 [P] Create `biome.json` with `npx biome init`, keep the recommended lint rules, 2-space indent, and exclude `data/`, `test-results/`, `playwright-report/` and `node_modules/` from checks
- [X] T005 [P] Create `playwright.config.ts`: `testDir: 'tests/e2e'`; 4 projects `chromium-360`, `chromium-1280`, `webkit-360`, `webkit-1280` (browser `chromium` or `webkit`, viewport `{ width: 360 | 1280, height: 800 }`); `use.baseURL` = `http://localhost:${E2E_PORT}` where `E2E_PORT` = `process.env.E2E_PORT ?? '4546'` (not 4545, so a running store does not clash); `webServer` = `{ command: 'node bin/start.mjs', url: '<baseURL>/static/styles.css', reuseExistingServer: false, timeout: 60_000, env: { PORT: E2E_PORT, KETTLEBIRD_DB: <path.join(os.tmpdir(), 'kettlebird-e2e-' + Date.now(), 'kettlebird.db')> } }`. The ready check uses `/static/styles.css`, because Playwright does not accept a 404 as "ready"
- [X] T006 [P] Add `data/`, `test-results/` and `playwright-report/` to `.gitignore` at the repo root (plan.md "Structure Decision")
- [ ] T007 Install the Playwright browsers with `npx playwright install chromium webkit` (depends on T002; writes to the Playwright cache, not to the repo). If the sandbox blocks the cache folder, ask the user to run the command

**Checkpoint**: `npm run typecheck` and `npm run lint` run (no source files yet, so they pass or report "no files").

---

## Phase 2: Foundational (blocking prerequisites)

**Purpose**: Settings, messages, groups, the database with its first-start load, the sample check, the web app frame, and a minimal start. Every user story needs these.

**⚠️ CRITICAL**: No user story work can begin until this phase is complete.

### Tests for the foundation (write first, they must fail)

- [X] T008 [P] Create the test helper `tests/fixtures/sample-sets.ts` (replaces the plan's fixed `tests/fixtures/samples-*/` folders: each test writes its own sample set to a temp folder). Export:
  - `TINY_PNG` (a valid 1×1 PNG from base64 `iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==`), `TINY_JPEG` (bytes that start with `FF D8 FF E0`), `TINY_WEBP` (bytes `RIFF`, 4 size bytes, `WEBP`, `VP8 `). The store checks only the first bytes.
  - `writeSampleSet(products: unknown[], photos?: Record<string, Uint8Array>): Promise<string>`: makes a folder with `fs.mkdtemp(path.join(os.tmpdir(), 'kb-samples-'))`, writes `products.json` as `{ "products": [...] }` and each photo to `photos/<name>`, and returns the folder path.
  - `openTempStore(products, photos?)`: writes the sample set, opens a new database in a temp folder with `openDatabase()` (T019), runs `migrate()` (T020), and returns `{ db, store: createCatalogStore(db), app: createApp({ store }), dbPath, samplesDir }`.
- [X] T009 [P] Write `tests/unit/messages.test.ts`: for every message id in `contracts/operator.md` → Messages, the function in `src/messages.ts` returns the exact text, with `{url}` = `http://localhost:4545`, `{n}` = `22`, `{version}` = `20.11.1`, `{db}` = `data/kettlebird.db`, `{samples}` = `samples`. Also: `sampleErrors()` puts one error line after the plain text on each new line; `withDetails(plain, error)` returns `plain`, an empty line, `Details for a developer:`, then the error stack; `new StartError('newer-data')` has `id === 'newer-data'` and is an `instanceof Error`
- [X] T010 [P] Write `tests/unit/check-samples.test.ts` for `checkSamples(entries, readPhoto)` (FR-023, data-model.md "Checks before the first start"). One case for each error, with the exact line:
  - No name, or an empty name (`"  "`) → `Sample product 1 has no name.`
  - No price → `Sample product 1 ("Sencha") has no price.`
  - Price `0` and price `-5` → `Sample product 1 ("Sencha"): the price must be more than 0 Kč.`
  - Price `12.5` or `"189"` → `...: the price must be a whole number of korunas.`
  - No stock → `... has no stock.`; stock `-1` → `...: the stock cannot be below 0.`; stock `1.5` → `...: the stock must be a whole number.`
  - Group `"pu-erh"` → `...: the group "pu-erh" is unknown. Use green, black, oolong, herbal, or teaware.`; no group → the same line with `""`
  - No short text, or `"   "` → `... has no short text.`
  - Photo `"missing.jpg"` (readPhoto gives `undefined`) and photo `"../x.jpg"` (fails the file name pattern) → `...: the photo "missing.jpg" is not in samples/photos.`
  - Photo with the bytes of a text file → `...: the photo "x.png" is not a JPEG, PNG, or WebP image.`
  - Photo of 2 097 153 bytes with a PNG start → `...: the photo "big.png" is bigger than 2 MB.`
  - Also: 3 bad products give every error of every product, in file order, `{n}` counts from 1; a product with no `photo` field has no error and no photo; `TINY_JPEG`, `TINY_PNG`, `TINY_WEBP` give `image/jpeg`, `image/png`, `image/webp`; a valid set returns all products with `errors: []`; a non-object entry (for example `"x"`) counts as a product with no fields
- [X] T011 [P] Write `tests/integration/database.test.ts` against real `node:sqlite` files in temp folders:
  - `openDatabase()` makes a missing parent folder; sets `foreign_keys = 1`, `journal_mode = delete`, `synchronous = 2` (FULL)
  - `migrate()` on a new file creates `product` and `product_photo`, loads every sample with its photo bytes and type, sets `user_version = 1`, and returns `{ loadedSamples: n }`
  - `migrate()` again returns `{ loadedSamples: null }` and adds no rows (FR-022)
  - Sample errors: `migrate()` throws `StartError` with id `sample-errors` and the error lines; afterwards `user_version = 0` and `sqlite_master` has no table (nothing written)
  - Missing `products.json`, invalid JSON, or no `products` array → `StartError` id `samples-unreadable`
  - `user_version = 2` → `StartError` id `newer-data`
  - A file of 4 KB of plain text → `openDatabase()` throws `StartError` id `db-unreadable`
  - Table rules: a direct `INSERT` with `price_czk = 0`, `stock = -1`, `group_code = 'x'`, or `name = '  '` fails
  - `createCatalogStore(db).listProducts()` returns every product with `hasPhoto` true or false; `getPhoto(id)` returns `{ mimeType, bytes }`, or `undefined` for an unknown id or a product with no photo
- [X] T012 [P] Write `tests/integration/app-frame.test.ts` with `createApp({ store })` and a fake store whose `listProducts()` returns `[]`:
  - Every response below has `Content-Security-Policy: default-src 'self'; img-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and no `Set-Cookie`
  - `GET /static/styles.css` → `200`, `text/css; charset=utf-8`, `Cache-Control: public, max-age=300`; `HEAD` on it → `200` with an empty body
  - `GET /static/missing.css`, `GET /static/%2e%2e/package.json` and `GET /nope` → `404`, `text/html; charset=utf-8`, `<title>Kettlebird — page not found</title>`, `<p>This page does not exist.</p>`, `<p><a href="/">Go to the store</a></p>`
  - `POST /nope` → `404` or `405`
  - Page frame on the 404 page: `<html lang="en">`, `<meta charset="utf-8">`, `<meta name="viewport" content="width=device-width, initial-scale=1">`, `<link rel="stylesheet" href="/static/styles.css">`, `<header>` with `<h1>Kettlebird</h1>` and `Loose-leaf tea, teapots and cups.`, a `<main>`, and no `<script` and no `style=`

### Implementation for the foundation

- [X] T013 [P] Create `src/config.ts`: `readConfig(env = process.env)` returns `{ port, host, dbPath, samplesDir, url, dbLabel, samplesLabel }`. Defaults: `PORT` `4545`, `HOST` `127.0.0.1`, `KETTLEBIRD_DB` `data/kettlebird.db`, `KETTLEBIRD_SAMPLES` `samples` (contracts/operator.md → Settings). `dbPath` and `samplesDir` are absolute, resolved from `process.cwd()` (always the store folder). `url` is `http://localhost:{port}`. `dbLabel` and `samplesLabel` are the paths relative to the store folder, or absolute when outside it. A `PORT` that is not a whole number from 1 to 65535 throws an `Error`
- [X] T014 [P] Create `src/messages.ts` (research R12). Copy every text from `contracts/operator.md` → Messages exactly, as one exported function for each id: `running(url)`, `firstStart(n)`, `stopped()`, `portBusy(url)`, `portDenied(url)`, `sampleErrors(samples, lines)`, `samplesUnreadable(samples)`, `dbUnreadable(db)`, `dbNotWritable(db)`, `newerData()`, `oldNode(version)`, `noNode()`, `installFailed()`, `unexpected()`. Also `gettingReady()` (`Getting the store ready. This happens only once and needs the internet.`), `pressReturn()` (`Press Return to close this window.`), `pageReadError()` (`The store could not read its data for a page. Details for a developer:`), and `withDetails(plain, error)` (`plain` + `\n\nDetails for a developer:\n` + the stack, or `String(error)`). Export the type `MessageId` (union of the ids) and `class StartError extends Error` with fields `id: MessageId` and `lines: string[]`, set in the constructor body (no parameter properties) and with `cause` passed to `super`
- [X] T015 [P] Create `src/catalog/groups.ts` (data-model.md → Group): `export const GROUPS = [...] as const` with exactly these 5 entries in this order: `{ code: 'green', heading: 'Green tea', place: 1, unit: 'for 100 g' }`, `{ code: 'black', heading: 'Black tea', place: 2, unit: 'for 100 g' }`, `{ code: 'oolong', heading: 'Oolong tea', place: 3, unit: 'for 100 g' }`, `{ code: 'herbal', heading: 'Herbal tea', place: 4, unit: 'for 100 g' }`, `{ code: 'teaware', heading: 'Teapots and cups', place: 5, unit: 'each' }`. Export `type GroupCode`, `GROUP_CODES`, `isGroupCode(value: unknown): value is GroupCode`, and `groupByCode(code)`
- [X] T016 Create `src/catalog/product.ts` with `export type Product = { id: number; groupCode: GroupCode; name: string; shortText: string; priceCzk: number; stock: number; hasPhoto: boolean }` and `export type ProductPhoto = { mimeType: 'image/jpeg' | 'image/png' | 'image/webp'; bytes: Uint8Array }` (depends on T015)
- [X] T017 [P] Create `src/samples/read-samples.ts`: `readSamples(samplesDir)` returns `{ entries: unknown[]; readPhoto(fileName: string): Uint8Array | undefined }`. It throws `StartError('samples-unreadable')` (with the cause) when `products.json` is missing, is not valid JSON, or has no `products` array. `readPhoto` reads only `<samplesDir>/photos/<fileName>`, and returns `undefined` when the file is missing or the name does not match `^[A-Za-z0-9][A-Za-z0-9._-]*\.(jpg|jpeg|png|webp)$` (contracts/sample-products.schema.json), so no path can leave the folder
- [X] T018 [P] Create `src/samples/check-samples.ts`: `checkSamples(entries, readPhoto)` returns `{ products: CheckedSample[]; errors: string[] }`, where `CheckedSample = { groupCode, name, shortText, priceCzk, stock, photo?: ProductPhoto }` (FR-023, data-model.md). Rules, checked in this order for each entry:
  - `name`: a string, not empty after trim, else `has no name.`
  - `group`: one of `green`, `black`, `oolong`, `herbal`, `teaware`, else `the group "x" is unknown. Use green, black, oolong, herbal, or teaware.` (`x` = the value as text, `""` when missing)
  - `text`: a string, not empty after trim, else `has no short text.`
  - `priceCzk`: missing → `has no price.`; not a whole number → `the price must be a whole number of korunas.`; 0 or less → `the price must be more than 0 Kč.`
  - `stock`: missing → `has no stock.`; not a whole number → `the stock must be a whole number.`; below 0 → `the stock cannot be below 0.`
  - `photo` (optional): not a string, or `readPhoto` gives `undefined` → `the photo "x" is not in samples/photos.`; first bytes not JPEG (`FF D8 FF`), PNG (`89 50 4E 47 0D 0A 1A 0A`) or WebP (`RIFF` at 0 and `WEBP` at 8) → `the photo "x" is not a JPEG, PNG, or WebP image.`; more than 2 097 152 bytes → `the photo "x" is bigger than 2 MB.`
  - Line format: `Sample product {n}`, then ` ("{name}")` when the name is a non-empty string, then a space before a part that starts with `has`, or `: ` before every other part. `{n}` counts from 1, in file order. List every error of every product. Ignore unknown fields. Store name and text exactly as written (not trimmed)
- [X] T019 [P] Create `src/db/database.ts`: `openDatabase(dbPath)` makes the parent folder if missing (`fs.mkdirSync(..., { recursive: true })`); throws `StartError('db-not-writable')` when the folder cannot be made, or when `fs.accessSync(..., fs.constants.W_OK)` fails on the file (if it exists) or else on the folder; opens `new DatabaseSync(dbPath)` from `node:sqlite`; runs `PRAGMA foreign_keys = ON`, `PRAGMA journal_mode = DELETE`, `PRAGMA synchronous = FULL`, then reads `PRAGMA user_version`. Any error from the open, the pragmas, or the read throws `StartError('db-unreadable')` with the cause. Also export `transaction(db, fn)`: `BEGIN IMMEDIATE`, run `fn`, `COMMIT`; on error `ROLLBACK` and throw again. All SQL of the store lives in `src/db/` (research R3)
- [X] T020 Create `src/db/migrations.ts`: `migrate(db, { samplesDir })` returns `{ loadedSamples: number | null }` (research R6, data-model.md "Database settings and version"). `user_version` 0: call `readSamples()` and `checkSamples()` before any write; if there are errors, throw `StartError('sample-errors')` with the lines and write nothing. Else, in one `transaction()`: create the 2 `STRICT` tables, insert every sample in file order (product row, then its photo row), run `PRAGMA user_version = 1`. `user_version` 1: return `{ loadedSamples: null }`. Higher: throw `StartError('newer-data')`. Tables, exactly (depends on T017, T018, T019):
  - `product`: `id INTEGER PRIMARY KEY`, `group_code TEXT NOT NULL`, `name TEXT NOT NULL`, `short_text TEXT NOT NULL`, `price_czk INTEGER NOT NULL`, `stock INTEGER NOT NULL`, with `CHECK (group_code IN ('green','black','oolong','herbal','teaware'))`, `CHECK (length(trim(name)) > 0)`, `CHECK (length(trim(short_text)) > 0)`, `CHECK (price_czk > 0)`, `CHECK (stock >= 0)`, `STRICT`
  - `product_photo`: `product_id INTEGER PRIMARY KEY REFERENCES product(id) ON DELETE CASCADE`, `mime_type TEXT NOT NULL`, `bytes BLOB NOT NULL`, with `CHECK (mime_type IN ('image/jpeg','image/png','image/webp'))`, `CHECK (length(bytes) BETWEEN 1 AND 2097152)`, `STRICT`
- [X] T021 Create `src/db/catalog-store.ts`: export `type CatalogStore = { listProducts(): Product[]; getPhoto(id: number): ProductPhoto | undefined }` and `createCatalogStore(db)`. `listProducts()` uses one prepared statement, `SELECT p.id, p.group_code, p.name, p.short_text, p.price_czk, p.stock, ph.product_id IS NOT NULL AS has_photo FROM product p LEFT JOIN product_photo ph ON ph.product_id = p.id ORDER BY p.id`. It never reads `bytes` (research R5). `getPhoto(id)` reads `mime_type` and `bytes` for one product (depends on T016, T019)
- [X] T022 [P] Create `src/web/pages/layout.ts`: `renderLayout({ title, main })` with `html` from `hono/html`. It gives the page frame of `contracts/store-page.md` → "Page frame": `<!doctype html>`, `<html lang="en">`, `<meta charset="utf-8">`, the viewport meta, `<title>`, `<link rel="stylesheet" href="/static/styles.css">`, `<header><h1>Kettlebird</h1><p>Loose-leaf tea, teapots and cups.</p></header>`, and `<main>` with the content. No `<script>`, no `style` attribute, no `<form>`, no `<button>`
- [X] T023 Create `src/web/pages/not-found-page.ts`: `renderNotFoundPage()` with title `Kettlebird — page not found` and `<main>` with `<p>This page does not exist.</p>` and `<p><a href="/">Go to the store</a></p>` (depends on T022)
- [X] T024 [P] Create `public/styles.css` with the page frame only: system font stack (no web fonts, no files from other sites), body margin and padding, a centered content width of at most 72rem, header styles, and `overflow-wrap: anywhere` for headings and paragraphs
- [X] T025 Create `src/web/app.ts`: `createApp({ store }: { store: CatalogStore })` returns a Hono app. Add `secureHeaders` from `hono/secure-headers` with `contentSecurityPolicy` keys in this order: `defaultSrc: ["'self'"]`, `imgSrc: ["'self'"]`, `styleSrc: ["'self'"]`, `objectSrc: ["'none'"]`, `baseUri: ["'none'"]`, `frameAncestors: ["'none'"]`, and `referrerPolicy: 'no-referrer'` (contracts/http-routes.md, research R15). Serve `/static/*` with `serveStatic` from `@hono/node-server/serve-static`, `root: 'public'`, and `rewriteRequestPath` that removes `/static`. Add `Cache-Control: public, max-age=300` to `200` answers under `/static/*`. `notFound` gives `renderNotFoundPage()` with `404`. No cookies (depends on T021, T023)
- [X] T026 Create `src/main.ts` with the start-up order of `contracts/operator.md` → "Start-up order": `readConfig()`, `openDatabase(config.dbPath)`, `migrate(db, { samplesDir: config.samplesDir })`, `createApp({ store: createCatalogStore(db) })`, then `serve({ fetch: app.fetch, hostname: config.host, port: config.port })` from `@hono/node-server`, and print `running(config.url)` when it listens. Error messages and signals come in US3 (T059) (depends on T013, T014, T020, T025)
- [X] T027 Create `bin/start.mjs` (plain JavaScript): change the working folder to the store folder (`process.chdir(fileURLToPath(new URL('..', import.meta.url)))`), then `import('../src/main.ts')`. Use a promise, not top-level `await`, and no syntax newer than ES2020, so an old Node can parse the file (the Node version check comes in T060) (depends on T026)

**Checkpoint**: `npm test` passes T009 to T012. `npm start` prints the `running` line, and `http://localhost:4545` gives the not-found page (no store page yet).

---

## Phase 3: User Story 1 — See the teas, grouped by kind (Priority: P1) 🎯 MVP

**Goal**: A visitor opens one page and sees the teas in the groups "Green tea", "Black tea", "Oolong tea", "Herbal tea", in this order. Each tea shows its photo, name, short text, and price for one 100 g pack.

**Independent Test**: Start the store with the sample products. Open the store page. Check that every sample tea is on the page, in the right group, with its photo, name, text and price.

### Tests for User Story 1 (write first, they must fail)

- [X] T028 [P] [US1] Write `tests/unit/price.test.ts`: `formatPrice(189)` is `189 Kč`, `formatPrice(1290)` is `1 290 Kč`, `formatPrice(12490)` is `12 490 Kč`, `formatPrice(1000000)` is `1 000 000 Kč`; no `,00` and no `CZK`; `groupByCode('green').unit` is `for 100 g` (FR-006, FR-007, research R8)
- [X] T029 [P] [US1] Write `tests/unit/page-model.test.ts` for `buildStorePage(products)`: groups come in the order green, black, oolong, herbal, teaware, whatever the input order (FR-002); a group with no products is left out (FR-015); no products at all gives `groups: []`; names sort with the collator: `["sencha", "Bancha", "Gyokuro", "Matcha 抹茶"]` → `Bancha, Gyokuro, Matcha 抹茶, sencha`, `Tea 2` before `Tea 10`, and equal names keep `id` order (FR-004, research R9)
- [X] T030 [P] [US1] Write `tests/unit/shipped-samples.test.ts` on the real `samples/` folder (FR-021, data-model.md "Rules for the shipped sample set"): `readSamples('samples')` and `checkSamples()` give no errors; at least 2 products in each of `green`, `black`, `oolong`, `herbal`; every product has a `photo` and a `text`; every photo file is under 200 KB (research R7); at least one name or text has `'`, `—`, or `抹茶`; `samples/photos/CREDITS.md` names every file in `samples/photos/` except itself
- [X] T031 [P] [US1] Write `tests/integration/store-page.test.ts` with `openTempStore()` and `app.request('/')`. To read text out of the HTML, decode the 5 entities that `html` makes (`&amp;` `&lt;` `&gt;` `&quot;` `&#39;`):
  - `200`, `text/html; charset=utf-8`, `Cache-Control: no-cache`, `<title>Kettlebird — tea, teapots and cups</title>`
  - A set with 2 teas of each kind: `<h2>` texts are `Green tea`, `Black tea`, `Oolong tea`, `Herbal tea`, in this order; each `<section class="group" aria-labelledby="group-{code}">` holds `<h2 id="group-{code}">` and `<ul class="products">` (contracts/store-page.md → Structure)
  - "Sencha" (green, `priceCzk` 189, with a photo) is a `<li class="product">` inside the `group-green` section, with `<img src="/photos/{id}" alt="Sencha" width="800" height="600">`, `<h3>Sencha</h3>`, `<p class="text">` with its whole text, and `<p class="price">` with text `189 Kč for 100 g` and `<span class="unit">for 100 g</span>`
  - A tea with no photo has `src="/static/placeholder.svg"` and its name as `alt` (FR-012, FR-013)
  - Teas in one group are in name order (FR-004)
  - A 2 000-character text shows in full (edge case "long short text")
  - Names `Pu'er`, `Lapsang Souchong — smoky`, `Matcha 抹茶` decode back exactly; the name `<b>Bold</b>` shows as `&lt;b&gt;Bold&lt;/b&gt;` and the HTML has no `<b>` tag (research R4)
  - A set with no oolong teas has no `Oolong tea` and no `group-oolong` (FR-015)
  - An empty set (`products: []`): `<main>` holds only `<p class="empty">No products yet</p>`, and there is no `<h2>` (FR-015)
  - The HTML has no `<form`, `<button`, `<script`, `style=`, and no word `basket` in any letter case (FR-017)
  - A fake store whose `listProducts()` throws `new Error('SQLITE_IOERR: disk I/O error at /secret/path')`: status `503`, `<title>Kettlebird — closed for a moment</title>`, `<p class="closed">The store is closed for a moment. Please try again later.</p>`, and the body has no `SQLITE`, no `Error`, no `/secret`. Spy on `console.error`: it gets `The store could not read its data for a page. Details for a developer:` and the error (FR-016)
- [X] T032 [P] [US1] Write `tests/integration/photo-route.test.ts` (contracts/http-routes.md → `GET /photos/{productId}`):
  - A product with a `TINY_PNG` photo: `200`, `Content-Type: image/png`, the same bytes, `Cache-Control: public, max-age=300`; the same for `TINY_JPEG` (`image/jpeg`) and `TINY_WEBP` (`image/webp`)
  - A product with no photo, the unknown id `999999`, the id `abc`, and a fake store whose `getPhoto()` throws: `200`, `Content-Type: image/svg+xml`, the bytes of `public/placeholder.svg`, `Cache-Control: no-store`; for the throw, `console.error` gets the error
  - `HEAD /photos/{id}` gives `200` with no body
- [X] T033 [P] [US1] Write `tests/e2e/store-page.spec.ts` (runs in all 4 Playwright projects, on the shipped samples): the `<h2>` texts include `Green tea`, `Black tea`, `Oolong tea`, `Herbal tea`, and all shown `<h2>` follow the order of FR-002; every `img` in `li.product` has an `alt` equal to the `<h3>` text of its `li`, and `naturalWidth > 0` (FR-012); `document.documentElement.scrollWidth <= window.innerWidth` (FR-014, SC-006); at 360 px every `li.product` in a group has the same left edge (one product for each row); at 1280 px at least one group shows 2 or more products side by side; the page has no `form` and no `button` (FR-017)

### Implementation for User Story 1

- [X] T034 [P] [US1] Create `src/catalog/price.ts`: `formatPrice(priceCzk: number): string` puts the digits in groups of 3 from the right, joins them with U+00A0, and adds U+00A0 and `Kč`. Do not use `Intl.NumberFormat` (research R8)
- [X] T035 [P] [US1] Create `src/catalog/page-model.ts`: `buildStorePage(products: Product[])` returns `{ groups: Array<{ code: GroupCode; heading: string; products: Product[] }> }`. Groups follow `GROUPS` order; empty groups are left out; inside a group, sort with one shared `new Intl.Collator('en', { sensitivity: 'base', numeric: true })`, then by `id` (FR-002, FR-004, FR-015, research R9)
- [X] T036 [P] [US1] Create `public/placeholder.svg`: a 800 × 600 (`viewBox="0 0 800 600"`) neutral gray image with a simple outline of a cup, no `<script>`, no links, no outside files (FR-013)
- [X] T037 [P] [US1] Create `src/web/pages/closed-page.ts`: `renderClosedPage()` with title `Kettlebird — closed for a moment` and `<main>` holding only `<p class="closed">The store is closed for a moment. Please try again later.</p>` (FR-016, contracts/store-page.md → Closed page)
- [X] T038 [P] [US1] Add the product layout to `public/styles.css` (contracts/store-page.md → Layout rules): `.products` is a list with no bullets and `display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 16rem), 1fr))` with a gap; `.product img` has `width: 100%; height: auto; aspect-ratio: 4 / 3; object-fit: cover`; `.price` keeps the price on one line; text in `.product` wraps with `overflow-wrap: anywhere`; `.empty` and `.closed` messages are easy to read (FR-014)
- [X] T039 [P] [US1] Create the tea photos in `samples/photos/` as 800 × 600 PNG files, each under 200 KB, one for each tea in T043 (for example `sencha.png`, `matcha.png`, `gyokuro.png`, `assam.png`, `lapsang-souchong.png`, `pu-er.png`, `tie-guan-yin.png`, `da-hong-pao.png`, `chamomile.png`, `peppermint.png`, `rooibos.png`). Make them with a one-off Node script in `$TMPDIR` that writes PNG bytes with `node:zlib` only (not kept in the repo): one background color for each group (green, black, oolong, herbal), a slightly different shade for each tea, and a lighter circle in the middle. Create `samples/photos/CREDITS.md` with one row for each file: "Made for this project on 2026-12-01 by a script. Plain shapes, no photo or work of another person." (research R7)
- [X] T040 [US1] Create `src/web/pages/store-page.ts`: `renderStorePage(model)` uses `renderLayout()` with title `Kettlebird — tea, teapots and cups`. For each group: `<section class="group" aria-labelledby="group-{code}">`, `<h2 id="group-{code}">{heading}</h2>`, `<ul class="products">`, and for each product `<li class="product">` with `<img src="{/photos/{id} or /static/placeholder.svg}" alt="{name}" width="800" height="600">`, `<h3>{name}</h3>`, `<p class="text">{shortText}</p>`, `<p class="price">{formatPrice(priceCzk)} <span class="unit">{unit}</span></p>` (a normal space before the `span`). No groups: `<main>` holds only `<p class="empty">No products yet</p>`. The stock count is never in the HTML (FR-005, FR-006, FR-011, FR-012, FR-015) (depends on T034, T035)
- [X] T041 [US1] Create `src/web/photo-route.ts`: a handler for `GET /photos/:id`. Read `public/placeholder.svg` once, with `new URL('../../public/placeholder.svg', import.meta.url)`. An id that does not match `^[1-9][0-9]*$`, no photo, or an error from `store.getPhoto()` (log it with `console.error`) gives the placeholder: `200`, `image/svg+xml`, `Cache-Control: no-store`. A photo gives its bytes, its `mimeType`, and `Cache-Control: public, max-age=300` (FR-013, research R13) (depends on T036)
- [X] T042 [US1] Update `src/web/app.ts`: add `GET /` → `c.header('Cache-Control', 'no-cache')` and `c.html(renderStorePage(buildStorePage(store.listProducts())))`; add `GET /photos/:id` → the handler of T041; add `onError` → `console.error(pageReadError())`, `console.error(error)`, and `c.html(renderClosedPage(), 503)`. The visitor never sees error text (FR-016) (depends on T037, T040, T041)
- [X] T043 [US1] Create `samples/products.json` in the format of `contracts/sample-products.schema.json` (`"$schema": "../specs/001-store-catalog/contracts/sample-products.schema.json"`), with the teas of T039, each with a `photo` and a short text of 1 or 2 sentences. Include: `Sencha` (green, `priceCzk` 189, `stock` 12, text "A fresh, grassy green tea from Japan."), `Matcha 抹茶` (green), `Gyokuro` (green, `priceCzk` 1290, `stock` 0), `Pu'er` (black), `Lapsang Souchong` (black, text with `—`, for example "Smoky — dried over pine fires."), and at least 2 teas each in `oolong` and `herbal`. Every other tea has a stock of 1 or more (FR-021) (depends on T039)

**Checkpoint**: `npm test` and `npm run test:e2e` pass. `npm start` with a fresh `KETTLEBIRD_DB` shows the 4 tea groups with photos, names, texts and prices. This is the MVP.

---

## Phase 4: User Story 2 — See if a product is in stock (Priority: P2)

**Goal**: Every product shows "In stock" or "Out of stock" in words. An out-of-stock product stays in its group. The page never shows the stock count.

**Independent Test**: Start the store with one tea in stock and one tea with a stock of 0. Open the store. Check that the first tea shows "In stock", the second shows "Out of stock", and both stay on the page.

### Tests for User Story 2 (write first, they must fail)

- [X] T044 [P] [US2] Write `tests/unit/product.test.ts`: `stockMark(0)` is `{ text: 'Out of stock', className: 'stock-out' }`; `stockMark(1)` and `stockMark(12)` are `{ text: 'In stock', className: 'stock-in' }` (FR-008)
- [X] T045 [P] [US2] Write `tests/integration/stock-mark.test.ts` with `openTempStore()` and a green-tea set: `Bancha` stock 0, `Gyokuro` stock 1, `Sencha` stock 4817 (a number that appears nowhere else). Check: the `li` of `Sencha` and of `Gyokuro` holds `<p class="stock stock-in">In stock</p>`; the `li` of `Bancha` holds `<p class="stock stock-out">Out of stock</p>`, is inside the `group-green` section, and is first in name order (FR-008, FR-009); the whole HTML has no `4817`, also not in an attribute (FR-011)
- [X] T046 [P] [US2] Write `tests/e2e/stock.spec.ts` (all 4 projects, shipped samples): every `li.product` has exactly one visible `.stock` element, and its text is `In stock` or `Out of stock`; at least one product shows `Out of stock`; each `Out of stock` product is still inside a `section.group` (FR-009, FR-010)
- [X] T047 [P] [US2] Add to `tests/unit/shipped-samples.test.ts`: at least 1 product in `samples/products.json` has `stock: 0` (FR-021)

### Implementation for User Story 2

- [X] T048 [US2] Add `stockMark(stock: number): { text: 'In stock' | 'Out of stock'; className: 'stock-in' | 'stock-out' }` to `src/catalog/product.ts`: `In stock` when `stock >= 1`, `Out of stock` when `stock = 0` (FR-008, data-model.md → Derived values)
- [X] T049 [US2] Update `src/web/pages/store-page.ts`: after `<p class="price">`, add `<p class="stock {className}">{text}</p>` from `stockMark()`. Keep out-of-stock products in their group and in their place in the name order. Do not put the stock number in any attribute or text (FR-009, FR-010, FR-011) (depends on T048)
- [X] T050 [P] [US2] Add stock styles to `public/styles.css`: `.stock-in` and `.stock-out` have different colors, and each color has a contrast of at least 4.5 : 1 on its background. The words stay the main signal. Do not hide, blur, or strongly fade an out-of-stock product (FR-010, SC-007, contracts/store-page.md → Accessibility rules)

**Checkpoint**: User stories 1 and 2 both work. `Gyokuro` shows `Out of stock` in the shipped store.

---

## Phase 5: User Story 3 — The owners run the store without a developer (Priority: P2)

**Goal**: The owners start the store with one double-click, stop it by closing the window, and copy or put back the `data` folder, with written steps in plain words. Every start-up failure gives a plain-word message.

**Independent Test**: Give the written steps to a person who is not a developer, on the computer that runs the store. With no other help, they start the store, open the store page, stop the store, and copy the store data. (Automated part: the process tests below. Manual part: T075.)

### Tests for User Story 3 (write first, they must fail)

- [X] T051 [US3] Create the helper `tests/process/run-store.ts`: `freePort()` (listen on port 0 at `127.0.0.1`, read the port, close); `tempDir()` (`fs.mkdtemp` in `os.tmpdir()`); `startStore({ env, command? })` spawns `process.execPath bin/start.mjs` (or the given command) from the repo root with `{ ...process.env, ...env }`, collects stdout and stderr into one `output` string, and returns `{ child, output(), waitForOutput(text, timeoutMs = 10_000), exited: Promise<{ code, signal }> }`; `getPage(port)` fetches `http://127.0.0.1:{port}/` and returns the HTML
- [X] T052 [P] [US3] Write `tests/process/start-stop.test.ts` (FR-018, FR-019, contracts/operator.md → "Way to stop"): for each of `SIGINT`, `SIGTERM`, `SIGHUP`: start with a free `PORT`, a fresh `KETTLEBIRD_DB`, and a 3-product sample set; wait for the exact `running` text with `http://localhost:{port}`; `getPage()` gives `200`; send the signal; the exit code is `0`, the output has `The store has stopped.`, and a new connection to the port fails
- [X] T053 [P] [US3] Write `tests/process/first-start.test.ts` (FR-021, FR-022, user story 3 scenarios 3 and 4): first start with a 3-product set and `KETTLEBIRD_DB` in a folder that does not exist yet → the folder is made, the output has `This is the first start. The store now has 3 sample products.` before the `running` line, and the page shows the 3 names; stop and start again → no `This is the first start` line, the same 3 names; stop, delete all rows of `product` with `node:sqlite`, start again → no `first-start` line, and the page shows `No products yet` (research R6)
- [X] T054 [P] [US3] Write `tests/process/start-errors.test.ts` (FR-023, FR-024, user story 3 scenario 5). Each case exits with code `1` and its output starts with the exact plain text from `src/messages.ts`:
  - `port-busy`: a `net` server already listens on the port at `127.0.0.1`; the output also has `Details for a developer:`
  - `sample-errors`: a set with `Sencha` at `priceCzk: 0` and a product with no name → the plain text, then `Sample product 1 ("Sencha"): the price must be more than 0 Kč.` and `Sample product 2 has no name.`; the data file has `user_version = 0` and no tables
  - `samples-unreadable`: a samples folder with no `products.json`, and one with `{ not json`
  - `db-unreadable`: `KETTLEBIRD_DB` is a 4 KB text file
  - `db-not-writable`: `KETTLEBIRD_DB` is in a folder with mode `0o555` (skip when the test runs as root)
  - `newer-data`: a database file with `PRAGMA user_version = 2`
- [X] T055 [P] [US3] Write `tests/process/backup-restore.test.ts` (FR-020, user story 3 scenario 6): start with a 3-product set and `KETTLEBIRD_DB` = `<tmp>/store/data/kettlebird.db`; stop; check that `data/` holds only `kettlebird.db` (no `-wal`, no `-shm`); copy `data/` to `backup/` with `fs.cp(..., { recursive: true })`; delete one product from the original with `node:sqlite`; rename `data/` to `data-old/`, copy `backup/` to `data/`; start → the page shows all 3 names
- [X] T056 [P] [US3] Write `tests/process/launcher.test.ts` (contracts/operator.md → "The launcher"):
  - `Start Kettlebird.command` has the execute bits (`stat.mode & 0o111`)
  - Run it with `/bin/bash` and `PATH=/usr/bin:/bin` (no `node`), write `\n` to stdin → the output has the `noNode()` text, exit code `1`
  - Run it with `PATH` = `path.dirname(process.execPath)` + `:/usr/bin:/bin`, a free `PORT` and a fresh `KETTLEBIRD_DB` → the `running` line shows; `SIGTERM` → exit code `0`
  - The launcher file holds the exact texts of `noNode()`, `installFailed()`, `gettingReady()` and `pressReturn()`, and `bin/start.mjs` holds the text of `oldNode('X')` around `X` (a `.ts` file cannot load on an old Node, so these texts are copies, and this test keeps them equal)
- [X] T057 [P] [US3] Add to `tests/unit/messages.test.ts`, for `describeStartError(error, config)`: an error with `code: 'EADDRINUSE'` → `portBusy(url)` with details; `code: 'EACCES'` on listen → `portDenied(url)` with details; `StartError('sample-errors')` → `sampleErrors(samplesLabel, lines)` with no details; `StartError` ids `samples-unreadable`, `db-unreadable`, `db-not-writable` → their text, with details of the cause; `StartError('newer-data')` → `newerData()`; any other error → `unexpected()` with details

### Implementation for User Story 3

- [X] T058 [US3] Add `describeStartError(error: unknown, config): string` to `src/messages.ts`: map the cases of T057 to their message, using `config.url`, `config.dbLabel` and `config.samplesLabel`, and `withDetails()` when there is a technical cause (contracts/operator.md → Messages, research R12)
- [X] T059 [US3] Finish `src/main.ts` (contracts/operator.md, research R10, R12):
  - Wrap the start-up order in `try`/`catch`: on error, print `describeStartError(error, config)` to stderr and `process.exit(1)`. If `readConfig()` fails, use `unexpected()` with details
  - After `migrate()`, if `loadedSamples` is a number, print `firstStart(n)` before `running`
  - Listen errors arrive as an `'error'` event on the server that `serve()` returns: handle them the same way (`EADDRINUSE` → `port-busy`, `EACCES` → `port-denied`), close the database, exit 1
  - On `SIGINT`, `SIGTERM` and `SIGHUP` (`process.once`): `server.close()`, `server.closeAllConnections()`, `db.close()`, print `stopped()`, `process.exit(0)`
  - On `uncaughtException` and `unhandledRejection`: print `withDetails(unexpected(), error)` to stderr, exit 1
  - A read error while the store runs does not stop it (the page route handles it, T042)
- [X] T060 [P] [US3] Finish `bin/start.mjs`: before anything else, read the major version from `process.versions.node`; if it is below 26, print the `old-node` text with the full version (a plain-JS copy of `oldNode()`) to stderr and `process.exit(1)` (contracts/operator.md → "The entry")
- [X] T061 [P] [US3] Create `Start Kettlebird.command` at the repo root, a `#!/bin/bash` script, then `chmod +x "Start Kettlebird.command"`. In this order (contracts/operator.md → "The launcher"):
  1. `cd "$(dirname "$0")"`
  2. If `command -v node` fails: print the `no-node` text, `read -r _`, `exit 1`
  3. If `node_modules/` is missing: print the getting-ready text, run `npm ci --omit=dev`; if it fails: print the `install-failed` text, `read -r _`, `exit 1`
  4. Run `node bin/start.mjs` (not `exec`, so the script can see the exit code)
  5. If the exit code is not 0: print `Press Return to close this window.`, `read -r _`, and exit with that code
- [X] T062 [P] [US3] Create `OWNERS-GUIDE.md` at the repo root, in plain words for a person who is not a developer, with the 6 parts of `contracts/operator.md` → "The owners' guide", each as numbered steps with one action for each step: 1 Before the first start (install Node.js 26 LTS from https://nodejs.org; where the store folder is), 2 Start the store (double-click `Start Kettlebird.command`, then open `http://localhost:4545`), 3 Stop the store (close the Terminal window, or press Control-C), 4 Make a copy of the store data (a warning before the copy step: never copy the `data` folder while the store runs; then copy the whole `data` folder, with the date in the copy's name), 5 Put a copy back (stop, rename `data` to `data-old`, copy the backup in as `data`, start, check the products, delete `data-old`), 6 If something goes wrong (what `port-busy`, `db-unreadable` and `old-node` mean, in the words the store prints; if macOS refuses to open the launcher, ask the developer). No commands for the owners to type (FR-018, FR-019, FR-020)

**Checkpoint**: `npm test` passes all process tests. A double-click on `Start Kettlebird.command` starts the store, and closing the window stops it.

---

## Phase 6: User Story 4 — See the teapots and cups (Priority: P3)

**Goal**: Teapots and cups show in their own group "Teapots and cups", after "Herbal tea", with a price for one item and a stock mark.

**Independent Test**: Start the store with one teapot and one cup in the sample products. Open the store. Check that both show in a "Teapots and cups" group, after "Herbal tea".

**Note**: `src/catalog/groups.ts` already holds `teaware`, because the database rule needs all 5 codes (T015, T020). So T063 and T064 can pass at once. This story's real work is the sample data, and the tests that guard it.

### Tests for User Story 4

- [X] T063 [P] [US4] Add to `tests/unit/price.test.ts`: `groupByCode('teaware').unit` is `each`, so a teapot at 1290 reads `1 290 Kč each` and at 12490 reads `12 490 Kč each` (FR-006, contracts/store-page.md → Price text)
- [X] T064 [P] [US4] Write `tests/integration/teaware.test.ts` with `openTempStore()`: a set with one herbal tea, a teapot (`teaware`, `priceCzk` 1290, stock 3) and a cup (`teaware`, `priceCzk` 249, stock 0). Check: `<h2 id="group-teaware">Teapots and cups</h2>` comes after the `Herbal tea` heading; both items are in that section with `<span class="unit">each</span>`; the cup shows `<p class="stock stock-out">Out of stock</p>` (user story 4 scenarios 1 and 2)
- [X] T065 [P] [US4] Write `tests/e2e/teaware.spec.ts` (all 4 projects, shipped samples): the last `<h2>` is `Teapots and cups`, right after `Herbal tea`; each product in it has a price that ends in `each` and a stock mark
- [X] T066 [P] [US4] Add to `tests/unit/shipped-samples.test.ts`: at least 2 products in `teaware` (FR-021, data-model.md; that one is a teapot and one is a cup is a review check, T072)

### Implementation for User Story 4

- [X] T067 [P] [US4] Create the teaware photos in `samples/photos/` with the same one-off script method as T039 (a gray-blue background for `teaware`), for example `cast-iron-teapot.png`, `yixing-clay-teapot.png`, `porcelain-cup.png`; add one row for each to `samples/photos/CREDITS.md`
- [X] T068 [US4] Add the teaware to `samples/products.json`: `Cast-iron teapot` (`priceCzk` 1290, stock 3, text "Holds 0.8 l. Keeps the tea hot for a long time."), `Yixing clay teapot` (`priceCzk` 12490, stock 1), `Porcelain cup` (`priceCzk` 249, stock 0), all with `group: "teaware"`, a `photo` and a short text (FR-021) (depends on T067)

**Checkpoint**: All 4 user stories work. The shipped store shows 5 groups.

---

## Phase 7: Polish and cross-cutting concerns

**Purpose**: Speed, safety guards, and the full validation of `quickstart.md`.

- [X] T069 [P] Write `tests/integration/speed.test.ts` (SC-003, plan.md "Performance Goals"): with `openTempStore()` and 100 products (20 in each group, each with a `TINY_PNG` photo), time `app.request('/')`, and also time it on the shipped `samples/`. Each must answer in under 2 000 ms. Print the time with `t.diagnostic()`, next to the 100 ms goal for the server alone
- [X] T070 [P] Write `tests/unit/html-safety.test.ts` (research R4, R15): read every file in `src/` and fail if a file has `raw(`, `hono/jsx`, `hono/css`, `dangerouslySetInnerHTML`, `<script`, or ` style=`. Read every file in `public/` and fail on `<script` and on `url(http`
- [X] T071 [P] Check the color contrast in `public/styles.css`: compute the contrast ratio of every text color on its background and fix any pair below 4.5 : 1. Write each pair and its ratio in a comment at the top of the file (contracts/store-page.md → Accessibility rules)
- [X] T072 Review the shipped samples in `samples/products.json` and `samples/photos/CREDITS.md`: at least 1 teapot and at least 1 cup (data-model.md says this is a review check, not a test); every photo file has a CREDITS row; every photo is plain shapes made for this project (research R7)
- [ ] T073 Run quickstart part B from `specs/001-store-catalog/quickstart.md`, in this order: `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:e2e`. Each must exit with code 0. Fix the code, not the test, unless the test contradicts a contract
- [X] T074 Run quickstart part C by hand from `specs/001-store-catalog/quickstart.md`, steps 1 to 7, with `KETTLEBIRD_DB="$TMPDIR/kb-check/kettlebird.db"`. If port 4545 is busy, use another `PORT` for every step and report it. Fix every difference from the expected result. Then do part E (delete `$TMPDIR/kb-check`)
- [ ] T075 Manual, needs a person who is not a developer: run quickstart part D (SC-001, SC-004, SC-005, SC-007) with only `OWNERS-GUIDE.md`. Write down each place where the person stopped or asked, and fix `OWNERS-GUIDE.md` before the feature is done

---

## Dependencies and execution order

### Phase dependencies

- **Setup (Phase 1)**: no dependencies. T007 needs T002.
- **Foundational (Phase 2)**: needs Setup. Blocks every user story.
- **US1 (Phase 3)**: needs Foundational. This is the MVP.
- **US2 (Phase 4)**: needs US1 (it adds the stock line to the store page of T040). The spec says "This story builds on story 1".
- **US3 (Phase 5)**: needs US1, because its process tests read product names from the store page. It does not need US2. US2 and US3 touch different files, so they can run in parallel after US1.
- **US4 (Phase 6)**: needs US1 and US2 (its cup scenario needs the stock mark, and T066 edits the same test file as T047).
- **Polish (Phase 7)**: needs every story that you want to ship.

### User story dependencies

```text
Setup ─► Foundational ─► US1 (MVP) ─┬─► US2 ─► US4 ─┐
                                    └─► US3 ────────┴─► Polish
```

### Inside the foundation

1. Tests and helper first: T008 to T012, in parallel.
2. T013, T014, T015 in parallel. Then T016.
3. T017, T018, T019 in parallel (they use T014 to T016). Then T020, then T021.
4. T022 and T024 in parallel. Then T023, then T025.
5. T026, then T027.

### Inside each user story

- Tests first. They must fail before the code that makes them pass (except T063 and T064, see the US4 note).
- Catalog rules (`src/catalog/`) before pages, pages before routes, routes before sample data.
- Finish a story and pass its checkpoint before the next one.

### Files that more than one phase changes

These edits must not run at the same time:

| File | Tasks, in order |
|:--|:--|
| `src/web/app.ts` | T025 → T042 |
| `src/main.ts` | T026 → T059 |
| `bin/start.mjs` | T027 → T060 |
| `src/messages.ts` | T014 → T058 |
| `src/catalog/product.ts` | T016 → T048 |
| `src/web/pages/store-page.ts` | T040 → T049 |
| `public/styles.css` | T024 → T038 → T050 → T071 |
| `samples/products.json` | T043 → T068 |
| `samples/photos/CREDITS.md` | T039 → T067 |
| `tests/unit/shipped-samples.test.ts` | T030 → T047 → T066 |
| `tests/unit/price.test.ts` | T028 → T063 |
| `tests/unit/messages.test.ts` | T009 → T057 |

### Parallel opportunities

- Setup: T003, T004, T005, T006.
- Foundational: T008 to T012 (tests), then the batches in "Inside the foundation".
- US1: T028 to T033 (tests), then T034 to T039.
- US2: T044 to T047, then T050 next to T048 and T049.
- US3: T052 to T057 (after T051), then T060, T061, T062 next to T058 and T059.
- US4: T063 to T067.
- Polish: T069, T070, T071.
- Across stories: US2 and US3, after US1.

---

## Parallel example: User Story 1

```bash
# All US1 tests together:
Task: "Write tests/unit/price.test.ts"
Task: "Write tests/unit/page-model.test.ts"
Task: "Write tests/unit/shipped-samples.test.ts"
Task: "Write tests/integration/store-page.test.ts"
Task: "Write tests/integration/photo-route.test.ts"
Task: "Write tests/e2e/store-page.spec.ts"

# Then the independent US1 files together:
Task: "Create src/catalog/price.ts"
Task: "Create src/catalog/page-model.ts"
Task: "Create public/placeholder.svg"
Task: "Create src/web/pages/closed-page.ts"
Task: "Add the product layout to public/styles.css"
Task: "Create the tea photos in samples/photos/ and CREDITS.md"
```

## Parallel example: User Story 2

```bash
Task: "Write tests/unit/product.test.ts"
Task: "Write tests/integration/stock-mark.test.ts"
Task: "Write tests/e2e/stock.spec.ts"
Task: "Add the stock-0 rule to tests/unit/shipped-samples.test.ts"
```

## Parallel example: User Story 3

```bash
# After the helper tests/process/run-store.ts (T051):
Task: "Write tests/process/start-stop.test.ts"
Task: "Write tests/process/first-start.test.ts"
Task: "Write tests/process/start-errors.test.ts"
Task: "Write tests/process/backup-restore.test.ts"
Task: "Write tests/process/launcher.test.ts"
Task: "Add describeStartError cases to tests/unit/messages.test.ts"

# Then, next to src/messages.ts (T058) and src/main.ts (T059):
Task: "Finish bin/start.mjs with the Node version check"
Task: "Create Start Kettlebird.command"
Task: "Create OWNERS-GUIDE.md"
```

## Parallel example: User Story 4

```bash
Task: "Add teaware cases to tests/unit/price.test.ts"
Task: "Write tests/integration/teaware.test.ts"
Task: "Write tests/e2e/teaware.spec.ts"
Task: "Add the teaware rule to tests/unit/shipped-samples.test.ts"
Task: "Create the teaware photos in samples/photos/"
```

---

## Implementation strategy

### MVP first (user story 1 only)

1. Phase 1: Setup.
2. Phase 2: Foundational. This blocks every story.
3. Phase 3: User story 1.
4. **Stop and check**: `npm test`, `npm run test:e2e`, and `npm start` show the 4 tea groups.
5. A developer can run and show the store now. The owners cannot yet: they need US3.

### Incremental delivery

1. Setup + Foundational → the store starts, with no page yet.
2. + US1 → the tea catalog (MVP).
3. + US2 → stock marks.
4. + US3 → the owners start, stop, and back up the store on their own. From here, the store is ready to hand to the owners.
5. + US4 → teapots and cups. This is a pick from the open questions in the feature note, so it is easy to drop if the owners say no. If you drop it, also change FR-021 (it asks for a teapot and a cup in the samples).
6. Polish → the full quickstart, including the owners' test (T075).

### Parallel team strategy

1. Everyone: Setup + Foundational, then US1.
2. After US1: developer A takes US2, then US4. Developer B takes US3.
3. Everyone: Polish.

---

## Notes

- [P] tasks = different files, no dependency on an unfinished task of the same batch.
- [Story] maps each task to a user story, for traceability.
- Two small changes from the plan's file tree:
  - Test sample sets are written by code in `tests/fixtures/sample-sets.ts`, not kept as fixed `tests/fixtures/samples-*/` folders. So no binary test photos live in the repo, and each case sits next to its test.
  - Sample photos are PNG files, not `*.jpg`. Research R7 allows JPEG or PNG, and PNG can be written with `node:zlib` alone.
- `data/` is git-ignored (T006). Never commit it.
- Commit only when the user asks.
