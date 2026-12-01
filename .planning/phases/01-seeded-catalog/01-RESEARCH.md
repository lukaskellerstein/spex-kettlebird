# Phase 1: Seeded Catalog - Research

**Researched:** 2026-12-01
**Domain:** Walking skeleton for a server-rendered store: Node 26 type stripping, `node:sqlite` (STRICT tables, `PRAGMA user_version` migrations), a validated JSON seed, Hono 4 + `hono/html`, startup and port handling
**Confidence:** HIGH for runtime behaviour (every key claim was run on this machine: Node v26.1.0, npm 11.13.0, SQLite 3.53.0, hono 4.13.23, @hono/node-server 2.1.11, tsc 7.0.2, Playwright 1.65.1). MEDIUM for the structural recommendations, which are judgment built on those facts.

This file builds on `.planning/research/` (STACK, ARCHITECTURE, PITFALLS) and the locked stack in `.claude/CLAUDE.md`. It does not repeat them. It adds phase-specific, plan-ready detail, and it lists where CONTEXT.md decisions (D-01..D-20) override the project research.

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

#### Data in the first migration
- **D-01:** Migration 001 stores every card field now: kind, name, short text,
  photo, tea weight, price, stock. Phase 1 shows only the name, the price and
  the stock. Phase 2 then changes only the view, and needs no migration 002.
  The seed file format is set once, in this phase. — **Reversibility:** costly
  — after real data exists, a change to the 001 shape needs a numbered
  migration and a new seed format.
- **D-02:** The tea weight goes on the offer row (the `variant` row that holds
  price and stock), not on the product row. It is whole grams (`weight_g`, or a
  similar name). It is NULL for teapots and cups. In milestone 009, each size
  of a tea is one more offer row with its own weight, price and stock. —
  **Reversibility:** costly — a move to the product row needs a migration, and
  009 would then need a rewrite, which the data model constraint forbids.
- **D-03:** The price per kg is never stored. Phase 2 computes it from the
  price and the weight at display time, so the two never disagree.
- **D-04:** The data file stores only the final price with VAT included, as
  integer haléře. There is no VAT rate column in 001. If checkout (003) needs
  VAT rates (only if the owners pay VAT), 003 adds them with a migration.

#### Seed products
- **D-05:** The seed has 12 products:

  | Group | Products | Out of stock |
  |:--|:--|:--|
  | Green | 3 | 1 |
  | Black | 3 | 0 |
  | Oolong | 2 | 0 |
  | Herbal | 2 | 1 |
  | Teapots and cups | 2 (1 teapot, 1 cup) | 0 |

  The two out-of-stock products sit in two different groups, so Phase 2 can
  check that each one keeps its place.
- **D-06:** Every tea is loose tea, sold in a **100 g pack**. Every tea has
  `weight_g: 100`. There are no 50 g packs in 001. (User's change to the
  proposal, which had 50 g and 100 g packs.) So the price per kg in Phase 2 is
  the pack price × 10. In 009, the 100 g pack becomes one of the three sizes.
- **D-07:** Teas cost about 150 to 650 Kč per 100 g pack. The teapot costs
  about 1 290 Kč and the cup about 390 Kč. At least one price is 1 000 Kč or
  more, so the thousands separator shows (`1 290 Kč`).
- **D-08:** Each product has a stock number (for example `12` or `0`). The page
  shows only "In stock" or "Out of stock", never the number.
- **D-09:** Names and texts: real tea names (for example Sencha, Darjeeling,
  Tie Guan Yin), with short texts in English. One or two herbal products have a
  Czech name with Czech letters, for example `Máta a meduňka`. This checks that
  UTF-8 works from the seed file to the page.
- **D-10:** Seed photos are free-license photos from Unsplash or Pexels. Each
  one is resized to about 150 KB before it goes into the repo. A `CREDITS.md`
  next to the photos lists the source of each photo. If the download fails,
  the fallback is a script-made picture: a colored tile with the product name.
  The photos go into the data file in this phase. The page shows them in
  Phase 2.
- **D-11:** The order of products in the seed file is the order inside each
  group on the page. The loader stores it as a position number 10, 20, 30, and
  so on, so the back office (007) can put a product in between later. The
  order of the groups is fixed: Green, Black, Oolong, Herbal, Teapots and cups.

#### A bad seed product
- **D-12:** All or nothing. The loader checks the whole seed file first and
  lists every problem. If there is any problem, it loads nothing, and the
  store stops with a non-zero exit code. The store never starts with only part
  of the seed.
- **D-13:** The checks for each seed product:
  1. The kind is one of `green`, `black`, `oolong`, `herbal`, `teaware`.
  2. The price is a whole number of koruna above 0. `129.9`, `-5`, `0` and
     `"189"` (text) fail.
  3. The stock is a whole number, 0 or more.
  4. The name and the short text are not empty. Slugs are unique.
  5. A tea has `weight_g: 100`. A teapot or a cup has no weight.
  6. If a photo is named, the file exists and is at most 300 KB. A product
     with no photo is allowed (Phase 2 shows a placeholder).

  Each failed check prints the product (slug or position in the file), the
  field, the bad value, and what was expected.
- **D-14:** The seed file gives prices in whole koruna (`"price": 249`). The
  loader turns them into haléře (`24900`). The data file repeats the main rules
  as constraints (kind as a foreign key or CHECK, price `INTEGER CHECK > 0`,
  stock `INTEGER CHECK >= 0`, STRICT tables), so a later bad write fails too.
- **D-15:** Once the data file has products, a start does not read the seed
  file at all. It prints one line, for example
  `Seed not loaded: the data file already has 12 products`. So a broken seed
  file cannot stop a store that already has data.
- **D-16:** `npm run seed:reset` is dev only. It deletes all products and loads
  the seed again. Without `--yes`, it prints what it will delete and stops.

#### Start behavior
- **D-17:** The store listens on `127.0.0.1:3000` by default. `HOST` and `PORT`
  change it. `HOST=0.0.0.0 npm start` lets a phone on the same Wi-Fi open the
  store.
- **D-18:** If the port is busy, the store stops with a plain message, for
  example:
  `Port 3000 is in use. Stop the other program, or start with PORT=3001 npm start.`
  It never takes another port without asking.
- **D-19:** The data file is `data/kettlebird.db` in the repo folder, and
  `data/` is gitignored. The path is resolved from the code location
  (`import.meta.url`), not from the current folder, so a start from another
  folder cannot create a second, empty store. `DB_PATH` changes it (tests use
  this with a temp file).
- **D-20:** The start prints these lines (wording may vary a little):

  ```
  Seed loaded: 12 products from seed/catalog.json     (first start only)
  Kettlebird is running at http://127.0.0.1:3000
  Data file: /Users/…/kettlebird/data/kettlebird.db
  Products: 12 (2 out of stock)
  Press Ctrl+C to stop.
  ```

  If the Node version is below 26.1, the store stops before this, with a
  message that names the version it needs.

#### Carried forward (decided before this discussion, not asked again)
- Stack: Node 26 type stripping (no build step), `node:sqlite` `DatabaseSync`
  imported only in `src/db/connection.ts`, Hono ~4.13, `hono/html` templates.
- Data: integer haléře, STRICT tables, product and offer (`variant`) rows kept
  apart, stock as an integer quantity, migrations with `PRAGMA user_version`,
  `journal_mode=DELETE` (never WAL), photos as BLOBs in the data file.
- Seed loads only into an empty data file. No `is_visible` column in 001.
- Page labels are English. CZK with VAT, no decimals, formatted with
  `Intl.NumberFormat('cs-CZ', …)` (the output has U+00A0 spaces).

### Claude's Discretion
- How plain the Phase 1 page is. Default: semantic HTML (one heading per
  group, a list of products) with a very small stylesheet. The card layout
  comes in Phase 2.
- The exact 12 products, their texts, prices (inside the ranges in D-07), and
  stock numbers. The exact photos.
- Column names, seed JSON field names, slug format, and how the 5 groups get
  into the `category` table (migration data or seed).
- The exact wording of startup lines and error messages, if it keeps the
  content of D-12 to D-20.
- The seed file format (JSON is the research default: `seed/catalog.json`).

### Deferred Ideas (OUT OF SCOPE)
- VAT rate per product (12 % tea, 21 % teaware): milestone 003, and only if the
  owners pay VAT.
- How the photo placeholder looks, and the card layout: Phase 2 (a
  `/gsd-ui-phase 2` can set it).
- A guard that stops `seed:reset` and restore while the store runs: the restore
  part is Phase 3. For `seed:reset`, the `--yes` flag is enough in 001.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description (REQUIREMENTS.md) | Research Support |
|----|-------------------------------|------------------|
| OPS-01 | Owner starts the store with one command, and sees the store address, the path of the data file, and the product count | Pattern 1 (plain-JS `src/start.js` guard + `main()`), Pattern 6 (listen + busy port), Code Example "startup lines". Verified: `serve()` callback gives the real port; `EADDRINUSE` arrives as an `'error'` event |
| DATA-01 | First start shows sample teas, teapots and cups from a seed file in the repo, at least one out of stock | Pattern 3 (seed format), Pattern 4 (`seedIfEmpty` in one transaction), suggested 12-product list (D-05) |
| DATA-02 | A restart never adds, changes or removes products | Pattern 4: seed only when `COUNT(*) FROM product = 0` (D-15); integration test restarts twice and compares a row dump |
| DATA-03 | Every product in the data file shows; a wrong kind or price is refused at load and never drops off silently | Pattern 3 (validator, all-or-nothing), Pattern 2 (STRICT + CHECK + FK), Pattern 5 (startup integrity check), Pitfall 1 ("189" passes STRICT), card-count == DB-count test |
| CAT-01 | Five groups in order Green, Black, Oolong, Herbal, Teapots and cups | Pattern 2 (`category` rows with `position` inserted by migration 001), Pattern 7 (headings from `labels.ts`) |
| CAT-03 | Name of each product shown | Pattern 7 (`hono/html` escapes; verified with `<b>` and `&`), UTF-8 check with `Máta a meduňka` |
| CAT-06 | Products in a group in the owners' order, the same on every load | D-11 positions 10, 20, 30; `UNIQUE(kind, position)`; `ORDER BY c.position, p.position, p.id` |
| PRICE-01 | CZK, VAT included, no decimals (`1 290 Kč`) | `formatCzk()` with `maximumFractionDigits: 0`; verified output `"1 290 Kč"` with U+00A0 |
| STOCK-01 | "In stock" / "Out of stock" as text | Service derives `inStock = any variant stock_qty > 0`; view prints text only, never the number (D-08) |
</phase_requirements>

## Project Constraints (from CLAUDE.md)

From `.claude/CLAUDE.md` (project), `~/.claude/CLAUDE.md` (user) and `.claude/rules/worktree.md`:

- **Never commit** to git unless the user asks. GSD commit helpers are blocked in auto mode; list commits for the user instead (user memory).
- **Stay in this worktree.** Never touch the main checkout or sibling worktrees. Parallel worktrees can fight over a port: tests must use a temp data file and a free port.
- **GSD workflow:** file edits only through a GSD command (execute-phase for this work).
- **Stack is locked:** Node 26 type stripping (`node src/...ts`, no build step); `node:sqlite` `DatabaseSync` (not `new Database()`); Hono `~4.13` (not the 5 RC); `@hono/node-server` 2.1.x; `hono/html` tagged templates (no `.tsx`/JSX); `node:test` for unit tests; Playwright 1.65.1 for e2e; `tsc --noEmit` (TS 7.0.2) only for checking.
- **Forbidden:** WAL mode; `.tsx`; `enum`, value `namespace`, parameter properties, decorators; tsconfig `paths`; floats for money; sharp/image processing; ORMs/query builders; nodemon/ts-node/tsx/dotenv; ESLint in 001; Docker/PM2/systemd; seeding on every start.
- **Required:** integer haléře; `Intl.NumberFormat('cs-CZ', { style: 'currency', currency: 'CZK', maximumFractionDigits: 0 })`; `journal_mode = DELETE`; `"types": ["node"]` in tsconfig; imports with `.ts` extension; `import type` for type-only imports; `engines.node: ">=26.1.0"`; seed only into an empty DB; `npm run seed:reset` dev-only and clearly named.
- **No validation library in 001** (hand-written seed checker). **No image library in 001** (seed photos committed pre-resized).
- **Currency:** CZK only. **Hosting:** none (developer machine).

## Summary

Phase 1 is a vertical slice: `npm start` → plain-JS Node-version guard → `main()` → resolve the data path from the code location → create `data/` → open `DatabaseSync` with `journal_mode=DELETE` and a 5 s busy timeout → run numbered migrations by `PRAGMA user_version` → validate and load the seed only if the product table is empty → integrity check → Hono app on `127.0.0.1:3000` → one server-rendered page grouped by kind. Every piece of that chain was run on this machine today, and the results drove several concrete corrections to the project research.

The most important new findings: (1) a STRICT `INTEGER` column **accepts the text `"189"`** and stores it as the integer 189, because STRICT only rejects values that cannot be converted losslessly. So D-13's "`"189"` (text) fails" must be enforced in the TypeScript validator with `typeof price === 'number'`; the database will not catch it. (2) `node:sqlite` rows have a **null prototype**, so `assert.deepStrictEqual(row, {...})` fails; tests must spread rows (`{ ...row }`). (3) A busy port is reported as an `'error'` event on the `http.Server` that `serve()` returns; with no listener, Node prints a raw stack trace and exits. (4) `npm run seed:reset --yes` **does not pass `--yes`** to the script (npm eats it as its own config flag); the user must type `npm run seed:reset -- --yes`, so the script should accept both. (5) Chromium **cannot launch inside the Claude Code sandbox** (`bootstrap_check_in ... Permission denied (1100)`); it passes outside the sandbox. So the browser e2e test needs a non-sandboxed run, and the main automated proof should be a `node:test` integration test that spawns the real store on `PORT=0`.

Three CONTEXT decisions change the project ARCHITECTURE.md sketch: the weight is on `variant` (D-02), there is no `is_visible` column, and price must be `> 0`, not `>= 0` (D-14). This research also recommends the `category` table keyed by the kind text (`'green'` etc.), filled by migration 001 and holding no display name: headings come from a new `src/web/labels.ts`, which Phase 2 (PAGE-05) then grows into the single labels file.

**Primary recommendation:** Build the slice in this order: scaffold + guard + config + DB/migration 001 (full D-01 schema) + seed loader with the full D-13 validator + the 12-product seed **without photos** + catalog page + startup lines. Then add busy-port handling, `seed:reset`, the integrity check and tests. Add photos (download or tile fallback, `CREDITS.md`, BLOB load) last, because D-13.6 makes photos optional and the page does not show them until Phase 2.

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| Node version check (D-20) | Process entry (`src/start.js`, plain JS) | — | Must run before any `.ts` or `node:sqlite` import can fail on an old Node |
| Config: HOST, PORT, DB_PATH, SEED_PATH | API / Backend (`src/config.ts`) | — | Read once from env; paths resolved from `import.meta.dirname` (D-19) |
| Schema, constraints, migrations | Database / Storage (`src/db/`) | — | STRICT + CHECK + FK repeat the seed rules (D-14); `user_version` tracks the schema |
| Seed validation (D-12, D-13) | API / Backend (`src/seed/seed.validate.ts`) | Database (constraints as a second net) | Text-vs-number checks can only happen in code (STRICT accepts `"189"`) |
| Seed load (D-15, D-16) | API / Backend (`src/seed/seed.ts`) | Database (one transaction) | All-or-nothing: validate first, then one `BEGIN IMMEDIATE` transaction |
| Catalog read model (groups, order, inStock, price text) | API / Backend (`src/catalog/catalog.service.ts`) | Database (one ordered JOIN) | Business rules live in a pure function, unit-tested without HTTP |
| Page HTML (escaped) | Frontend Server (SSR) (`src/catalog/catalog.view.ts`, `src/web/layout.view.ts`) | — | Server-rendered, no client JS; `hono/html` escapes every value |
| Startup lines, busy port, shutdown | Process entry (`src/main.ts`) | — | Composition root owns the order of startup and every plain-language failure |
| Photos into BLOBs | Database / Storage (`image` table) | API (seed loader reads files) | One data file (PROJECT constraint); the page shows them in Phase 2 |

## Standard Stack

The stack is locked in `.claude/CLAUDE.md`. Versions were re-checked today against the npm registry (`npm view`, `dist-tags.latest`) and installed into `$TMPDIR` for the experiments in this file.

### Core
| Library | Version | Purpose | Why Standard |
|---------|---------|---------|--------------|
| Node.js | 26.1.0 on the machine (`node --version`) | Runtime, type stripping, `node:sqlite`, `node:test` | Locked [VERIFIED: local run] |
| `node:sqlite` (`DatabaseSync`) | built in; SQLite 3.53.0 | The one data file | Locked; no native addon [VERIFIED: local run] |
| hono | 4.13.23 (`latest`), pin `~4.13.23` | Routing, `c.html`, `hono/html`, `hono/secure-headers` | Locked [VERIFIED: npm registry + local run] |
| @hono/node-server | 2.1.11 (`latest`), pin `~2.1.11` | `serve()` on `node:http` | Locked [VERIFIED: npm registry + local run] |

### Supporting (dev only)
| Library | Version | Purpose | When to Use |
|---------|---------|---------|-------------|
| typescript | 7.0.2 | `npm run check` = `tsc --noEmit` | Every plan's verify step [VERIFIED: tsc 7.0.2 exit 0 on a skeleton importing `node:sqlite`, `hono`, `hono/html`, `@hono/node-server`, using `import.meta.dirname` and `import.meta.main`] |
| @types/node | 26.6.11 | Types incl. `node:sqlite`, `ImportMeta.main` | Required for `tsc` (`"types": ["node"]`) [VERIFIED: `@types/node/web-globals/importmeta.d.ts` declares `dirname: string; filename: string; main: boolean;`] |
| @playwright/test | 1.65.1 | One browser e2e spec | Needs Chromium revision `1255`, which is **already in** `~/Library/Caches/ms-playwright/chromium-1255` [VERIFIED: `playwright-core/browsers.json` + cache listing] |

### Alternatives Considered
None. The stack is locked; alternatives are documented in `.planning/research/STACK.md`.

**Installation:**
```bash
npm install hono@~4.13.23 @hono/node-server@~2.1.11
npm install -D typescript@~7.0.2 @types/node@~26.6.11 @playwright/test@1.65.1
# Chromium 1255 is already cached on this machine; `npx playwright install chromium` is a no-op here.
```

## Package Legitimacy Audit

The GSD `package-legitimacy check` seam returned `SUS` for all five packages, but **every signal was `null`** (`exists: null`, `publishedAt: null`, `weeklyDownloads: null`, `repoUrl: null`). The seam's lookup failed, so it gives **no observation**, not a finding. Per protocol the packages carry the SUS tag. Direct registry checks today:

| Package | Registry | Age (first publish) | Downloads (last week) | Source Repo | Install scripts | Seam verdict | Disposition |
|---------|----------|---------------------|-----------------------|-------------|-----------------|--------------|-------------|
| hono | npm | 2021-12-14 | 108,092,700 | github.com/honojs/hono | none | SUS (lookup failed) | Flagged: planner adds one `checkpoint:human-verify` before the first `npm install` |
| @hono/node-server | npm | 2023-01-07 | 97,981,966 | github.com/honojs/node-server | none | SUS (lookup failed) | Same checkpoint |
| typescript | npm | 2012-10-01 | 416,637,331 | github.com/microsoft/TypeScript | none | SUS (lookup failed) | Same checkpoint |
| @types/node | npm | 2016-05-17 | 631,624,775 | github.com/DefinitelyTyped/DefinitelyTyped | none | SUS (lookup failed) | Same checkpoint |
| @playwright/test | npm | 2020-09-24 | 130,948,712 | github.com/microsoft/playwright | none | SUS (lookup failed) | Same checkpoint |

**Packages removed due to [SLOP] verdict:** none.
**Packages flagged as suspicious [SUS]:** all five, only because the seam's lookup failed. `npm view` shows mature packages with official repositories and no `postinstall`/`install` scripts. The user already locked these exact versions in CLAUDE.md. One human-verify checkpoint before the first install covers all five.

## Architecture Patterns

### System Architecture Diagram

```
 npm start
   │
   ▼
 src/start.js (plain JS) ── Node < 26.1? ──► stderr "Kettlebird needs Node.js 26.1 or newer…" → exit 1
   │ ok
   ▼
 main()  [src/main.ts]
   │  config: HOST (127.0.0.1), PORT (3000), DB_PATH (abs, from import.meta.dirname), SEED_PATH
   ▼
 mkdir data/ ─► openDb()  (DatabaseSync, timeout 5000, PRAGMA journal_mode=DELETE)
   ▼
 migrate()  user_version < N? ─► run NNN_*.sql in BEGIN IMMEDIATE … set user_version … COMMIT
   │        user_version > newest file? ──► "data file is from a newer Kettlebird" → exit 1
   ▼
 product count == 0 ?
   ├─ yes ─► read seed/catalog.json (strict UTF-8) ─► validate ALL (D-13)
   │           ├─ problems ──► print every problem, "Nothing was loaded." → exit 1
   │           └─ ok ─► one transaction: images → products → variants ─► "Seed loaded: 12 products …"
   └─ no ──► "Seed not loaded: the data file already has N products" (seed file never read)
   ▼
 integrity check: PRAGMA foreign_key_check + products without an offer row
   │        any? ──► name them → exit 1
   ▼
 createApp({ db }) ─► serve({ hostname, port })
   ├─ 'error' EADDRINUSE ──► "Port 3000 is in use. Stop the other program, or start with PORT=3001 npm start." → exit 1
   └─ listening ──► "Kettlebird is running at …", "Data file: …", "Products: 12 (2 out of stock)", "Press Ctrl+C to stop."
   ▼
 GET /  ─► catalog.routes ─► catalog.service.getCatalogPage(db)
              ─► catalog.repo: one SELECT … JOIN category JOIN variant ORDER BY c.position, p.position, p.id, v.id
              ─► buildCatalogPage(rows): groups, inStock, formatCzk
          ─► catalog.view + layout (hono/html, escaped) ─► 200 text/html; charset=UTF-8, Cache-Control: no-cache
 SIGINT/SIGTERM ─► server.close() ─► db.close() ─► exit 0
```

### Recommended Project Structure (Phase 1 only)

```
package.json             # "type": "module", engines, scripts (see Code Examples)
tsconfig.json            # STACK.md block; include src, scripts, tests
.gitignore               # + data/, backups/, *.db, *.db-journal, *.db-wal, *.db-shm, test-results/, playwright-report/
.nvmrc                   # 26
playwright.config.ts
seed/
├── catalog.json         # 12 products (D-05), field names below
└── images/              # pre-resized photos + CREDITS.md (last plan)
src/
├── start.js             # PLAIN JS: Node version guard, then import('./main.ts') and call main()
├── main.ts              # composition root; `if (import.meta.main) await main()` so `node --watch src/main.ts` works
├── app.ts               # createApp({ db }) → Hono app (testable with app.request)
├── config.ts            # env → { host, port, dbPath, seedPath }; plain errors for a bad PORT
├── db/
│   ├── connection.ts    # ONLY importer of node:sqlite; openDb(), tx(), type Db
│   ├── migrate.ts       # user_version runner
│   └── migrations/001_catalog.sql
├── seed/
│   ├── seed.validate.ts # pure: (json, photoDir) → { products } | { problems: string[] }
│   └── seed.ts          # seedIfEmpty(db, seedPath), resetAndSeed(db, seedPath)
├── catalog/
│   ├── kinds.ts         # KINDS = ['green','black','oolong','herbal','teaware'] as const
│   ├── catalog.repo.ts  # SQL only
│   ├── catalog.service.ts # buildCatalogPage(rows) — pure
│   ├── catalog.routes.ts  # GET /
│   └── catalog.view.ts
├── shared/money.ts      # formatCzk(halere), korunaToHalere(kc)
└── web/
    ├── labels.ts        # English labels: group headings, "In stock", "Out of stock" (Phase 2 grows it: PAGE-05)
    └── layout.view.ts   # <!doctype html>, <html lang="en">, <meta charset="utf-8">, tiny inline <style>
scripts/
├── seed-reset.ts        # dev only (D-16)
└── make-tile-photos.ts  # dev only, fallback photos (D-10) — only if downloads fail
tests/
├── unit/*.test.ts       # node:test: validator, money, service, migrate, seed, app.request('/')
├── integration/*.test.ts# node:test: spawn src/start.js with DB_PATH temp + PORT=0
└── e2e/catalog.spec.ts  # Playwright (run outside the sandbox)
```

### Deltas from `.planning/research/ARCHITECTURE.md` (the planner must use these, not the sketch)

| ARCHITECTURE.md says | Phase 1 uses | Why |
|----------------------|--------------|-----|
| Leave weight out of 001 (`size_grams` in 009) | `variant.weight_g INTEGER` (NULL for teaware) | D-02 |
| `product.is_visible` | no such column | CONTEXT "Carried forward": no `is_visible` in 001 |
| `price_halere CHECK (>= 0)` | `CHECK (price_halere > 0)` | D-14 (price above 0) |
| `category(id, slug, name, position)` seeded from catalog.json | `category(kind TEXT PRIMARY KEY, position INTEGER NOT NULL UNIQUE)` inserted by migration 001; headings in `src/web/labels.ts` | Discretion; groups are fixed (D-11), so they are schema data. Keeping heading text out of the DB avoids two homes for labels once PAGE-05 lands |
| `product.description` | `product.short_text` (seed field `text`) | Naming only; matches the CONTEXT wording "short text" |
| `variant.label`, `variant.position` | omitted; 009 can order variants by `weight_g`. Add `UNIQUE(product_id, weight_g)` | Fewer speculative columns. `weight_g` already identifies a size |
| `korunaToHalere = Math.round(kc * 100)` | `kc * 100` after the validator has proven `Number.isSafeInteger(kc) && kc > 0` | Rounding would hide a bad seed value; the validator refuses it instead |
| `formatCzk` with `maximumFractionDigits: 2` | `maximumFractionDigits: 0` | PRICE-01 "no decimals"; CLAUDE.md formatter |
| Startup migrator takes a backup before migrating | Not in Phase 1 | Only migration 001 exists, and it runs on an empty file. Backup arrives in Phase 3; the pre-migration backup belongs with the first real migration (002+) |
| Pitfall 5: "a normal start must fail if the DB is missing" | Create the file on first start; path from code location; print the absolute path | D-19 + D-20 decide this; the wrong-folder risk is removed by `import.meta.dirname` |

### Pattern 1: Plain-JS entry with a Node version guard (D-20)

**What:** `npm start` runs `node src/start.js`. That file has no TypeScript syntax and no static imports, so it parses on any Node. It checks `process.versions.node`, then `await import('./main.ts')` and calls `main()`.
**Why not a check inside `main.ts`:** ESM links all static imports before any code runs. On an old Node, `.ts` loading or `node:sqlite` linking fails before a check in `main.ts` could print anything [ASSUMED: no older Node is installed on this machine to falsify it; `which -a node` shows only v26.1.0].
**Verified:** On Node 26.1.0, `node start.js` → dynamic `import('./src/main2.ts')` works, and `import.meta.main` is `false` when imported and `true` when run as `node src/main2.ts` [VERIFIED: local run]. A `prestart` script also works (`npm start` ran `prestart` first, and `FAKE_NODE_VERSION=22.4.0` stopped with exit 1) [VERIFIED: local run with npm 11.13.0], but it adds a second `> prestart` banner, and `node --watch` would skip it. Prefer `src/start.js`.

```js
// src/start.js — plain JavaScript on purpose. Runs on any Node before TypeScript is involved.
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 26 || (major === 26 && minor < 1)) {
  console.error(`Kettlebird needs Node.js 26.1 or newer. This computer has Node.js ${process.versions.node}.`);
  process.exit(1);
}
const { main } = await import('./main.ts');
await main();
```
Also set `"engines": { "node": ">=26.1.0" }` and `.nvmrc`. Optionally add `.npmrc` with `engine-strict=true` so `npm ci` refuses an old Node early [ASSUMED].

### Pattern 2: Migration 001 (full D-01 shape)

```sql
-- src/db/migrations/001_catalog.sql   (the runner wraps it in BEGIN IMMEDIATE … COMMIT and sets user_version)
CREATE TABLE category (
  kind     TEXT    NOT NULL PRIMARY KEY,           -- 'green' | 'black' | 'oolong' | 'herbal' | 'teaware'
  position INTEGER NOT NULL UNIQUE                 -- group order on the page
) STRICT;

INSERT INTO category (kind, position) VALUES
  ('green', 10), ('black', 20), ('oolong', 30), ('herbal', 40), ('teaware', 50);

CREATE TABLE image (
  id           INTEGER PRIMARY KEY,
  content_type TEXT    NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
  sha256       TEXT    NOT NULL UNIQUE,
  bytes        BLOB    NOT NULL
) STRICT;

CREATE TABLE product (
  id         INTEGER PRIMARY KEY,
  kind       TEXT    NOT NULL REFERENCES category(kind),
  slug       TEXT    NOT NULL UNIQUE CHECK (length(slug) > 0),
  name       TEXT    NOT NULL CHECK (length(trim(name)) > 0),
  short_text TEXT    NOT NULL CHECK (length(trim(short_text)) > 0),
  image_id   INTEGER REFERENCES image(id),          -- NULL = no photo (Phase 2 placeholder)
  position   INTEGER NOT NULL,
  UNIQUE (kind, position)
) STRICT;

CREATE TABLE variant (                              -- the "offer row": one per product in 001; one per size in 009
  id           INTEGER PRIMARY KEY,
  product_id   INTEGER NOT NULL REFERENCES product(id) ON DELETE CASCADE,
  weight_g     INTEGER CHECK (weight_g IS NULL OR weight_g > 0),   -- 100 for teas, NULL for teaware (D-02, D-06)
  price_halere INTEGER NOT NULL CHECK (price_halere > 0),           -- VAT included (D-04, D-14)
  stock_qty    INTEGER NOT NULL CHECK (stock_qty >= 0),             -- (D-08, D-14)
  UNIQUE (product_id, weight_g)
) STRICT;

CREATE INDEX variant_product ON variant(product_id);
```

All of these constraints were exercised on Node 26.1.0 / SQLite 3.53.0 [VERIFIED: local run, `sq1.ts`]:

| Write | Result |
|-------|--------|
| `price_halere = 199.9` (REAL) | `cannot store REAL value in INTEGER column variant.price_halere` (errcode 3091) |
| `price_halere = 0` | `CHECK constraint failed: price_halere > 0` (275) |
| `price_halere = 'abc'` | `cannot store TEXT value in INTEGER column` (3091) |
| **`price_halere = '189'`** | **ACCEPTED, stored as integer 189** |
| `stock_qty = -1` | `CHECK constraint failed: stock_qty >= 0` (275) |
| `kind = 'white'` | `FOREIGN KEY constraint failed` (787) |
| duplicate `(kind, position)` | `UNIQUE constraint failed: product.kind, product.position` (2067) |
| `name = ''` | `CHECK constraint failed: length(name) > 0` (275) |
| duplicate `(product_id, weight_g=100)` | `UNIQUE constraint failed` (2067) |
| two rows with `weight_g = NULL` for one product | ACCEPTED (NULLs are distinct in UNIQUE) |
| integer bound from a JS `number` (`24900`) | stored as `typeof = 'integer'` in the STRICT table |

SQLite's own rule explains the `'189'` row: "SQLite attempts to coerce the data into the appropriate type using the usual affinity rules … If the value cannot be losslessly converted in the specified datatype, then an SQLITE_CONSTRAINT_DATATYPE error is raised." [CITED: sqlite.org/stricttables.html]

**Migration runner rules** (all verified behaviours of `node:sqlite` on 26.1.0):
- `PRAGMA user_version` is transactional: set to 7 inside `BEGIN IMMEDIATE` then `ROLLBACK` → it reads 0 again; after `COMMIT` it reads the new value [VERIFIED: local run]. So set `user_version` inside the same transaction as the migration SQL.
- `db.exec()` with several statements stops at the first failure, **leaves the transaction open** (`db.isTransaction === true`), and the earlier statements in that `exec` are undone only by the `ROLLBACK` [VERIFIED: local run]. The `tx()` helper must always `ROLLBACK` in `catch`.
- Files match `/^(\d{3})_[a-z0-9_]+\.sql$/`; numbers must be 1..N with no gaps. If `user_version` > N, stop: "This data file was made by a newer version of Kettlebird (schema N2). Update the code first." (prevents an old checkout from running on a newer file).
- Resolve the folder with `join(import.meta.dirname, 'migrations')`, never `process.cwd()`.

### Pattern 3: Seed file format and validator (D-12, D-13, D-14)

**Format (prescriptive; field names from CONTEXT "Specific Ideas"):**
```json
{
  "products": [
    { "kind": "green", "slug": "sencha-fukujyu", "name": "Sencha Fukujyu",
      "text": "Bright, grassy Japanese green tea with a sweet finish.",
      "photo": "sencha-fukujyu.jpg", "weight_g": 100, "price": 249, "stock": 12 },
    { "kind": "teaware", "slug": "kyusu-teapot", "name": "Kyusu teapot, 350 ml",
      "text": "Japanese side-handle clay teapot with a fine built-in strainer.",
      "price": 1290, "stock": 3 }
  ]
}
```

**Validator rules** (collect *every* problem, never stop at the first):

| Field | Rule | Notes |
|-------|------|-------|
| file | read as bytes; `new TextDecoder('utf-8', { fatal: true }).decode(buf)`; then `JSON.parse` | Verified: invalid UTF-8 throws `ERR_ENCODING_INVALID_ENCODED_DATA`; a UTF-8 BOM is stripped by `TextDecoder` (a plain `buf.toString()` + `JSON.parse` **fails** on a BOM) [VERIFIED: local run] |
| top level | object with a `products` array, at least 1 item | |
| unknown keys | refuse any key outside `kind, slug, name, text, photo, weight_g, price, stock` | Catches typos like `"stok"` or `"foto"` that would otherwise drop data without a word (DATA-03) |
| `kind` | one of `KINDS` | D-13.1 |
| `slug` | string matching `/^[a-z0-9]+(?:-[a-z0-9]+)*$/`, unique in the file | D-13.4; slug is the product's stable key for later milestones |
| `name`, `text` | `typeof === 'string'` and `trim().length > 0` | D-13.4 |
| `price` | `typeof price === 'number' && Number.isSafeInteger(price) && price > 0` | D-13.2. Verified `JSON.parse` results: `129.9` → not an integer; `"189"` → string; `-5`, `0` → fail the `> 0` test; `129.0` and `1e3` parse to the integers 129 and 1000 and pass (acceptable: same value) [VERIFIED: local run] |
| `stock` | `typeof === 'number' && Number.isSafeInteger(stock) && stock >= 0` | D-13.3 |
| `weight_g` | tea kinds: must be exactly `100`; `teaware`: key must be absent (or `null`) | D-13.5, D-06 |
| `photo` | optional; string matching `/^[a-z0-9][a-z0-9-]*\.(jpg|jpeg|png|webp)$/`; file `seed/images/<photo>` exists; size ≤ 300 × 1024 bytes; magic bytes match the type (JPEG `ff d8 ff`, PNG `89 50 4e 47`, WebP `RIFF....WEBP`) | D-13.6. The regex also blocks path traversal (`../`) |

**Message shape** (D-13: product = slug or position in the file, field, bad value, expected):
```
Seed file seed/catalog.json has 3 problems. Nothing was loaded.
  - product 4 (darjeeling-first-flush), price: got 129.9, expected a whole number of koruna above 0
  - product 7 (no slug), kind: got "white", expected one of green, black, oolong, herbal, teaware
  - product 9 (mata-a-medunka), price: got "189" (text), expected a whole number of koruna above 0
```
Use `JSON.stringify(value)` to print the bad value, so a string shows its quotes and `"189"` is visibly text. Then exit with code 1.

### Pattern 4: `seedIfEmpty` and `resetAndSeed`

- `seedIfEmpty(db, seedPath)`: if `SELECT COUNT(*) AS n FROM product` > 0 → return `{ loaded: false, existing: n }` **without touching the seed file** (D-15). Otherwise read → validate → on problems throw a `SeedError` carrying all problems → on success run one `tx()`: for each product insert the image (if any; `sha256` via `node:crypto` `createHash('sha256')`), then the product, then exactly one variant.
- Positions: per group, in file order, 10, 20, 30 … (D-11).
- `resetAndSeed(db, seedPath)` (used by `scripts/seed-reset.ts`): **validate first**, then in one transaction `DELETE FROM variant; DELETE FROM product; DELETE FROM image;` and insert. A broken seed must never leave an empty store.
- `seed-reset.ts` without `--yes`: print "This deletes N products from <absolute path> and loads seed/catalog.json again. Run `npm run seed:reset -- --yes` to do it." and exit 0. Accept both `process.argv.includes('--yes')` and `process.env.npm_config_yes === 'true'`, because **`npm run seed:reset --yes` gives the script no `--yes` argument and sets `npm_config_yes=true` instead** [VERIFIED: local run with npm 11.13.0: `argv: []  npm_config_yes: true` vs `-- --yes` → `argv: ["--yes"]`].

### Pattern 5: Startup integrity check (DATA-03 "never drops off the page without a word")

The page query uses inner JOINs, so a product without an offer row or with an unknown kind would vanish. In 001 that can only happen through a manual edit (for example in the `sqlite3` CLI, which does not enforce foreign keys by default [ASSUMED]). Before listening, run:
```sql
PRAGMA foreign_key_check;                                     -- rows like { table:'product', rowid:1, parent:'category', fkid:0 }
SELECT slug FROM product p WHERE NOT EXISTS (SELECT 1 FROM variant v WHERE v.product_id = p.id);
```
If either returns rows, print them by name and exit 1. Verified: with foreign keys switched off, a `kind = 'white'` row went in, and `PRAGMA foreign_key_check` returned `[{ table: 'product', rowid: 1, parent: 'category', fkid: 0 }]` [VERIFIED: local run, `sq3.ts`].

### Pattern 6: Listen, busy port, shutdown (D-17, D-18, D-20)

- `serve({ fetch: app.fetch, hostname, port }, (info) => …)` returns the `http.Server`. The callback's `info` is `{ address: '127.0.0.1', family: 'IPv4', port: 65003 }`, and with `port: 0` it carries the real port the OS picked [VERIFIED: local run]. Print the URL from `info.port`, not from config, so `PORT=0` (tests) prints the real address.
- Busy port: the server emits `'error'` with `code: 'EADDRINUSE', syscall: 'listen', address: '127.0.0.1', port` [VERIFIED: local run]. **Without an `'error'` listener, Node prints `Unhandled 'error' event` with a stack trace and exits 1** [VERIFIED: local run]. Attach `server.once('error', …)` and map `EADDRINUSE` → the D-18 message (and `EACCES` → "Port N needs admin rights; use a port above 1024"), then `db.close()` and `process.exitCode = 1`.
- `PORT`: accept `/^\d+$/` with value ≤ 65535 (0 allowed for tests); anything else → "PORT must be a number from 1 to 65535, got "abc"." and exit 1.
- `HOST=0.0.0.0`: print `http://127.0.0.1:<port>` plus the machine's LAN IPv4 addresses from `os.networkInterfaces()` so the owner can type it on a phone (discretion), and one line that the store is now visible on the local network.
- SIGINT/SIGTERM: `server.close()` → `db.close()` → exit 0. With `journal_mode=DELETE`, a kill between writes leaves only `kettlebird.db`; a `-journal` file exists only during a write transaction [VERIFIED: local run: side files mid-transaction `['t1.db', 't1.db-journal']`, after commit `['t1.db']`].

### Pattern 7: Read model and view

```ts
// catalog.repo.ts — one query, deterministic order (CAT-01, CAT-06)
const SQL = `
  SELECT c.kind, c.position AS kind_position,
         p.id AS product_id, p.slug, p.name, p.short_text, p.image_id, p.position,
         v.id AS variant_id, v.weight_g, v.price_halere, v.stock_qty
  FROM product p
  JOIN category c ON c.kind = p.kind
  JOIN variant  v ON v.product_id = p.id
  ORDER BY c.position, p.position, p.id, v.id`;
```
- `buildCatalogPage(rows)` groups by `kind` in row order, builds one card per product: `{ slug, name, priceText, inStock }`. `inStock = rows for that product .some(stock_qty > 0)`. Price in 001 = the single variant's price (009 will add "from X"). Groups with zero products do not appear, because they have no rows (CAT-02's empty-state is Phase 2, but this falls out for free).
- Headings and stock text come from `labels.ts`:
  ```ts
  export const labels = {
    groupHeading: { green: 'Green', black: 'Black', oolong: 'Oolong', herbal: 'Herbal', teaware: 'Teapots and cups' },
    inStock: 'In stock',
    outOfStock: 'Out of stock',
  } as const satisfies { groupHeading: Record<Kind, string>; inStock: string; outOfStock: string };
  ```
  The heading words `Green`, `Black`, `Oolong`, `Herbal`, `Teapots and cups` are quoted from CONTEXT D-11 and ROADMAP success criterion 2. `satisfies Record<Kind, string>` makes `tsc` fail if a kind has no heading.
- View: `hono/html` escapes every `${}` value. Verified: `<b>Sencha</b> & co` renders as `&lt;b&gt;Sencha&lt;/b&gt; &amp; co`, `Máta a meduňka` passes through as UTF-8, and `c.html()` sends `content-type: text/html; charset=UTF-8` [VERIFIED: local run, `hono1.ts`]. Use `<section>` with `<h2>` per group and a `<ul>` of products, and `data-testid` hooks (`group`, `product`, `price`, `stock`) for tests.
- Set `Cache-Control: no-cache` on the HTML response (stock must never be stale).
- Use the tiny stylesheet inline in `layout.view.ts` (`<style>`). Phase 1 then needs no `serveStatic`. If Phase 2 wants a file, `serveStatic({ root: join(import.meta.dirname, '…') })` with an **absolute** root works, and `/styles.css/../../package.json` returns 404 [VERIFIED: local run].

### Anti-Patterns to Avoid
- **Trusting STRICT to reject text prices:** it stores `'189'` as 189. Validate types in code.
- **`assert.deepStrictEqual(row, { … })` on `node:sqlite` rows:** fails, because rows have a null prototype (`Object.getPrototypeOf(row) === null`) [VERIFIED: local run]. Use `assert.deepStrictEqual({ ...row }, { … })` or map rows to plain objects in the repo.
- **`readFileSync(seed, 'utf8')`:** turns bad bytes into U+FFFD silently and keeps a BOM that breaks `JSON.parse`. Use `TextDecoder` with `fatal: true`.
- **Printing `http://${HOST}:${PORT}` from config:** wrong for `PORT=0` and unhelpful for `0.0.0.0`.
- **Static imports in the entry file:** they defeat the version guard.
- **`npm init` defaults:** `npm init -y` on npm 11 writes `"type": "commonjs"`, and then `node file.ts` with `import` fails with `Cannot use import statement outside a module` [VERIFIED: local run]. Write `"type": "module"`.
- **Opening the DB before `mkdir`:** `new DatabaseSync('missing-dir/x.db')` throws `unable to open database file` [VERIFIED: local run]. `mkdirSync(dirname(dbPath), { recursive: true })` first.

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| HTML escaping | an `escape()` helper and string concatenation | `hono/html` `html\`\`` | Verified escaping of `<`, `>`, `&`; nested arrays render; `raw()` is the explicit opt-out |
| Money formatting | thousands separators, `toFixed`, `' Kč'` suffix | `Intl.NumberFormat('cs-CZ', { style: 'currency', currency: 'CZK', maximumFractionDigits: 0 })`, created once | Verified: `1290 → "1 290 Kč"`, `249 → "249 Kč"`, `12990 → "12 990 Kč"`, with U+00A0 for both the group separator and the space before `Kč` |
| Security headers | manual `X-Content-Type-Options` etc. | `app.use(secureHeaders())` from `hono/secure-headers` | Verified it adds `x-content-type-options`, `x-frame-options`, `referrer-policy`, `cross-origin-opener-policy` and more |
| UTF-8 strict decoding | byte checks | `TextDecoder('utf-8', { fatal: true })` | Built in; strips the BOM |
| Hashing photos | anything custom | `node:crypto` `createHash('sha256')` | Built in |
| Image resizing (dev-time) | an npm image library | macOS `sips` (`/usr/bin/sips`) | Verified: `sips -Z 800 -s format jpeg -s formatOptions 70 in.jpg --out out.jpg` produced an 800×800 JPEG |
| Placeholder tiles (D-10 fallback) | a PNG encoder or font rasteriser | Playwright (already a dev dependency) `page.setContent(tile)` + `page.screenshot({ type: 'jpeg', quality: 80 })` | Verified outside the sandbox: a 1000×1000 tile with `Máta a meduňka` → 15 KB JPEG |
| Free port for tests | port scanning | `PORT=0` + parse the printed URL | Verified `serve()` reports the real port |

**Key insight:** every hard part of this phase (escaping, currency text, transactions, constraints, port reporting) already exists in the platform or the two dependencies. The hand-written code is the seed validator, which CLAUDE.md asks for explicitly.

## Common Pitfalls

### Pitfall 1: `"189"` passes the database
**What goes wrong:** D-13 lists `"189"` (text) as a failing price, but a STRICT INTEGER column stores it as 189.
**How to avoid:** The validator checks `typeof price === 'number'`. A unit test feeds `"189"`, `129.9`, `-5`, `0` and expects four named problems (CONTEXT "Specific Ideas").
**Warning signs:** a test that only inserts into SQLite and expects a refusal for `"189"`.

### Pitfall 2: Null-prototype rows break equality tests
**What goes wrong:** `deepStrictEqual` on raw rows fails with "Expected values to be strictly deep-equal" even when the fields match.
**How to avoid:** spread rows, or have the repo return mapped plain objects.

### Pitfall 3: Busy port crashes with a stack trace
**What goes wrong:** no `'error'` listener → `Unhandled 'error' event … EADDRINUSE` and a stack trace, which the owners cannot read.
**How to avoid:** `server.once('error', …)` → D-18 text. An integration test occupies a port with `net.createServer().listen(0)` and starts the store on it.

### Pitfall 4: `--yes` never reaches `seed:reset`
**What goes wrong:** `npm run seed:reset --yes` prints the dry-run text forever, and a developer gets frustrated and edits the DB by hand.
**How to avoid:** Accept `npm_config_yes === 'true'` too, and print the exact command `npm run seed:reset -- --yes`.

### Pitfall 5: A second, empty store from another folder
**What goes wrong:** a relative `data/kettlebird.db` resolves against the working directory.
**How to avoid:** `resolve(import.meta.dirname, '../data/kettlebird.db')` in `config.ts`. `DB_PATH` (user input) resolves against the working directory, which is expected for an explicit override. Integration test: start with `cwd: os.tmpdir()` and assert the printed `Data file:` path equals the repo path, or the `DB_PATH` given.

### Pitfall 6: Browser tests fail inside the Claude Code sandbox
**What goes wrong:** `browserType.launch: Target page, context or browser has been closed … bootstrap_check_in org.chromium.Chromium.MachPortRendezvousServer…: Permission denied (1100)`.
**Why:** the macOS sandbox blocks Chromium's Mach-port bootstrap. The same spec passed in 335 ms outside the sandbox [VERIFIED: local run, both ways].
**How to avoid:** Make the `node:test` integration test (spawn + `fetch`) the main automated proof; it runs inside the sandbox (servers bound ports there in this research). Run `npm run test:e2e` outside the sandbox, or mark it as a human-run step in the plan's verify section.

### Pitfall 7: `npm run dev` with `--watch` may hit EMFILE in the sandbox
**What goes wrong:** `node --watch start.js` inside the sandbox raised `EMFILE: too many open files, watch` [VERIFIED: local run, inside the sandbox only]. Not checked outside the sandbox.
**How to avoid:** `"dev": "node --watch src/main.ts"` (with `if (import.meta.main) await main()` in `main.ts`) is a developer convenience only. No plan verify step should depend on watch mode.

### Pitfall 8: NBSP in prices and test assertions
**What goes wrong:** a string equality test with typed spaces fails against `"1 290 Kč"`.
**How to avoid:** Unit tests use `'1 290 Kč'`. Playwright `toHaveText('1 290 Kč')` **does** match, because Playwright normalises whitespace with `/\s+/g` (JS `\s` includes U+00A0), but `textContent()` keeps the NBSP [VERIFIED: Playwright 1.65.1 `normalizeWhiteSpace` source + a passing spec].

### Pitfall 9: The seed changes after the first start, and nobody sees it
**What goes wrong:** a developer edits `seed/catalog.json`, restarts, and sees no change, because D-15 stops the seed from loading into a non-empty file.
**How to avoid:** this is by design. The "Seed not loaded: the data file already has 12 products" line must say how to reload in development: `(to reload the seed in development: npm run seed:reset)`.

### Pitfall 10: Photos are the slowest and least certain part
**What goes wrong:** downloading from Unsplash or Pexels needs network access that the executor sandbox may not allow, and it blocks the slice.
**How to avoid:** Photos go in the last plan. The seed works without `photo` keys (D-13.6). Use Unsplash's free licence (not "Unsplash+"), which allows commercial use without attribution, but "Images cannot be sold without significant modification" [CITED: unsplash.com/license]. Record every source in `seed/images/CREDITS.md`. If downloads fail, generate tiles (see Don't Hand-Roll). Resize with `sips` to ~800–1000 px, ≤ ~150 KB.

## Code Examples

### `package.json` scripts (Phase 1)
```json
{
  "name": "kettlebird",
  "private": true,
  "type": "module",
  "engines": { "node": ">=26.1.0" },
  "scripts": {
    "start": "node src/start.js",
    "dev": "node --watch src/main.ts",
    "seed:reset": "node scripts/seed-reset.ts",
    "check": "tsc --noEmit",
    "test": "node --test \"tests/unit/**/*.test.ts\" \"tests/integration/**/*.test.ts\"",
    "test:e2e": "playwright test"
  }
}
```
`node --test` with no arguments also finds `*.test.ts` files (under `tests/` and colocated in `src/`) and ignores `*.spec.ts` [VERIFIED: local run]. The explicit globs keep unit and integration tests apart from Playwright specs.

### `connection.ts` (only `node:sqlite` import site)
```ts
// Source: verified on Node 26.1.0 (PRAGMA busy_timeout → { timeout: 5000 }; foreign_keys → 1)
import { DatabaseSync } from 'node:sqlite';
export type Db = DatabaseSync;

export function openDb(path: string): Db {
  const db = new DatabaseSync(path, { timeout: 5000 });   // foreign keys are ON by default
  db.exec('PRAGMA journal_mode = DELETE');                // also converts a file that was once WAL
  return db;
}

export function tx<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try { const out = fn(); db.exec('COMMIT'); return out; }
  catch (e) { if (db.isTransaction) db.exec('ROLLBACK'); throw e; }
}
```
`PRAGMA journal_mode = DELETE` on a file left in WAL mode (WAL is persistent: reopen read `'wal'`) switches it back and removes the side files [VERIFIED: local run].

### Startup lines (D-20)
```ts
// inside main(), after migrate + seed + integrity check
const server = serve({ fetch: app.fetch, hostname: cfg.host, port: cfg.port }, (info) => {
  const shown = cfg.host === '0.0.0.0' ? '127.0.0.1' : cfg.host;
  console.log(`Kettlebird is running at http://${shown}:${info.port}`);
  console.log(`Data file: ${cfg.dbPath}`);
  console.log(`Products: ${counts.products} (${counts.outOfStock} out of stock)`);
  console.log('Press Ctrl+C to stop.');
});
server.once('error', (err: NodeJS.ErrnoException) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`Port ${cfg.port} is in use. Stop the other program, or start with PORT=${cfg.port + 1} npm start.`);
  } else {
    console.error(`The store could not start: ${err.message}`);
  }
  db.close();
  process.exitCode = 1;
});
```
`counts.outOfStock` = products with no variant where `stock_qty > 0`:
`SELECT COUNT(*) AS n FROM product p WHERE NOT EXISTS (SELECT 1 FROM variant v WHERE v.product_id = p.id AND v.stock_qty > 0)`.

### Money
```ts
const czk = new Intl.NumberFormat('cs-CZ', { style: 'currency', currency: 'CZK', maximumFractionDigits: 0 });
export const formatCzk = (halere: number): string => czk.format(halere / 100);
export const korunaToHalere = (kc: number): number => kc * 100; // caller has proven Number.isSafeInteger(kc) && kc > 0
// formatCzk(129000) === '1 290 Kč'   [VERIFIED: local run]
```

### Integration test harness (runs inside the sandbox)
```ts
// tests/integration/helpers.ts
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
export function startStore(env: Record<string, string>, cwd?: string) {
  const entry = fileURLToPath(new URL('../../src/start.js', import.meta.url)); // not .pathname: it keeps %20 for spaces
  const child = spawn(process.execPath, [entry], {
    env: { ...process.env, HOST: '127.0.0.1', PORT: '0', ...env }, cwd, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '', err = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (err += d));
  const ready = new Promise<string>((resolve, reject) => {
    child.stdout.on('data', () => { const m = out.match(/running at (http:\/\/\S+)/); if (m) resolve(m[1]); });
    child.on('exit', (code) => reject(Object.assign(new Error(`exited ${code}`), { code, out, err })));
  });
  return { child, ready, output: () => ({ out, err }) };
}
```

### Suggested seed list (discretion; fits D-05..D-09)
| Group | Slug | Name | Price (Kč) | Stock |
|-------|------|------|-----------:|------:|
| green | sencha-fukujyu | Sencha Fukujyu | 249 | 12 |
| green | long-jing | Long Jing (Dragon Well) | 389 | **0** |
| green | gyokuro-asahi | Gyokuro Asahi | 650 | 5 |
| black | darjeeling-first-flush | Darjeeling First Flush | 329 | 8 |
| black | assam-halmari | Assam Halmari | 199 | 20 |
| black | yunnan-golden-tips | Yunnan Golden Tips | 289 | 6 |
| oolong | tie-guan-yin | Tie Guan Yin | 279 | 10 |
| oolong | da-hong-pao | Da Hong Pao | 459 | 4 |
| herbal | mata-a-medunka | Máta a meduňka | 159 | **0** |
| herbal | hermankovy-kvet | Heřmánkový květ | 150 | 15 |
| teaware | kyusu-teapot | Kyusu teapot, 350 ml | 1290 | 3 |
| teaware | celadon-cup | Celadon tea cup | 390 | 9 |

All teas `weight_g: 100`; teaware has no `weight_g`. Out of stock: one green, one herbal (D-05). One price ≥ 1 000 Kč (D-07). Two Czech names with diacritics (D-09).

## State of the Art

| Old Approach | Current Approach | When Changed | Impact |
|--------------|------------------|--------------|--------|
| `tsx`/`ts-node` to run TS | Node type stripping (`node file.ts`) | stable in Node 24.12 / 25.2 (STACK.md) | `npm start` needs no loader |
| `process.argv[1] === fileURLToPath(import.meta.url)` | `import.meta.main` | available on 26.1.0 and typed in @types/node 26.6.11 [VERIFIED] | Clean "run when executed directly" for `main.ts` |
| `new Database()` in current Node docs | keep `DatabaseSync` | `Database` arrives in 26.11 (STACK.md) | 26.1.0 lacks it; stay on `DatabaseSync` |

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | On Node older than 26.1, a version check inside `main.ts` would never run (link or `.ts` load fails first), so the guard must be a plain `.js` entry | Pattern 1 | Low: the `.js` entry works either way; it only adds one small file |
| A2 | `.npmrc` `engine-strict=true` makes `npm ci` refuse an old Node | Pattern 1 | Low: optional extra |
| A3 | The `sqlite3` CLI does not enforce foreign keys by default, so a manual edit can create an orphan `kind` | Pattern 5 | Low: the integrity check is cheap either way |
| A4 | `node --watch` works outside the sandbox (only an `EMFILE` inside the sandbox was observed) | Pitfall 7 | Low: dev convenience only |
| A5 | Pexels' licence is similar to Unsplash's (free commercial use, no attribution required) | Pitfall 10 | Low: prefer Unsplash (licence read) and record sources in `CREDITS.md` |
| A6 | The executor may lack network access to image hosts | Pitfall 10 | Medium: photos then use the tile fallback, which D-10 already allows |

## Open Questions (RESOLVED)

1. **"One command in a fresh clone" vs `npm ci`.** RESOLVED: the owner runs `npm ci` once after cloning, then `npm start` is the one command for every start. Plan 01-03 Task 1 makes `src/start.js` print `Kettlebird is not installed yet. Run npm ci once in this folder, then npm start.` instead of a module-not-found trace (tested in 01-03 Task 2); the 01-03 Task 3 human-check runs `npm ci` then `npm start` in a fresh clone; the owner README (Phase 3) documents the one-time `npm ci`.
   - What we know: `npm start` needs `node_modules` (hono). STACK.md says the owners run `npm ci` once.
   - What's unclear: whether success criterion 1 counts `npm ci && npm start` as one command.
   - Recommendation: verification runs `npm ci && npm start` in a fresh clone. Optionally `src/start.js` checks that `node_modules/hono` exists and prints "First run: npm ci" instead of a module-not-found trace. The owner README (Phase 3) documents the one-time `npm ci`.

2. **Heading text in the DB or in `labels.ts`.** RESOLVED: `labels.ts`. Plan 01-01 Task 3 puts the five group headings (and the stock texts and site title) in `src/web/labels.ts`, typed with `satisfies` against `Record<Kind, string>` so a kind without a heading fails `tsc`; the `category` table from migration 001 holds only `kind` and `position`, so headings have one home and Phase 2 (PAGE-05) grows the same file.
   - What we know: PAGE-05 (Phase 2) wants every label in one file; CAT-01 fixes the order.
   - Recommendation: `labels.ts` now (this research). If the planner prefers a `category.name` column, Phase 2 must then decide which source wins.

3. **Where photo downloads can run.** RESOLVED: plan 01-04 (wave 3, nothing waits on it) Task 1 downloads free-license photos into a fresh `$TMPDIR` folder, re-encodes them with `sips` into `seed/images/`, records each in `seed/images/CREDITS.md`, and for any photo that cannot be fetched runs `scripts/make-tile-photos.ts` (Chromium tile, rerun outside the sandbox on the `bootstrap_check_in` error); 01-04 Task 2 names the photos in the seed and proves they load as BLOBs.
   - Recommendation: one plan task "fetch or generate seed photos" with the tile fallback built in. It runs outside the sandbox if needed (Chromium for tiles is blocked inside it), and it is a dev-time step: the committed files are what the store loads.

## Environment Availability

| Dependency | Required By | Available | Version | Fallback |
|------------|------------|-----------|---------|----------|
| Node.js | everything | ✓ | v26.1.0 (only Node on the machine) | — |
| npm | install, scripts | ✓ | 11.13.0 | — |
| npm registry | `npm install` | ✓ (via sandbox allowlist `registry.npmjs.org`) | — | — |
| Chromium for Playwright | e2e spec, tile fallback | ✓ revision 1255 cached; **launch blocked inside the sandbox** | 159.0.8154.6 | Run outside the sandbox; integration tests cover the same behaviour over HTTP |
| `sips` | resize seed photos | ✓ `/usr/bin/sips` | macOS built-in | — |
| `sqlite3` CLI | manual inspection only | ✓ | 3.54.0 | not needed by the app |
| Unsplash/Pexels network | seed photos | not probed | — | Tile fallback (D-10) |

**Missing dependencies with no fallback:** none.
**Missing dependencies with fallback:** image-host network (tiles); in-sandbox Chromium (run outside the sandbox).

## Validation Architecture

`workflow.nyquist_validation` is `false`, so this section is short and advisory.

| Req | Behaviour | Test | Command |
|-----|-----------|------|---------|
| DATA-03 | validator refuses `129.9`, `-5`, `0`, `"189"`, unknown kind, unknown key, missing photo, oversize photo, tea without `weight_g: 100`, teaware with weight; reports all at once | unit | `node --test tests/unit/seed.validate.test.ts` |
| DATA-02 | seed loads once; second `seedIfEmpty` is a no-op; spawn store 3×, product dump identical | unit + integration | `npm test` |
| DATA-03 | bad seed via `SEED_PATH` → exit code 1, stderr names each product, data file has 0 products | integration | `npm test` |
| CAT-01/06 | `app.request('/')`: `<h2>` texts in order Green, Black, Oolong, Herbal, Teapots and cups; products in seed order per group | unit | `npm test` |
| PRICE-01 | `formatCzk(129000) === '1 290 Kč'`; page contains it | unit | `npm test` |
| STOCK-01 | each product has exactly one of "In stock"/"Out of stock"; `long-jing` and `mata-a-medunka` are out | unit | `npm test` |
| OPS-01 | stdout has the URL, absolute `Data file:` path, `Products: 12 (2 out of stock)`; busy port message + exit 1; start from another cwd uses the same path | integration | `npm test` |
| SC5 | after start + stop, the data folder has only `kettlebird.db`; `PRAGMA user_version` = 1; `typeof(price_halere)` only `integer` | integration | `npm test` |
| SC1–3 | browser sees groups, prices, stock text; card count == `SELECT COUNT(*) FROM product` | e2e | `npm run test:e2e` (outside the sandbox) |

Per commit: `npm run check && npm test`. Phase gate: plus `npm run test:e2e` outside the sandbox.

## Security Domain

`security_enforcement: true`, ASVS level 1.

### Applicable ASVS Categories

| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | no | no login in 001 |
| V3 Session Management | no | no sessions or cookies |
| V4 Access Control | no | one public page |
| V5 Validation, Sanitization, Encoding | yes | hand-written seed validator (CLAUDE.md); `hono/html` output encoding; `PORT` validated |
| V6 Cryptography | no | `sha256` is used only as a content key, not for security |
| V7 Error Handling and Logging | yes | `app.onError` returns a generic 500 page (verified: the error message does not leak); `app.notFound` 404 page |
| V12 Files and Resources | yes | photo names restricted by regex to a plain file name in `seed/images/`; size cap; magic-byte check |
| V14 Configuration | yes | bind `127.0.0.1` by default; `secureHeaders()`; `data/` outside any served folder; `.gitignore` for `data/` and `*.db*` |

### Known Threat Patterns for this stack

| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| XSS through product name/text (seed now, owner input in 007) | Tampering | `hono/html` escaping, never `raw()` on data (verified) |
| Downloading the data file over HTTP | Information disclosure | No static mount of the repo or `data/`; `/data/kettlebird.db` → 404 (verified with `notFound`); test it |
| Path traversal through a seed photo name | Tampering / disclosure | Filename regex + join with the fixed images folder |
| Store reachable from café Wi-Fi | Information disclosure | Default `HOST=127.0.0.1`; print a clear line when `HOST=0.0.0.0` |
| Stack traces to visitors | Information disclosure | `app.onError` generic page; details only to the terminal |
| Data file committed to git and replaced by a checkout | Tampering | `.gitignore` `data/`, `backups/`, `*.db`, `*.db-journal`, `*.db-wal`, `*.db-shm` (current `.gitignore` has none of these; it lists `node_modules/`, `dist/`, `build/`, `.env` [VERIFIED: .gitignore:1-22]) |

`secureHeaders()` also sends `strict-transport-security`, which browsers ignore over plain HTTP. It is harmless here; `secureHeaders({ strictTransportSecurity: false })` is an option.

## Sources

### Primary (HIGH confidence: run on this machine, 2026-12-01)
- `node:sqlite` on Node v26.1.0: STRICT/CHECK/FK/UNIQUE results, `'189'` coercion, `user_version` rollback, `exec` partial failure, null-prototype rows, journal side files, WAL → DELETE switch, missing-directory error, `foreign_key_check` shape (`sq1.ts`, `sq2.ts`, `sq3.ts` in `$TMPDIR/kb-exp`).
- hono 4.13.23 + @hono/node-server 2.1.11: `c.html` content type, escaping, `secureHeaders` headers, `notFound`/`onError`, `serveStatic` with an absolute root and a traversal attempt, `serve()` with port 0, `EADDRINUSE` with and without a listener (`hono1.ts`, `busy-nolistener.ts`).
- npm 11.13.0: `prestart` runs before `start`; `--yes` vs `-- --yes`; `npm init -y` writes `"type": "commonjs"`.
- `node --test` discovery of `*.test.ts`; `import.meta.main`; dynamic import of `.ts` from `.js`; tsc 7.0.2 exit 0 on a skeleton.
- Playwright 1.65.1: `browsers.json` chromium revision 1255; `normalizeWhiteSpace` source; NBSP spec passing outside the sandbox and failing to launch inside it; tile screenshot; `sips` resize.
- npm registry (`npm view`, api.npmjs.org downloads) for versions, repositories, first-publish dates, install scripts.

### Secondary (MEDIUM/LOW by seam: first-party docs via WebFetch)
- https://www.sqlite.org/stricttables.html: lossless coercion rule; allowed types; PRIMARY KEY implicitly NOT NULL.
- https://unsplash.com/license: free commercial use, no attribution required, no selling unmodified, no competing service.

### Project files read this session
- `.planning/phases/01-seeded-catalog/01-CONTEXT.md` (D-01..D-20), `.planning/REQUIREMENTS.md`, `.planning/ROADMAP.md`, `.planning/STATE.md`, `.planning/PROJECT.md`, `.planning/research/{ARCHITECTURE,STACK,PITFALLS}.md`, `.claude/CLAUDE.md`, `.claude/rules/worktree.md`, `.gitignore`, `IDEA.md`.

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH. Locked by the user; versions re-checked against the registry; installed and run.
- Architecture: MEDIUM-HIGH. Every mechanism was run; the module split is judgment that follows ARCHITECTURE.md.
- Pitfalls: HIGH. Pitfalls 1–8 were each reproduced on this machine; 9–10 are process risks.

**Research date:** 2026-12-01
**Valid until:** 2026-12-31 (stable pins; recheck if Node is upgraded to ≥ 26.11 or Hono 5 goes stable)
