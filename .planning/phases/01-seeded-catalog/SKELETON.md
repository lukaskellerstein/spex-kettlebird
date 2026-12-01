# Walking Skeleton — Kettlebird

**Phase:** 1
**Generated:** 2026-12-01
**Built by:** plan 01-01 (tracer task 2 and task 3); hardened by plans 01-02, 01-03 and 01-04

## Capability Proven End-to-End

The owner types `npm start` in the repo folder, and a visitor who opens the printed address sees every seed product under its group (Green, Black, Oolong, Herbal, Teapots and cups), in the owners' order, with its name, its CZK price and "In stock" or "Out of stock", all read from the one SQLite data file `data/kettlebird.db`.

## Architectural Decisions

| Decision | Choice | Rationale |
|---|---|---|
| Runtime and language | Node.js 26.1+ running TypeScript by type stripping (`node src/main.ts`), no build step, no `dist/` | One install, nothing to compile before the store starts; the owners only ever run `npm ci` once and `npm start` (CLAUDE.md stack) |
| Entry point | `src/start.js` (plain JavaScript, no static imports) checks the Node version, then imports `src/main.ts` | A version check inside a `.ts` file could never print on an old Node (RESEARCH Pattern 1, D-20) |
| Composition root | `src/main.ts`: config → mkdir → `openDb` → `migrate` → `seedIfEmpty` → (integrity check, plan 01-03) → `createApp({ db })` → `serve` | One place owns startup order and every plain-language failure; `createApp({ db })` stays apart so tests use `app.request()` without a port |
| Web framework | Hono `~4.13.23` + `@hono/node-server` `~2.1.11`, server-rendered HTML with `hono/html` tagged templates | Escapes every value by default (XSS-safe when owners edit text in 007); no JSX, no client JavaScript; later milestones get `hono/csrf`, cookies and forms from the same package |
| Data layer | One SQLite file through `node:sqlite` `DatabaseSync`, imported only in `src/db/connection.ts`; `journal_mode = DELETE`; STRICT tables; plain SQL repositories; no ORM | One process, one data file to back up (PROJECT constraints); swapping the driver is a one-file change |
| Schema evolution | Numbered SQL files `src/db/migrations/NNN_name.sql`, applied at start inside one transaction each, tracked by `PRAGMA user_version`; a data file newer than the code is refused | Later milestones (basket 002, checkout 003, sizes 009) add migrations without a rewrite |
| Data model | `category` (kind, position) → `product` (slug, name, short_text, image_id, position) → `variant` "offer row" (weight_g, price_halere, stock_qty); `image` BLOBs | Price and stock live on the offer row, so sizes (009) are more rows, not a rewrite (D-01, D-02); money is integer haléře with VAT (D-04) |
| Seed | `seed/catalog.json` (+ `seed/images/`), validated all-or-nothing, loaded only into an empty data file; `npm run seed:reset -- --yes` is dev-only | A restart never changes products (DATA-02); a bad seed never half-loads (D-12) |
| Money display | `Intl.NumberFormat('cs-CZ', { style: 'currency', currency: 'CZK', maximumFractionDigits: 0 })`, one shared formatter in `src/shared/money.ts` | `1 290 Kč` with no-break spaces, no hand-rolled separators (PRICE-01) |
| Labels | `src/web/labels.ts` holds every English page label (group headings, stock texts, site title) | Phase 2 (PAGE-05) grows this into the single labels file |
| Auth | None in milestone 001 | One public read-only page; the back office (006/007) decides auth later |
| Deployment target | None (no hosting). Documented local run: `npm ci` once, then `npm start` → `http://127.0.0.1:3000`; `HOST=0.0.0.0 npm start` for a phone on the same Wi-Fi | PROJECT.md: the store runs on the developer machine |
| Tests | `node:test` unit and integration tests (integration spawns the real store on `PORT=0` with a temp `DB_PATH`); one Playwright spec run outside the Claude Code sandbox | Chromium cannot start inside the sandbox (RESEARCH Pitfall 6); the integration tests are the in-sandbox proof |
| Directory layout | `src/{db,seed,catalog,shared,web}`; feature module = `*.repo.ts` (SQL only) → `*.service.ts` (pure rules) → `*.routes.ts` → `*.view.ts`; `scripts/` for dev commands; `tests/{unit,integration,e2e}` | Later features (basket, checkout, back office) copy the `src/catalog/` module shape |

## Stack Touched in Phase 1

- [ ] Project scaffold (package.json with `"type": "module"`, tsconfig for TS 7 type-check only, `node:test`, Playwright) — plan 01-01 task 2
- [ ] Routing — `GET /` (catalog), 404 page, generic 500 page — plan 01-01 tasks 2-3
- [ ] Database — real write (migration 001 + seed load in one transaction) and real read (ordered JOIN for the page) — plan 01-01 task 2
- [ ] UI — the catalog page a visitor opens and reloads; no interactive controls by design (a dead "Add to basket" button is out of scope) — plan 01-01 task 3
- [ ] Deployment — documented local full-stack run command `npm start`, proven by the integration test that spawns `src/start.js` — plan 01-01 task 2

## Out of Scope (Deferred to Later Slices)

- Photos, short texts, tea weight and price per kg on the page; empty-group and empty-store states; contact line; phone layout; the full labels file (Phase 2)
- Backup, restore, the owner README (Phase 3)
- A guard that stops `seed:reset` while the store runs (deferred in CONTEXT; `--yes` is enough in 001)
- VAT rates per product (milestone 003, only if the owners pay VAT)
- Basket, checkout, payment, back office, sizes (milestones 002-009)
- Any client-side JavaScript, analytics, cookies

## Subsequent Slice Plan

Each later phase adds one vertical slice on top of this skeleton without altering its architectural decisions:

- Phase 2: the complete catalog card (photo from the `image` BLOB, short text, tea weight and price per kg computed at display time), empty states, contact line, phone and no-JavaScript layout, every label in `src/web/labels.ts`
- Phase 3: `npm run backup` (online `backup()` into one file while the store runs), a restore command that refuses to run while the store runs, and the owner README
