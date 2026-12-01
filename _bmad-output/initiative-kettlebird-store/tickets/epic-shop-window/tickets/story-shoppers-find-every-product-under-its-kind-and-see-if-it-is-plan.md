---
title: 'Story 1.1: shop listing by kind with in-stock state, on the native-TypeScript skeleton'
type: feature
ticket: '1'
created: '2026-12-01'
status: built
baseline_revision: 'df3d6e1b375a9264ecc17c1875c14fbd618e1b74'
route: full
route_source: auto
risk: medium
review: thorough
review_source: pinned
lenses_ran: [blind-hunter, edge-case-hunter, verification-gap, intent-alignment]
review_loop_iteration: 0
followup_review_recommended: true
context:
  - '{project-root}/_bmad-output/initiative-kettlebird-store/tickets/epic-shop-window/tickets/story-shoppers-find-every-product-under-its-kind-and-see-if-it-is.md'
  - '{project-root}/_bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md'
warnings: [oversized]
deferred: []
---

<intent-contract>

## Intent

**Problem:** No code exists. Shoppers need one page listing every visible product under its kind (green, black, oolong, herbal, teaware) with its in-stock state, and every later story needs the skeleton under it: package.json, native TypeScript, the first web-kernel parts, the SQLite file with forward-only migrations and a re-entrant `tx`, the dev seed and the `npm run check` gate.

**Approach:** Build the spine's Structural seed (Directory scaffold, Commands table, Stack tsconfig) with only what this listing uses: settings, log, clock, db (open, pragmas, `tx`, migrate), catalog read side + in-stock rule + dev seed, kernel (router with labels, `html`/`SafeHtml`/`raw`, html and not-found responses, error pages, server), shop face (layout, text, `/`), `createApp`, `main.ts`, `cli.ts seed:dev`, the test harness, and tests proving story ACs 1–14.

## Boundaries & Constraints

**Always:**
- Spine AD-1..AD-9, AD-20, AD-25, Consistency conventions, Stack and Commands table, exactly (names, paths, script strings, pragma values). Erasable syntax only; relative imports name the `.ts` file; `import type` for types; named exports only; kebab-case files; one `index.ts` per module as its only public entry (`src/lib/*.ts` files are imported directly, as AD-7 names `src/lib/money.ts`).
- Only `src/settings.ts` reads `process.env`; only `src/web/kernel/` imports `node:http`; only `src/catalog/` holds SQL on catalog tables; domain modules never import `src/web/`; no module-level singletons (deps passed from `createApp`).
- Logs: JSON lines on stdout via `src/lib/log.ts` (`{time, level, msg, ...fields}`, `msg` a dotted event name), never `console.log`, never setting values, never request bodies.
- Every table `STRICT`; categories exist because a migration inserts them; products and units are never deleted.
- One in-stock function in `src/catalog/` (product not hidden AND unit `stock > 0`); the listing uses it, never its own SQL condition.
- Spawned child processes in tests get a clean env (`PATH` plus explicit keys only) so `NODE_TEST_CONTEXT`, `APP_ENV` etc. never leak in; servers in tests listen on port 0 or a free high port.

**Never:**
- Runtime dependencies, or dev dependencies other than `typescript` 7.0.2 and `@types/node` 26.6.11; `nodemailer` is E02's.
- A build step, `dist/`, `tsx`, `ts-node`, bundler, test library, ORM.
- Story 1.2's work: product pages, photos, shown prices, product short text, `init`, `store_settings`, file responses, static files and `/static/shop.css` (so no stylesheet link yet).
- Story 1.3's work: request timing and `request_timings`, `/health`, the job runner, `backup()`, backup before migrations, refusing a file with an unknown migration, security headers/CSP, Host check, CSRF check, body limits, query/cookie/form helpers, `redirect`, `clientIp`, the keys `PUBLIC_ORIGIN`, `TRUST_PROXY`, `BACKUP_DIR`, `LOG_LEVEL`.
- E06's PID lock, `migrate`/`restore` CLI commands. Any edit under `_bmad/`, `.claude/`, or to `AGENTS.md`, `CLAUDE.md`, `skills-lock.json`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Seeded shop | `seed:dev` then `GET /` | 200 HTML; kinds in order green, black, oolong, herbal, teaware; each visible product under its own kind only, names A–Z | — |
| Stock 0 vs 3 | two visible products | "Out of stock" / "In stock"; after `UPDATE stock = 1` next load says "In stock" | — |
| Hidden product | `hidden = 1` | name absent from the whole response (raw and escaped); row still in file | — |
| Empty kind | kind with no visible products | 200; that kind shows an empty-kind line; others unchanged | — |
| Visible product with no unit | product row, zero units | listed, "Out of stock" | — |
| Hostile name | `<script>alert(1)</script> & "Tea"` | escaped text `&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;Tea&quot;`; no `<script` anywhere | — |
| Unknown path | `GET /nope`, `GET //x`, `GET /%E0%A4%A` | 404 not-found page in the shop layout | malformed percent-encoding never 500 |
| Wrong method on a known path | `POST /` | 405, `Allow: GET, HEAD` | — |
| HEAD | `HEAD /` | 200, no body | — |
| Route throws | test route throws `Error('boom-secret')` (sync or async) | 500 shop-layout page with an error id; no stack, no message | log `request.failed` carries the same `errorId` (+ stack); if the error page itself throws, plain-text 500 |
| Bad APP_ENV | missing, `""`, `prod`, `Production`, ` development` | exit code 1, log names `APP_ENV`, never listens, data file not created | value never logged |
| Restart | migrated, seeded file | no `migration.applied` line; `schema_migrations` rows unchanged; products intact | — |
| Seed twice / in production | `seed:dev` ×2; `APP_ENV=production seed:dev` | second run adds 0; production exits 1 before opening the file, file bytes unchanged | — |
| Nested tx | outer tx → inner tx throws, outer catches | inner rows rolled back, outer rows committed | top-level throw: nothing kept; callback returning a Promise: `tsc` error, and at runtime rollback + `TypeError` |
| Bad migration | SQL error in migration N | migration N rolled back and not recorded; earlier ones kept; boot exits 1 | misnamed file or duplicate number throws before applying anything |

</intent-contract>

## Code Map

- `.gitignore` -- exists (node_modules/, .env, dist/ already). Add `var/`, `*.env`, `!settings.example.env`.
- `_bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md` -- the contract: AD-1..AD-9, AD-20, AD-25; Consistency conventions; Stack (tsconfig list); Commands table (script strings); Directory scaffold.
- No source exists yet; every file below is new. Do not touch `_bmad/`, `.claude/`, `AGENTS.md`, `CLAUDE.md`, `skills-lock.json`, `IDEA.md`.
- Checked on this machine: Node 26.1.0 runs `.ts` with no warning; `db.isTransaction` exists; `pragma_table_list` has a `strict` column; TS 7.0.2 reports `TS1294` for enum/namespace/parameter property under `erasableSyntaxOnly`; a fixture folder outside the repo type-checks only with its own `package.json` `{"type":"module"}` and `compilerOptions.typeRoots: ["<repo>/node_modules/@types"]`.

## Tasks & Acceptance

**Execution:**
- [x] `package.json`, `package-lock.json` -- name `kettlebird`, `private`, `"type": "module"`, `engines.node ">=26.1.0 <27"`, no `dependencies`, `devDependencies` exactly `{"typescript":"7.0.2","@types/node":"26.6.11"}` (install with `--save-exact`); scripts verbatim: `dev` `APP_ENV=development node --watch src/main.ts`, `test` `node --test "src/**/*.test.ts" "test/**/*.test.ts"`, `typecheck` `tsc -p tsconfig.json`, `check` `npm run typecheck && npm test`, `cli` `APP_ENV=development node src/cli.ts` -- AC 1.
- [x] `tsconfig.json` -- plain JSON; `compilerOptions` exactly the Stack list (`target esnext`, `module`/`moduleResolution nodenext`, `strict`, `noEmit`, `allowImportingTsExtensions`, `erasableSyntaxOnly`, `verbatimModuleSyntax`, `noUncheckedIndexedAccess`, `types ["node"]`, `skipLibCheck`); `include ["src/**/*.ts","test/**/*.ts"]` -- AC 2.
- [x] `.gitignore`, `settings.example.env` -- ignore entries above; example lists exactly `APP_ENV`, `HOST`, `PORT`, `DATA_FILE`, each with a one-line comment (default, required-ness) -- AC 3, 7.
- [x] `src/settings.ts` (+ `settings.test.ts`) -- `loadSettings(env = process.env)` → `{ ok: true, settings: { appEnv, host, port, dataFile } } | { ok: false, problems: { key, reason }[] }`. `APP_ENV` required, exactly `development|test|production`. `HOST` default `127.0.0.1`; `PORT` digits only, 0–65535, default 3000; `DATA_FILE` defaults to `<repo>/var/kettlebird.dev.sqlite` (from `import.meta.dirname`) only in development, required otherwise, relative values resolved to absolute. Reports every problem, never values. Tests: APP_ENV variants; defaults; `PORT=3001`; a recording `Proxy` env over development/test/production shows the keys read equal the example file's keys; no `src/**/*.ts` other than `settings.ts` (tests excluded) contains `process.env` -- AC 3, 6, 7.
- [x] `src/lib/clock.ts`, `src/lib/log.ts` -- `Clock { now(): Date }`, `systemClock`; `createLog({ clock, write? })` → `{ info, warn, error }(msg, fields?)` writing one JSON line each (default write to stdout); type `Log`.
- [x] `src/db/index.ts`, `open.ts`, `tx.ts`, `migrate.ts` (+ `tx.test.ts`, `migrate.test.ts`) -- `type Db = DatabaseSync`; `openDatabase(file)` makes the parent folder, opens, sets `journal_mode=WAL`, `synchronous=FULL`, `foreign_keys=ON`, `busy_timeout=5000`; `tx` per Design Notes; `migrate(db, { clock, log, dir? })` creates `schema_migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL) STRICT` if absent, reads `dir` (default `src/db/migrations/`), requires every `.sql` to match `^\d{4}-[a-z0-9]+-[a-z0-9-]+\.sql$` with unique numbers (else throws), applies pending ones in name order each in its own `tx` with its `schema_migrations` row (`applied_at` from clock, ISO with ms), logs `migration.applied {name}`, returns applied names. Tests: nesting and rollback cases from the matrix, runtime Promise rejection, `@ts-expect-error` on `tx(db, async () => {})` inside a never-called function; migrate order, records, re-run applies nothing, failing migration rolled back alone, misnamed/duplicate refused -- AC 4, 5.
- [x] `src/db/migrations/0001-catalog-categories.sql`, `0002-catalog-products.sql` -- `categories (id, slug UNIQUE, kind CHECK IN ('tea','teaware'), position UNIQUE) STRICT` with rows green/black/oolong/herbal = tea at positions 1–4, teaware = teaware at 5; `products (id, category_id → categories, slug UNIQUE, name CHECK length>0, hidden INTEGER 0/1 DEFAULT 0) STRICT`; `sellable_units (id, product_id → products, size_label TEXT NOT NULL DEFAULT '', price_minor INTEGER CHECK >= 0, stock INTEGER CHECK >= 0) STRICT`; indexes on both foreign keys -- AC 3.
- [x] `src/catalog/index.ts`, `listing.ts`, `seed-dev.ts` (+ `catalog.test.ts`) -- `CategorySlug` union; `inStock(product: { hidden: boolean }, unit: { stock: number })`; `listShopCatalog(db)` → categories by `position`, each `{ slug, kind, products: { id, slug, name, inStock }[] }` with visible products only, names A–Z (`COLLATE NOCASE`, then id), product in stock when any unit is (LEFT JOIN: no unit → out); `seedDevCatalog(db)` in one `tx` inserts each seed product with one unit unless its slug exists, returns `{ added }`. Seed: ≥1 visible product per kind, ≥1 visible product whose only unit has stock 0, ≥1 hidden product, plausible prices in minor units, empty size labels. Tests: `inStock` truth table; seed coverage and idempotence -- AC 3, 9, 10, 11.
- [x] `src/web/kernel/index.ts`, `html.ts`, `router.ts`, `respond.ts`, `server.ts` (+ `html.test.ts`, `router.test.ts`) -- per Design Notes; `index.ts` re-exports the public surface -- AC 13, 14.
- [x] `src/web/shop/index.ts`, `layout.ts`, `text.ts`, `listing-page.ts` -- `text.ts` holds every shop string incl. kind display names (`Record<CategorySlug, string>`); `shopLayout({ title, main, banner?, legalLinks? })` renders `<!doctype html>`, `lang="en"`, charset, viewport, `<title>`, an (empty unless given) banner slot, a header linking the store name to `/`, `<main>`, and a footer holding the legal-links slot; listing page: one `<section id="kind-<slug>">` per kind with an `<h2>` and a `<ul>` of `<li>` name + "In stock"/"Out of stock", or the empty-kind line; `registerShopRoutes(router, { db })` adds `GET /` label `shop`; `notFoundPage()`, `errorPage(errorId)` in the layout -- AC 8–14.
- [x] `src/app.ts` -- `createApp({ db, clock, log, settings })` → `{ router, handler }`: creates the router, registers shop routes, builds the kernel handler with the shop not-found/error pages.
- [x] `src/main.ts` -- loadSettings (on failure log `settings.invalid {key, reason}` per problem, exit 1, before touching the file) → `boot {appEnv}` line → openDatabase → migrate (on throw log and exit 1) → createApp → listen on settings host/port → log `server.listening {host, port}` (actual port); SIGTERM/SIGINT: close server (force after 10 s), close db, exit 0 -- AC 2, 3, 4, 6.
- [x] `src/cli.ts` -- `node src/cli.ts <command>`; `seed:dev`: loadSettings (fail → exit 1), refuse in production (`cli.refused` log, exit 1, file not opened), else open, migrate, `seedDevCatalog`, log `seed.done {added}`, close; unknown or missing command → `cli.unknown_command` with the known list, exit 2 -- AC 11.
- [x] `test/harness.ts` -- `startTestApp({ routes? })`: temp folder, `loadSettings({ APP_ENV: 'test', PORT: '0', DATA_FILE })`, openDatabase, migrate, `createApp`, `routes?.(router)`, listen on 127.0.0.1:0, captured log lines; returns `{ url, db, logs, get(path, init?), close() }` (close stops server, closes db, removes folder). Also `freePort()`, `insertTestProduct(db, { kind, name, stock, hidden? })`, `spawnStore(script, args, env)` (clean env, collects stdout/stderr, `waitForLog(msg)`, `stop()` via SIGTERM, `exited` promise), `repoRoot`.
- [x] `test/http/e01-shop.test.ts` -- ACs 8, 9, 10, 12, 13 through `startTestApp` + `seedDevCatalog` / `insertTestProduct`; kind order by index of `id="kind-…"`; per-section name checks via section regex.
- [x] `test/http/e01-errors.test.ts` -- AC 14 (404 for the matrix paths in the layout; 500 sync and async with error id matched against the captured log; 405; HEAD).
- [x] `test/http/e01-boot.test.ts` -- spawns `src/main.ts`/`src/cli.ts` with `APP_ENV=development`, a temp `DATA_FILE`, a free `PORT`: AC 3 (file created, all migrations recorded in order, 5 kinds with tea/teaware before any seed, every table strict, `journal_mode` wal, folder holds only the file and its `-wal`/`-shm`, listens on 127.0.0.1:PORT, stderr has no warning), AC 4 (seed via CLI, stop, restart: no `migration.applied`, rows and products unchanged, `/` lists seed names), AC 6 (each bad APP_ENV: exit ≠ 0, output names `APP_ENV`, no `server.listening`, connect to PORT refused, no data file), AC 11 via CLI (every kind has a visible product, a stock-0 unit, a hidden product; second run adds nothing; production refuses with file hash unchanged).
- [x] `test/e01-gate.test.ts` -- AC 1 (package.json fields and script strings equal the Commands table, lock file present, `dist/` absent) and AC 2/5 compile proofs: temp fixture folders run `node <repo>/node_modules/typescript/bin/tsc -p <fixture>/tsconfig.json` extending the repo tsconfig; enum, namespace and parameter-property fixtures each fail with `TS1294`; a fixture calling `tx(db, async () => {})` from `<repo>/src/db/index.ts` fails; a clean control fixture passes.

**Acceptance Criteria:**
- Given a fresh checkout on Node 26, when `npm ci` then `npm run check` run with no settings file, then the type-check passes and every test passes, with no `dist/` created.
- Given `npm run dev` with no data file, when it starts, then one process creates `var/kettlebird.dev.sqlite`, migrates it and serves `http://127.0.0.1:3000/` (`PORT=3001` → 3001), printing no type-stripping warning.
- Given `npm run cli -- seed:dev` on that store, when a shopper opens `/`, then the five kinds show in order with seed products under their kinds, the stock-0 product marked out of stock and the hidden product absent.
- Given the story's ACs 1–14, when `npm run check` runs, then each has at least one passing test named after it (`AC n: …`).

## Implementation Notes

- Built by the step-03 subagent and committed as `d9acbfb` (41 files). `npm run check`: tsc exit 0, 83 tests pass.
- Deviations from the plan, all additive: `src/web/kernel/server.test.ts` (plain-text 500 when the error page throws; not-found page that throws); a boot test where a failing migration makes boot exit 1 without recording or listening; `listen()` resolves to `{ port, close({ graceMs }) }`; 405 has a short plain-text body; `notFoundPage`/`errorPage` live in `src/web/shop/layout.ts`; `tx` also attaches a no-op `catch` to a returned Promise so its own rejection is not reported as unhandled; the harness also exports `makeTempDir` and `dataFile`.
- `db.open_failed` logs no error message, because `mkdirSync` messages repeat the `DATA_FILE` path.
- Surprise: `node --watch` (used by `npm run dev`) fails with EMFILE inside the session sandbox, which blocks file watching; the manual `npm run dev` check ran outside it and printed nothing on stderr. Tests never use `--watch`.
- Spine gap seen: `npm run cli` is `APP_ENV=development node src/cli.ts`, so `APP_ENV=production npm run cli -- seed:dev` runs as development. The production refusal holds on the spine's production CLI form (`node --env-file=<settings> src/cli.ts`), which the tests use.
- Review patches committed as `f70c783` (19 files). Beyond the asks: `openDatabase` closes the handle when a pragma fails; the name CHECK trims tabs and newlines as well as spaces; `listen()` now sets `Connection: close` on responses in flight once `close()` starts, because the new shutdown test showed an answered keep-alive connection held shutdown for the whole grace period.
- Notes left for later tickets with `tickets.py note`: story 1.2 (no stylesheet yet; short text needs a new migration; `seed:dev` skips existing slugs; ASCII-only `COLLATE NOCASE`; `html` attribute rules) and story 1.3 (no controllable clock in the harness; where unknown-migration refusal and the pre-migration backup go; route labels already in place; `npm run cli` is development only).

## Plan Change Log

## Review Triage Log

### 2026-12-01 — Review pass
- verdicts: 55 findings — high 0, medium 10, low 40, false 5, maybe-false 0
- findings:
  - `[low]` `[reject]` AC 1: scripts are compared as strings; no test runs `npm run dev`/`npm run cli` through npm — the strings are pinned to the Commands table, defaults are unit-tested, and the manual `npm run dev` + `seed:dev` check passed; a `--watch` test cannot run inside the sandbox (EMFILE) and a default-path test would write the developer's `var/` file.
  - `[low]` `[reject]` AC 2: `--watch` never runs; the no-warning check uses plain `node src/main.ts` — same reason as the row above; the manual `npm run dev` check printed nothing on stderr.
  - `[low]` `[reject]` AC 3: default path, port 3000 and `PORT=3001` proven only in `loadSettings`; `.gitignore` read as lines — same reason; `settings.ts` is the only source of those values and the process test proves an explicit PORT and file end to end.
  - `[low]` `[reject]` AC 4: a `--watch` reload is not exercised — a reload is the same `main.ts` boot the restart test runs twice.
  - `[low]` `[reject]` AC 6: "listens on no port" checked only on the configured PORT; CLI bad `APP_ENV` untested — the process exits 1 before `listen` is called (no `server.listening`); AC 6 is about the store, not the CLI.
  - `[low]` `[patch]` AC 7: the `process.env` scan misses `process['env']`, destructuring and `node:process` imports — scan broadened in `src/settings.test.ts`, with match/no-match samples.
  - `[low]` `[patch]` AC 8/10: order, grouping and hidden absence proven only on the harness store, not the CLI-seeded development process — the AC 4 restart test now also asserts kind order, hidden name absent and the stock-0 product "Out of stock".
  - `[low]` `[reject]` AC 11: `APP_ENV=production npm run cli -- seed:dev` runs as development because the spine's script sets `APP_ENV=development` — `npm run cli` is the spine's development form; its production form `node --env-file=<settings> src/cli.ts` refuses, which the tests prove; recorded as a spine gap and a story 1.3 note.
  - `[false]` `[reject]` AC 3 vs 11: the CLI also creates and migrates the file — AC 3 constrains what `npm run dev` does; the epic's decision has CLI commands (`init`) create and migrate an empty path, and AC 11 starts from "an empty development store".
  - `[false]` `[reject]` AC 13/14: no browser parses the page; the log id is matched in the harness sink — "no `<script`" anywhere in the raw HTML is stricter than a parser check, and the sink receives the exact JSON lines `createLog` writes to stdout.
  - `[low]` `[reject]` the test-mode banner slot is a layout parameter nothing observes — it renders nothing until E02 passes a banner; the footer slot is observed empty.
  - `[false]` `[reject]` the hidden rule is a SQL filter, so `inStock`'s hidden half is never reached on the listing — R4 removes hidden products from the listing before any stock question; the in-stock decision itself goes through the one catalog function.
  - `[low]` `[reject]` the kernel holds more than the Decision note lists (`raw`, `:params`, `add`, 405, `requestPath`) — each is in the plan, small, and story 1.2 needs `:slug`; `raw` belongs to AD-3's `html` contract.
  - `[false]` `[reject]` the change is larger than the story's line estimate — an estimate, not a defect; `warnings: [oversized]` records it.
  - `[low]` `[patch]` test names cite ACs they do not prove — retagged with area prefixes (`migrate:`, `cli:`, `layout:`, `router:`, `kernel:`, `db:`, `boot:`).
  - `[low]` `[reject]` `COLLATE NOCASE` folds ASCII only, so accented names sort after Z — cosmetic and rare; the right fix (`Intl.Collator` with the store locale) needs story 1.2's settings; left as a story 1.2 note.
  - `[low]` `[patch]` concurrent migration of one fresh file by two processes re-runs an applied migration and fails — `migrate` re-checks `schema_migrations` inside each migration's transaction; deterministic interleave test fails without the check and passes with it.
  - `[low]` `[reject]` a pending migration numbered below an applied one runs out of order — arises only from branch juggling on a dev file; AD-5 makes later merges renumber, and story 1.3 adds refusal of unknown migrations; fix would add a guard.
  - `[low]` `[patch]` `.SQL` files are skipped silently — candidates selected with `/\.sql$/i`, so the naming check refuses them; test added.
  - `[low]` `[reject]` a nested failure that makes SQLite roll back the whole transaction (SQLITE_FULL, `RAISE(ROLLBACK)`) lets a catching outer write continue in autocommit — the code uses no `RAISE(ROLLBACK)`/`OR ROLLBACK`, and on a full disk the following writes fail too; the fix adds per-connection state; listed as a residual risk.
  - `[low]` `[reject]` an async callback forced past `tsc` with a cast writes after its `await` outside the transaction — `tsc` rejects it and the runtime throws a TypeError at the call; nothing more can stop the continuation cheaply.
  - `[medium]` `[patch]` `html` quotes any value after `=` even in text (`Total = ${x}`) and leaves mid-attribute values unquoted — `html` now tracks the markup context: text escaped only; after `=` escaped and quoted; inside quotes escaped; anywhere else in a tag a TypeError.
  - `[medium]` `[patch]` SafeHtml interpolated inside an attribute value passes through raw — same context fix: SafeHtml or arrays inside a tag throw a TypeError; tests added.
  - `[low]` `[reject]` absolute-form request-targets (`GET http://host/ HTTP/1.1`) get 404 — only forward proxies send them; the store sits behind a reverse proxy that sends origin-form; fix adds a branch.
  - `[low]` `[reject]` a server `error` event after listening is unhandled and crashes the process — rare (EMFILE on accept); the supervisor restarts it; a fix needs a log handle in `listen`.
  - `[medium]` `[patch]` same-shape patterns (`/p/:slug`, `/p/:id`) both register and the second is dead — duplicates are now detected by shape (param names ignored); test added.
  - `[low]` `[reject]` `createApp` throwing in `main.ts` crashes without a JSON log line — only a programming bug reaches it (tests catch it), and it fails loudly with exit 1 and a stack.
  - `[low]` `[reject]` an async route still pending after the 10 s force close may hit the closed database and log `request.failed` — story 1.1 has no async route; a spurious log line during shutdown at worst.
  - `[low]` `[reject]` `PRAGMA journal_mode = WAL` is not checked to have taken effect — needs a filesystem without WAL support, not the planned host; fix adds a guard; the boot test asserts WAL on a real file.
  - `[low]` `[patch]` a whitespace-only product name passes the CHECK — CHECK now trims tab, LF, CR and space; tests added (migration not on main yet).
  - `[low]` `[reject]` `freePort()` releases the port before the child binds it, so parallel tests can collide — needs the OS to hand the just-freed port to another test within milliseconds; a fix means a different port strategy for the "listens at PORT" proof.
  - `[false]` `[reject]` claim "reports every problem": invalid `APP_ENV` with no `DATA_FILE` reports only `APP_ENV` — whether `DATA_FILE` is required depends on a valid `APP_ENV` (it is optional in development), so there is no `DATA_FILE` problem to report yet.
  - `[medium]` `[patch]` `synchronous`, `foreign_keys` and `busy_timeout` are never asserted — new `src/db/open.test.ts` asserts all four pragmas and that an orphan `sellable_units` insert throws FOREIGN KEY.
  - `[low]` `[patch]` the A-to-Z tests cannot detect losing `COLLATE NOCASE` — `Beta`/`alpha` case added to the catalog and HTTP ordering tests.
  - `[low]` `[patch]` "in stock when any unit is" tested only with the in-stock unit last — a `[2, 0]` product added to `catalog.test.ts`.
  - `[medium]` `[patch]` no served route is requested with a query string — `GET /?x=1` asserted 200 with the listing.
  - `[medium]` `[patch]` "listens on 127.0.0.1" checked only via the log line and a 127.0.0.1 fetch — a TCP connect to `::1` is asserted refused in `server.test.ts` and the AC 3 boot test (a `::` bind accepts it).
  - `[medium]` `[patch]` graceful close never exercised with a request in flight — two `server.test.ts` tests added; they exposed keep-alive connections holding shutdown for the full grace period, fixed in `listen()` by `Connection: close` on in-flight responses.
  - `[medium]` `[patch]` `html` quotes a value after `=` in page text — same context fix as the `html` rows above.
  - `[medium]` `[patch]` unquoted attribute values with a literal prefix (`href=/product/${slug}`) are neither quoted nor refused, and `= ${n}` in text gets quotes — same `html` context fix.
  - `[medium]` `[patch]` the router returns the first registered match, so a literal route registered after a `:param` route is unreachable; same-shape duplicates allowed — the most specific candidate wins (literal beats param at the first difference), and same-shape duplicates are refused; tests for both registration orders.
  - `[low]` `[patch]` two processes can apply the same migration — same fix as the concurrent-migration row above.
  - `[low]` `[reject]` migrations always run inside a transaction with foreign keys on, so a parent-table rebuild cannot turn `foreign_keys` off; `.SQL` files skipped — no migration in this change rebuilds a table, and a later epic can add an opt-out to the runner without touching applied migrations; the `.SQL` part is patched in its own row above.
  - `[low]` `[patch]` `busy_timeout` set after `journal_mode`, handle leaked on a pragma failure, WAL not confirmed — `busy_timeout` now first and the handle closed on failure; the WAL-confirmation part rejected as in its own row above.
  - `[low]` `[patch]` `db.open_failed` logs only `code`, and the open/listen failure paths are untested — `errorCodeFields()` adds node:sqlite `errcode`/`errstr` (no message, no path); boot tests for a non-SQLite file and a port in use.
  - `[low]` `[reject]` outside development a wrong `DATA_FILE` creates a new empty store — the epic's decision is that boot creates and migrates an empty path and then stops at story 1.2's `init` gate; story 1.1 is not deployed.
  - `[low]` `[reject]` `HOST` is only checked for presence; `PORT=0` accepted in production — a bad `HOST` fails at `listen` with `server.listen_failed` naming host and port; fix adds validation the spine does not ask for.
  - `[low]` `[patch]` module-boundary rules untested; `process.env` scan easy to get around — gate scans added (no `node:http`/`https`/`http2` outside the kernel; no `web/` import from catalog, db, lib or settings) and the env scan broadened.
  - `[low]` `[reject]` `npm run dev` and the development defaults never run end to end — same reason as the AC 1–3 rows above.
  - `[low]` `[reject]` the harness has no controllable clock (AD-25) — nothing in story 1.1 depends on time; adding the option later changes no existing call; left as a story 1.3 note.
  - `[low]` `[reject]` the plan file does not match what was built (unticked tasks, empty notes, unlogged deviations) — Finalize ticks the tasks; Implementation Notes now record the deviations, all additive.
  - `[low]` `[reject]` non-ASCII names sort after Z — same as the `COLLATE NOCASE` row above.
  - `[low]` `[reject]` the logger throws on a BigInt or circular field and turns an `Error` into `{}` — no caller logs such values; every error is logged as a `stack` string or code fields.
  - `[low]` `[reject]` `tx` does not notice SQLite rolling back the whole transaction — same as the nested-failure row above.
  - `[low]` `[reject]` `freePort()` collisions between parallel test files — same as the `freePort()` row above.

## Design Notes

`tx` (AD-6) — checked with tsc 7.0.2; this signature rejects `async () => {}` and `() => Promise.resolve(1)` and accepts sync returns:

```ts
export function tx<T>(db: Db, fn: () => T & (T extends PromiseLike<unknown> ? never : unknown)): T {
  const nested = db.isTransaction;
  db.exec(nested ? 'SAVEPOINT kb_tx' : 'BEGIN IMMEDIATE');
  try { const result = fn(); if (isThenable(result)) throw new TypeError('tx callback returned a Promise');
        db.exec(nested ? 'RELEASE kb_tx' : 'COMMIT'); return result; }
  catch (e) { if (db.isTransaction) { if (nested) { db.exec('ROLLBACK TO kb_tx'); db.exec('RELEASE kb_tx'); } else db.exec('ROLLBACK'); } throw e; }
}
```
Reusing one savepoint name is safe: `ROLLBACK TO`/`RELEASE` act on the innermost match.

Kernel shapes (keep the names; stories 1.2 and 1.3 extend them):
- `html` tagged template → `SafeHtml` (a branded object built only by `html`/`raw`; `toHtmlString(s)` reads it). Escape `& < > " '` in every value; when the literal just before a value ends with `=`, wrap the escaped value in double quotes. `SafeHtml` and arrays of it pass through; `null`/`undefined`/`false` render empty; numbers via `String`. `raw(strings: TemplateStringsArray, ...values: never[])` throws at runtime if any value is passed.
- `createRouter()` → `{ get(pattern, handler, { label }), add(method, pattern, handler, { label }), match(method, path) }`; `TimingLabel = 'shop'|'checkout'|'admin'|'system'` stored on each route for 1.3. Path = request-target up to `?`/`#` (never parsed against the Host header); segments compared literally, `:name` captures one non-empty segment, `decodeURIComponent` failure = no match. HEAD matches GET routes.
- Handler: `(req: { method, path, params }) => RouteResponse | Promise<RouteResponse>`; `respond.html(body: SafeHtml, { status? })`, `respond.notFound()` (rendered by the kernel with the injected page). `createRequestHandler({ router, log, pages: { notFound(): SafeHtml, error(errorId): SafeHtml } })` → node request listener; `listen(handler, { host, port })` → `{ port, close() }`. HTML responses send `Content-Type: text/html; charset=utf-8` and `Content-Length`.
- 500: `errorId` = 12 hex chars from `randomBytes`; log `request.failed { errorId, method, route, stack }`; page shows the id only.

Test placement: unit tests beside code (`src/**/<name>.test.ts`), HTTP and process tests in `test/http/e01-*.test.ts`, repository-level checks (package, tsconfig, compile fixtures) in `test/e01-gate.test.ts`.

## Verification

**Commands:**
- `npm ci` -- expected: installs from the lock with no runtime packages.
- `npm run check` -- expected: `tsc` exits 0, then `node --test` reports 0 failures.
- `git status --short` -- expected: no `var/`, `node_modules/` or `*.env` (other than `settings.example.env`) listed.

**Manual checks (if no CLI):**
- `PORT=<free port> npm run dev` with an empty `var/`, then `npm run cli -- seed:dev`, then fetch `/`: five kinds in order, out-of-stock marked, hidden absent; stop with Ctrl-C.

## Auto Run Result

Status: built

**Summary.** Story 1.1 lays the native-TypeScript skeleton and the first shop page: one Node 26 process runs the `.ts` sources directly, creates and migrates one STRICT, WAL SQLite file, and serves `/` listing the five kinds in order with each visible product's name and in-stock state, hidden products absent. It adds settings with a fail-closed `APP_ENV`, JSON logging, a re-entrant `tx`, forward-only migrations, the dev seed and `seed:dev` CLI, the first web-kernel parts (router with timing labels, context-aware `html`/`SafeHtml`/`raw`, html/not-found responses, 404/405/500 pages with error ids, graceful `listen`), the test harness and the `npm run check` gate. Commits: `d9acbfb` (build), `f70c783` (review fixes).

**Files changed.**
- `package.json`, `package-lock.json` -- module on Node `>=26.1.0 <27`, no runtime deps, `typescript` 7.0.2 and `@types/node` 26.6.11 exact; the five spine scripts.
- `tsconfig.json` -- the spine's Stack settings, check only.
- `.gitignore` -- `var/`, `*.env`, `!settings.example.env`.
- `settings.example.env` -- `APP_ENV`, `HOST`, `PORT`, `DATA_FILE`, each explained.
- `src/settings.ts` -- the only reader of `process.env`; reports every problem by key, never values.
- `src/lib/clock.ts`, `src/lib/log.ts` -- injected clock; JSON-lines log and `errorCodeFields()`.
- `src/db/open.ts`, `tx.ts`, `migrate.ts`, `index.ts` -- pragmas, savepoint-nesting `tx`, migration runner with naming checks and an in-transaction re-check.
- `src/db/migrations/0001-catalog-categories.sql`, `0002-catalog-products.sql` -- five kinds; products and sellable units.
- `src/catalog/listing.ts`, `seed-dev.ts`, `index.ts` -- the one `inStock` rule, `listShopCatalog`, idempotent dev seed.
- `src/web/kernel/html.ts`, `router.ts`, `respond.ts`, `server.ts`, `index.ts` -- the kernel's first parts.
- `src/web/shop/text.ts`, `layout.ts`, `listing-page.ts`, `index.ts` -- shop strings, layout with banner and legal-link slots, `/`, not-found and error pages.
- `src/app.ts`, `src/main.ts`, `src/cli.ts` -- composition root, boot with graceful stop, `seed:dev`.
- `test/harness.ts` -- `startTestApp`, `spawnStore`, `freePort`, `insertTestProduct`.
- Tests: `src/**/*.test.ts` (settings, db open/tx/migrate, catalog, html, router, server), `test/e01-gate.test.ts`, `test/http/e01-shop`, `e01-errors`, `e01-boot`.

**Review findings.** One thorough pass, four lenses, 55 findings (high 0, medium 10, low 40, false 5).
- Patched (16 entries; by entry verdict: 6 medium, 10 low): `html` context-aware escaping and quoting (medium); router specificity and same-shape duplicates (medium); pragma and foreign-key test (medium); `/?x=1` test (medium); `::1` refused test (medium); graceful-close tests plus the `Connection: close` fix they exposed (medium); migration re-check inside the transaction (low); `.SQL` refused (low); `busy_timeout` first and handle closed on failure (low); whitespace-only names refused (low); open/listen failure codes logged and tested (low); case-folding ordering test (low); `[2, 0]` unit test (low); broadened `process.env` and module-boundary scans (low); CLI-seeded store checks in the restart test (low); AC retags (low).
- Deferred: none.
- Rejected, with reasons recorded in the Review Triage Log: the `npm run dev`/`--watch`/default-path surface (sandbox blocks `--watch`; defaults proven in `loadSettings`; manual check passed); `npm run cli` cannot prove the production refusal (spine's development form; production form proven); out-of-order migrations; whole-transaction loss in nested `tx`; async callback cast past `tsc`; absolute-form targets; server `error` after listen; `createApp` throw; pending async route at force close; WAL confirmation; `freePort` race; ASCII-only `NOCASE`; FK-off table rebuilds; wrong `DATA_FILE` creating a store; `HOST` validation; harness clock; plan bookkeeping; logger BigInt/circular; banner slot unobserved; kernel extras; and five `false` findings (CLI also migrates, raw-HTML proofs, hidden SQL filter, size estimate, "every problem" claim).

**Follow-up review recommendation: true.** Six medium entries were patched. Unverified risk: the patch pass rewrote kernel logic every later story relies on — the `html` context state machine (`src/web/kernel/html.ts`), router specificity (`src/web/kernel/router.ts`) and the in-flight `Connection: close` handling in `listen()` (`src/web/kernel/server.ts`) — and these have been checked only by the tests written with them, not by an independent review.

**Verification.**
- `npm ci` -- installed 4 packages from the lock, 0 vulnerabilities.
- `npm run check` after the build -- `tsc` exit 0; 83 tests, 0 failures.
- `npm run check` after the review patches -- `tsc` exit 0; 106 tests, 15 suites, 0 failures.
- `git status --short` -- no `var/`, `node_modules/`, `dist/` or `*.env` files listed.
- Manual: `PORT=38419 npm run dev` on an empty `var/`, then `npm run cli -- seed:dev`, then `/` -- five kinds in order, "Dragon Well" out of stock, the hidden product absent, nothing on stderr; SIGTERM stopped it cleanly. Run outside the sandbox, because `node --watch` hits EMFILE inside it.
- Matrix audit: every I/O & Edge-Case Matrix row has a passing test.

**Residual risks.**
- `npm run dev` (`--watch`) and the default `var/` path and port 3000 are proven by unit tests and one manual run, not by the gate.
- A nested `tx` whose failure makes SQLite roll back the whole transaction lets a catching outer write continue in autocommit (needs `RAISE(ROLLBACK)`, `OR ROLLBACK` or an I/O failure).
- `COLLATE NOCASE` orders non-ASCII names after Z until story 1.2 sorts with the store locale.
- `npm run cli` always runs as development (spine Commands table); the production refusal holds only on `node --env-file=<settings> src/cli.ts`.
