# Project Research Summary

**Project:** Kettlebird (milestone 001, "Store catalog")
**Domain:** Small server-rendered online store catalog for a family loose-leaf tea shop in Czechia (CZK), run by two non-developers on the developer machine
**Researched:** 2026-12-01
**Confidence:** MEDIUM-HIGH (core runtime facts were run on this machine; Czech legal and UX points are MEDIUM/LOW)

## Executive Summary

Kettlebird 001 is one catalog page: every product, grouped Green, Black, Oolong, Herbal, then "Teapots and cups", each with name, photo, short text, CZK price and an in/out-of-stock label. It is also the foundation every later milestone (basket 002, checkout 003, payment 004, back office 006/007, sizes 009) builds on. All four research files agree: build it as **one server-rendered TypeScript modular monolith on Node 26, run directly with native type stripping (no build step), with one SQLite file via built-in `node:sqlite`**. Use Hono 4 for routing and `hono/html` tagged templates for escaped views. There is no SPA, no ORM, no native addons, and no JSX. `npm start` is `node src/main.ts`.

The decisions that matter most are about data, not UI. They are cheap in 001 and costly after 003. (1) **Split product from variant now.** Price and stock live on a `variant` row, with exactly one variant per product in 001, so sizes in 009 add rows, not a rewrite. (2) **Money is integer haléře** in `STRICT` tables. `node:sqlite` binds JS numbers as REAL, and only STRICT rejects `19.9`. (3) **Stock is an integer quantity.** "In stock" is derived from it. (4) **Numbered migrations via `PRAGMA user_version` from the first commit.** (5) **"One data file" must stay literally true.** That means rollback journal (`journal_mode=DELETE`, never WAL), photos stored as BLOBs in the DB, and a `npm run backup` command built on `node:sqlite` `backup()` instead of "copy the file".

The main risks are operational and silent. A hand-copied WAL database loses data (reproduced locally). A cwd-relative DB path silently creates an empty DB. A seed that runs on every start duplicates products now and clobbers owner edits after 007. A typo in a product's kind makes it vanish from the page, which breaks the 001 success metric. All are prevented by patterns in the Foundation phase plus a Playwright test that compares the rendered card count with the DB count. The feature research also found three requirement gaps that need decisions before roadmapping: **product name** (missing from PROJECT.md), **package weight and unit price per kg on teas** (a Czech legal norm), and **UI language** (English vs Czech labels).

## Key Findings

### Recommended Stack

Node 26 provides almost everything as built-ins: TS execution, SQLite, a test runner, watch mode and `Intl` CZK formatting. There are only two runtime dependencies. Each core piece was installed and run on Node 26.1.0. Details are in STACK.md.

**Core technologies:**
- **Node.js 26.x** (machine has 26.1.0; `engines >=26.1.0`): runtime, and also the type stripper, SQLite driver and test runner. Use erasable syntax only: no `enum`, no `.tsx`, no tsconfig `paths`.
- **`node:sqlite` `DatabaseSync`**: the one data file. Nothing to compile and no ABI breakage on Node upgrades. It is a release candidate, and `new Database()` does not exist on 26.1.0, so import it in exactly one file (`src/db/connection.ts`). Set `timeout: 5000`, because the default busy timeout is 0.
- **Hono ~4.13.23 + @hono/node-server ~2.1.11**: routing, `serveStatic`, and the `html` helper with auto-escaping. Do not take Hono 5 RC.
- **TypeScript 7.0.2 for `tsc --noEmit` only**, with `erasableSyntaxOnly` and `"types": ["node"]` (TS 7 defaults `types` to `[]`).
- **`Intl.NumberFormat('cs-CZ', CZK, maximumFractionDigits 0)`**: gives `1 290 Kč` with U+00A0 spaces.
- **node:test + @playwright/test 1.65.1**: unit tests and e2e. Playwright runs against a temp DB on a non-default port.
- **Deferred:** zod (003), sharp (007), better-sqlite3 only as a fallback if `node:sqlite` blocks.

### Expected Features

**Must have (001 table stakes):**
- Five groups in a fixed order with headings, driven by data (category table with `position`); empty groups hidden
- Product **name** on every card *(gap in PROJECT.md: add it)*
- Photo with alt text, fixed aspect ratio and a fallback; short plain-text description
- CZK price, VAT included, no decimals (`189 Kč`), from integer money and one formatter
- "In stock" / "Out of stock" as **text**; the out-of-stock card stays complete and keeps its order
- **Package weight and unit price per kg on teas** *(Czech Prices Act §13; strongly recommended, needs a decision)*
- "How to order" contact line (email/phone from config). It is the only way to buy until 003.
- Responsive grid (works at 360 px), semantic server-rendered HTML that works without JS, UTF-8
- All labels centralised in one module (language decision recorded); deterministic order (`sort_order`, then name); empty and error states

**Should have (001-opt, pick at most 2 or 3):**
- D1 brewing line on teas, D6 jump links to groups, D5 family intro paragraph, D2 in-stock-first within a group

**Defer:**
- Basket (002), checkout (003), payment (004), back office and "hide" (006/007), sizes (009), product detail pages, Czech legal footer and Czech copy (go-live, not planned)
- **Anti-features, do not build:** hiding out-of-stock items, exact stock counts, discount badges (Czech 30-day lowest-price rule), ratings, search and filters, a SPA, a placeholder "Add to basket" or size picker, analytics or tracking

### Architecture Approach

One process, layered inside feature modules: web (routes and views) → service (pure read model, no SQL, no HTML) → repository (all SQL) → `db/connection.ts`, the only `node:sqlite` import. Data flows one way. `main.ts` is the composition root (config → open DB → migrate → seed if empty → listen). `createApp({db})` is separate, so tests inject a `:memory:` or temp DB. Later milestones add sibling modules (`basket/`, `checkout/`, `admin/`) that call catalog *service* functions and never touch catalog tables directly.

**Major components:**
1. **DB layer:** connection (pragmas, `tx()` with `BEGIN IMMEDIATE`), migration runner (`PRAGMA user_version`, numbered `.sql` files, a backup before migrating)
2. **Schema (`001_catalog.sql`, STRICT):** `category(slug, name, position)`, `product(slug UNIQUE, category_id, name, description, image_id, position)`, `variant(product_id, label NULL, price_halere, stock_qty)`, `image(content_type, sha256, bytes BLOB)`
3. **Seed loader:** validates `seed/catalog.json` (known kinds, integer prices, unique slugs, photos exist and are small, UTF-8), and inserts in one transaction, only into an empty DB
4. **Catalog service:** `buildCatalogPage(rows)` → groups in order, `inStock = any variant qty > 0`, `priceText` via `formatCzk`. This is where all 001 business rules live.
5. **Web layer:** `GET /` catalog view, `GET /images/:id` (ETag = sha256, immutable cache, looked up by id and never by path), static CSS, 404/500 pages, bound to `127.0.0.1`
6. **Ops:** `npm run backup` (online `backup()`), restore procedure, owner README

### Critical Pitfalls

1. **Unsafe backup ("copy the .db")**: With WAL, a copy taken while the app runs lost a whole table in a local test. Use `journal_mode=DELETE`, a `npm run backup` command and a restore that refuses to run while the store is running, then run a restore drill.
2. **Price and stock on `product`, or stock as a boolean**: This forces a rewrite of 002/003 in 009. Use the product/variant split and `stock_qty INTEGER CHECK >= 0` now. Plan-check that adding 3 sizes needs no DDL on `product`.
3. **Float money**: `node:sqlite` binds numbers as REAL. Use `price_halere INTEGER` in `STRICT` tables, with seed validation that rejects `129.9`.
4. **Silent empty DB or a product that vanishes**: Resolve the DB path from `import.meta.url`, not cwd, and print the absolute path and product count at startup. Constrain kind with an FK or CHECK. The e2e test asserts card count == DB count.
5. **Seed duplicates or clobbers data**: Seed by slug, in one transaction, only when there are no products. A destructive reseed stays behind an explicit dev-only command.

Also: no native deps and no build step (owners must be able to `npm ci && npm start` from a fresh clone); `data/` and `*.db*` gitignored and outside the web root; escaped templates; NBSP-aware price tests; per-request rendering with `Cache-Control: no-cache` for HTML.

## Implications for Roadmap

Config granularity is **coarse**. Research converges on 3 phases. ARCHITECTURE.md's 6-step build order and PITFALLS.md's P1–P4 both collapse cleanly into them.

### Phase 1: Foundation (runnable app, data model, seed)
**Rationale:** Every later step and every later milestone depends on the schema shape, migrations, money type and DB path handling. These are also the decisions that are cheap now and very expensive after 003.
**Delivers:** `npm start` → `node src/main.ts` prints the URL, the absolute DB path and the product count. Also: config, the `createApp({db})` factory, the `db/connection.ts` wrapper (DELETE journal, 5 s busy timeout), the migration runner, `001_catalog.sql` (STRICT category/product/variant/image), and a validated seed (`seed/catalog.json` + pre-resized, EXIF-free `seed/images/`) loaded only into an empty DB. The seed includes realistic Czech products, diacritics, and at least one out-of-stock product in two groups. Plus `.gitignore` for `data/`, `backups/` and `*.db*`, the engines pin, and readable startup errors (port in use, wrong Node).
**Addresses:** seed-file requirement, the "one process" half of the ops requirement, data-model-ready-for-sizes constraint, slug for future product pages.
**Avoids:** Pitfalls 2, 3, 4 (constraint half), 5, 6, 7, 8, 9, 10, 14.

### Phase 2: Catalog page
**Rationale:** Needs the schema and seed data. All 001 visitor-facing rules sit in a pure service function that can be unit-tested before any HTML exists.
**Delivers:** catalog repo (one joined query) → `buildCatalogPage` → `hono/html` views. Five groups in fixed order, cards with name, photo, text, CZK price (plus weight and unit price per kg if decided), and a text stock badge with `data-testid`. Also the `/images/:id` route, responsive CSS, the contact line, centralised labels, and empty and error states. Unit tests cover `formatCzk` (U+00A0), grouping, out-of-stock-stays-visible and ordering.
**Uses:** Hono, `hono/html`, `Intl.NumberFormat`, node:test.
**Implements:** catalog service, catalog routes/views, image route, layout.
**Avoids:** Pitfalls 11, 12, 13, 16, 17, 19; anti-features A1, A2, A9.

### Phase 3: Operate and verify
**Rationale:** "One data file to back up" and "two people with no developer can run it" are stated 001 requirements, not polish. Verification proves the success metric end-to-end.
**Delivers:** `npm run backup` (online `backup()` → `backups/kettlebird-<ts>.db`), a restore command or procedure that refuses while the store is running, and an owner README (start, stop, back up, restore, don't edit in a GUI while running, keep the live DB out of iCloud/Dropbox). Playwright e2e on a temp DB and free port: card count == DB count, exact group order, out-of-stock text visible, CZK format by regex, `/data/kettlebird.db` returns 404. Also a fresh-clone `npm ci && npm start` check and a restore drill.
**Avoids:** Pitfalls 1, 15, and the whole "Looks Done But Isn't" checklist.

### Phase Ordering Rationale

- Schema → seed → read model → page → ops is a strict dependency chain. The page has nothing to show without seeded data, and ops and e2e need the page.
- Grouping follows the architecture's layers. Phase 1 owns everything under `db/` and `seed/`. Phase 2 owns `catalog/`, `images/` and `web/`. Phase 3 owns `scripts/`, the README and `tests/e2e`.
- Front-loading the data decisions means 002/003/009 inherit a stable `variant_id`, integer money and migrations, so there is no "delete DB and re-seed" habit.
- Optional: Phase 2 may be preceded by a UI-SPEC (card layout, out-of-stock styling at 360 px).

### Research Flags

Needs deeper research during planning:
- **Phase 2 (only if weight and unit price are accepted):** the exact Czech unit-price display rule (per kg vs per 100 g, legibility) and how weight is modelled on the variant (`size_grams` now vs in 009). It is a small question but has legal weight.

Standard patterns (skip research-phase):
- **Phase 1:** well-documented SQLite and migration patterns, and the key runtime facts were already verified locally. Do a plan-check of the schema against 002/003/009 instead.
- **Phase 3:** the backup API and Playwright `webServer` are standard. Watch for U+00A0 and port collisions between parallel worktrees.

## Confidence Assessment

| Area | Confidence | Notes |
|------|------------|-------|
| Stack | HIGH | Every core piece was installed and run on Node 26.1.0; versions come from the npm registry. "Why X over Y" is MEDIUM judgment. |
| Features | MEDIUM | Czech pricing law comes from an official MF position paper (non-binding). Out-of-stock UX relies on Baymard, partly paywalled. Competitor card anatomy is from single observations. |
| Architecture | MEDIUM-HIGH | Standard e-commerce/SQLite patterns (Shopify default-variant model); runtime behaviour verified locally. |
| Pitfalls | HIGH | The critical ones (WAL copy loss, REAL binding, busy timeout 0, silent DB creation, missing `Database` export, enum rejection) were reproduced locally. |

**Overall confidence:** MEDIUM-HIGH

### Gaps to Address

Decide these during requirements/roadmap (they are conflicts or open questions, not research gaps):
- **Product name** is not in PROJECT.md's card fields. Add it as a requirement.
- **Package weight + unit price/kg on teas:** recommended (legal norm). If accepted, weight belongs on the variant ("offer line"), which also lines up with 009.
- **UI language:** recommendation is English labels for 001, all centralised, Czech before any go-live. `<html lang>` follows the decision.
- **Seed-on-start policy (conflict):** ARCHITECTURE/STACK say `seedIfEmpty()` on startup. PITFALLS prefers an explicit seed command and a loud failure if the DB is missing. **Recommendation:** seed automatically only when the DB file is newly created *and* has zero products; log it loudly; print the absolute path; reseed only through dev-only `npm run seed:reset`. That keeps "one command to start" for the owners.
- **`is_visible` column (conflict):** ARCHITECTURE adds it now for 007's "hide". FEATURES says leave it out so "every product shows" stays unambiguous. **Recommendation:** leave it out of 001 and add it in 006/007 with a migration (cheap).
- **Ordering within a group:** owner `sort_order` only (default), or in-stock first (D2)? PITFALLS warns against moving out-of-stock items; FEATURES calls D2 acceptable. Default to `sort_order` only.
- **Restore safety:** "refuse while running" needs a detection mechanism (a lock/pid file or a port probe). Decide in Phase 3 planning.
- **Contact details** for the how-to-order line: placeholders are fine (test project).
- Unverified: whether Playwright matchers normalise U+00A0. Assert with a regex.

## Sources

### Primary (HIGH confidence)
- Local runs on this machine (Node 26.1.0, SQLite 3.53.0, tsc 7.0.2, Hono 4.13.23): type stripping, `enum`/`.tsx` rejection, `node:sqlite` exports (no `Database`), REAL binding vs STRICT, busy timeout 0, silent DB creation, WAL-copy table loss, `cs-CZ` CZK output with U+00A0
- npm registry (2026-12-01): versions of hono, @hono/node-server, typescript, @types/node, @playwright/test, better-sqlite3 and the alternatives

### Secondary (MEDIUM confidence)
- Czech Ministry of Finance position paper on unit prices (Prices Act §13, as amended by 265/2024); ARROWS, CMS and ČOI e-commerce reports; Act 634/1992 §11; Civil Code §435
- Tea retailer listing patterns (Rishi, Tiesta, Good & Proper)
- Shopify ProductVariant model (default variant)

### Tertiary (LOW confidence by the seam, mostly first-party)
- nodejs.org (sqlite, typescript, deprecations DEP0210/0211), sqlite.org (wal, backup, howtocorrupt, intern-v-extern-blob), hono.dev, TypeScript 7 announcement
- Baymard out-of-stock article (#2369 paywalled); Digismoothie/Shopify community; Oriental.cz and White Peony observations; CNB on haléř rounding
- Training knowledge: review-verification disclosure, organic/health-claim rules, EXIF GPS, DB Browser locking

---
*Research completed: 2026-12-01*
*Ready for roadmap: yes*
