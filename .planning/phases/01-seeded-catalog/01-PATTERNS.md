# Phase 1: Seeded Catalog - Pattern Map

**Mapped:** 2026-12-01
**Files analyzed:** 31 (new or changed)
**Analogs found:** 1 / 31 (only `.gitignore` exists; it is the one file to change)

## Greenfield Notice

The repo tracks only `.gitignore` and `IDEA.md` outside `.planning/` and `.claude/`
(checked with `git ls-files`). Nothing under `.claude/` is an analog for the store's code.
**There is no codebase analog for any app file.** This phase *sets* the patterns that later
phases copy. For every file below, the pattern to follow is the named section of
`01-RESEARCH.md` (shortened as R below). The planner should cite those sections in each task's
action, not invent analogs.

After Phase 1, these files become the analogs for later phases:
`src/db/connection.ts` (DB access), `src/catalog/*` (feature module layout: repo, service, routes, view),
`src/seed/seed.validate.ts` (hand-written validation that collects every problem), `src/main.ts` (startup and errors).

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Pattern Source |
|---|---|---|---|---|
| `.gitignore` (modify) | config | — | itself (lines 1-22) | R § Security "Data file committed to git" |
| `package.json` | config | — | none | R § Code Examples "package.json scripts" |
| `tsconfig.json` | config | — | none | `.planning/research/STACK.md` tsconfig block; R § Standard Stack |
| `.nvmrc` | config | — | none | R § Project Structure (`26`) |
| `playwright.config.ts` | config | — | none | `.claude/CLAUDE.md` Dev Tools: Playwright `webServer`, temp DB, port 3100 |
| `src/start.js` | entry / guard | request-response (process) | none | R § Pattern 1 |
| `src/main.ts` | composition root | event-driven (startup, signals) | none | R § Pattern 6, Code Example "Startup lines", diagram |
| `src/app.ts` | provider (app factory) | request-response | none | R § Pattern 7, Security (`secureHeaders`, `onError`, `notFound`) |
| `src/config.ts` | config / utility | transform | none | R § Pattern 6 (PORT rule), Pitfall 5 |
| `src/db/connection.ts` | service (DB access) | CRUD | none | R § Code Example "connection.ts" |
| `src/db/migrate.ts` | migration runner | batch / file-I/O | none | R § Pattern 2 "Migration runner rules" |
| `src/db/migrations/001_catalog.sql` | migration | — | none | R § Pattern 2 (full SQL) |
| `src/seed/seed.validate.ts` | utility (validator) | transform / file-I/O | none | R § Pattern 3 |
| `src/seed/seed.ts` | service | batch / CRUD | none | R § Pattern 4 |
| `src/catalog/kinds.ts` | model (constants) | — | none | R § Project Structure |
| `src/catalog/catalog.repo.ts` | repository | CRUD (read) | none | R § Pattern 7 SQL |
| `src/catalog/catalog.service.ts` | service (pure) | transform | none | R § Pattern 7 `buildCatalogPage` |
| `src/catalog/catalog.routes.ts` | route | request-response | none | R § Pattern 7 / diagram |
| `src/catalog/catalog.view.ts` | component (SSR view) | transform | none | R § Pattern 7 "View" |
| `src/shared/money.ts` | utility | transform | none | R § Code Example "Money" |
| `src/web/labels.ts` | config (labels) | — | none | R § Pattern 7 labels excerpt |
| `src/web/layout.view.ts` | component (SSR layout) | transform | none | R § Pattern 7 last bullet |
| `seed/catalog.json` | data / fixture | — | none | R § Pattern 3 format + "Suggested seed list" |
| `seed/images/*` + `CREDITS.md` | asset | — | none | R § Pitfall 10, Don't Hand-Roll (`sips`, tiles) |
| `scripts/seed-reset.ts` | CLI script | batch | none | R § Pattern 4 last bullet, Pitfall 4 |
| `scripts/make-tile-photos.ts` | CLI script (dev) | file-I/O | none | R § Don't Hand-Roll "Placeholder tiles" |
| `tests/unit/*.test.ts` | test | — | none | R § Validation Architecture, Pitfalls 2 and 8 |
| `tests/integration/helpers.ts` | test utility | event-driven (child process) | none | R § Code Example "Integration test harness" |
| `tests/integration/*.test.ts` | test | request-response | none | R § Validation Architecture, Pitfall 3, 5 |
| `tests/e2e/catalog.spec.ts` | test (e2e) | request-response | none | R § Pitfall 6, 8 |

## Pattern Assignments

### `.gitignore` (config, modify) — the only real analog

**Analog:** `.gitignore` itself, lines 12-17, uses commented sections:
```
# Node
node_modules/

# Build output
dist/
build/
```
**Action:** add a new commented section in the same style, e.g. `# Store data` with
`data/`, `backups/`, `*.db`, `*.db-journal`, `*.db-wal`, `*.db-shm`, and `# Tests` with
`test-results/`, `playwright-report/` (R § Project Structure, R § Security threat table).

---

### `src/start.js` (entry guard) — no analog, use R § Pattern 1
Plain JS, no static imports (static imports defeat the guard):
```js
const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 26 || (major === 26 && minor < 1)) {
  console.error(`Kettlebird needs Node.js 26.1 or newer. This computer has Node.js ${process.versions.node}.`);
  process.exit(1);
}
const { main } = await import('./main.ts');
await main();
```

### `src/main.ts` (composition root) — no analog, use R § Pattern 6 + "Startup lines"
Order: config → `mkdirSync(dirname(dbPath), { recursive: true })` → `openDb` → `migrate` →
`seedIfEmpty` (print "Seed loaded…" / "Seed not loaded: … (to reload the seed in development: npm run seed:reset)") →
integrity check (R § Pattern 5) → `createApp({ db })` → `serve`. End with `if (import.meta.main) await main()`.
```ts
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
  } else { console.error(`The store could not start: ${err.message}`); }
  db.close(); process.exitCode = 1;
});
```
Also: SIGINT/SIGTERM → `server.close()` → `db.close()` → exit 0. `SeedError` → print all problems, exit 1.
Print the URL from `info.port`, never from config (R § Anti-Patterns).

### `src/app.ts` (app factory) — no analog
`export function createApp({ db }: { db: Db })` returns a Hono app with `app.use(secureHeaders())`,
the catalog routes, `app.notFound` (404 page) and `app.onError` (generic 500, details only to the terminal)
(R § Security V7, V14). No `serveStatic` in Phase 1 (R § Pattern 7). Tested with `app.request('/')`.

### `src/config.ts` — no analog, use R § Pattern 6 + Pitfall 5
- `dbPath`: `DB_PATH` resolved against cwd if set, else `resolve(import.meta.dirname, '../data/kettlebird.db')`.
- `seedPath`: `SEED_PATH` or `resolve(import.meta.dirname, '../seed/catalog.json')`.
- `host` default `127.0.0.1`; `port` default 3000; PORT must match `/^\d+$/` and be ≤ 65535 (0 allowed), else
  `PORT must be a number from 1 to 65535, got "abc".` and exit 1.

### `src/db/connection.ts` — no analog, use R § Code Example "connection.ts"
The ONLY file that imports `node:sqlite`. Every later DB file imports `Db`/`tx` from here.
```ts
import { DatabaseSync } from 'node:sqlite';
export type Db = DatabaseSync;
export function openDb(path: string): Db {
  const db = new DatabaseSync(path, { timeout: 5000 });
  db.exec('PRAGMA journal_mode = DELETE');
  return db;
}
export function tx<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try { const out = fn(); db.exec('COMMIT'); return out; }
  catch (e) { if (db.isTransaction) db.exec('ROLLBACK'); throw e; }
}
```

### `src/db/migrate.ts` — no analog, use R § Pattern 2 runner rules
- Read `join(import.meta.dirname, 'migrations')`; files match `/^(\d{3})_[a-z0-9_]+\.sql$/`, numbered 1..N, no gaps.
- Each pending file: inside `tx()` run the SQL and `PRAGMA user_version = n` (user_version is transactional).
- `user_version > N` → "This data file was made by a newer version of Kettlebird (schema N2). Update the code first." exit 1.

### `src/db/migrations/001_catalog.sql` — no analog, copy R § Pattern 2 SQL verbatim
Tables `category(kind PK, position UNIQUE)` with 5 inserted rows, `image`, `product`
(`kind REFERENCES category`, `slug UNIQUE`, `short_text`, `image_id`, `position`, `UNIQUE(kind, position)`),
`variant` (`weight_g` nullable, `price_halere CHECK > 0`, `stock_qty CHECK >= 0`, `UNIQUE(product_id, weight_g)`),
all `STRICT`, plus `CREATE INDEX variant_product`. No `is_visible`, no VAT column.

### `src/seed/seed.validate.ts` — no analog, use R § Pattern 3
Pure function `(json, photoDir) → { products } | { problems: string[] }`; collects every problem.
- Decode bytes with `new TextDecoder('utf-8', { fatal: true })`, then `JSON.parse` (never `readFileSync(..., 'utf8')`).
- Allowed keys only: `kind, slug, name, text, photo, weight_g, price, stock`.
- `price`: `typeof price === 'number' && Number.isSafeInteger(price) && price > 0` (STRICT accepts `"189"`, R § Pitfall 1).
- Slug `/^[a-z0-9]+(?:-[a-z0-9]+)*$/` unique; photo `/^[a-z0-9][a-z0-9-]*\.(jpg|jpeg|png|webp)$/`, exists, ≤ 300 KB, magic bytes.
- Message shape:
```
Seed file seed/catalog.json has 3 problems. Nothing was loaded.
  - product 4 (darjeeling-first-flush), price: got 129.9, expected a whole number of koruna above 0
```
Use `JSON.stringify(value)` for the bad value.

### `src/seed/seed.ts` — no analog, use R § Pattern 4
- `seedIfEmpty(db, seedPath)`: `COUNT(*) FROM product` > 0 → `{ loaded: false, existing: n }` without reading the file.
  Else validate → throw `SeedError(problems)` → one `tx()`: image (sha256 via `node:crypto`) → product → one variant.
- Positions per group 10, 20, 30 in file order; price via `korunaToHalere`.
- `resetAndSeed`: validate FIRST, then in one tx `DELETE FROM variant; DELETE FROM product; DELETE FROM image;` + insert.

### `src/catalog/kinds.ts`
`export const KINDS = ['green','black','oolong','herbal','teaware'] as const; export type Kind = typeof KINDS[number];`
(no `enum`: type stripping forbids it).

### `src/catalog/catalog.repo.ts` — R § Pattern 7 SQL
```sql
SELECT c.kind, c.position AS kind_position,
       p.id AS product_id, p.slug, p.name, p.short_text, p.image_id, p.position,
       v.id AS variant_id, v.weight_g, v.price_halere, v.stock_qty
FROM product p
JOIN category c ON c.kind = p.kind
JOIN variant  v ON v.product_id = p.id
ORDER BY c.position, p.position, p.id, v.id
```
Map rows to plain objects (`{ ...row }`) because `node:sqlite` rows have a null prototype (R § Pitfall 2).
Also host the count query: `SELECT COUNT(*) AS n FROM product p WHERE NOT EXISTS (SELECT 1 FROM variant v WHERE v.product_id = p.id AND v.stock_qty > 0)`.

### `src/catalog/catalog.service.ts` — R § Pattern 7
Pure `buildCatalogPage(rows)`: groups by kind in row order; card `{ slug, name, priceText, inStock }`;
`inStock = some(stock_qty > 0)`; `priceText = formatCzk(price_halere)`.

### `src/catalog/catalog.routes.ts`
`GET /` → `getCatalogPage(db)` → `c.html(view)` with header `Cache-Control: no-cache` (R § Pattern 7).

### `src/catalog/catalog.view.ts` + `src/web/layout.view.ts`
`hono/html` `html\`\`` only; never `raw()` on data. `<section>` + `<h2>` per group, `<ul>` of products,
`data-testid` hooks `group`, `product`, `price`, `stock`. Layout: `<!doctype html>`, `<html lang="en">`,
`<meta charset="utf-8">`, tiny inline `<style>`. Stock shows text only, never the number (D-08).

### `src/shared/money.ts` — R § Code Example "Money"
```ts
const czk = new Intl.NumberFormat('cs-CZ', { style: 'currency', currency: 'CZK', maximumFractionDigits: 0 });
export const formatCzk = (halere: number): string => czk.format(halere / 100);
export const korunaToHalere = (kc: number): number => kc * 100;
```

### `src/web/labels.ts` — R § Pattern 7
```ts
export const labels = {
  groupHeading: { green: 'Green', black: 'Black', oolong: 'Oolong', herbal: 'Herbal', teaware: 'Teapots and cups' },
  inStock: 'In stock',
  outOfStock: 'Out of stock',
} as const satisfies { groupHeading: Record<Kind, string>; inStock: string; outOfStock: string };
```

### `seed/catalog.json`, `seed/images/*`, `CREDITS.md`
Format and 12-product list: R § Pattern 3 and "Suggested seed list". Photos last (R § Pitfall 10), `sips -Z 800`.

### `scripts/seed-reset.ts` — R § Pattern 4, Pitfall 4
Without yes: print "This deletes N products from <absolute path> and loads seed/catalog.json again. Run `npm run seed:reset -- --yes` to do it." exit 0.
Yes = `process.argv.includes('--yes') || process.env.npm_config_yes === 'true'`.

### `scripts/make-tile-photos.ts`
Playwright `page.setContent(tile)` + `page.screenshot({ type: 'jpeg', quality: 80 })`; runs outside the sandbox.

### `package.json` — R § Code Example
`"type": "module"` (not `npm init -y`, which writes commonjs), `engines.node ">=26.1.0"`, scripts
`start: node src/start.js`, `dev`, `seed:reset`, `check: tsc --noEmit`, `test` (unit + integration globs), `test:e2e`.
Deps: `hono@~4.13.23`, `@hono/node-server@~2.1.11`; dev: `typescript@~7.0.2`, `@types/node@~26.6.11`, `@playwright/test@1.65.1`.
One human-verify checkpoint before the first install (R § Package Legitimacy Audit).

### `tests/integration/helpers.ts` — R § Code Example "Integration test harness"
`spawn(process.execPath, [fileURLToPath(new URL('../../src/start.js', import.meta.url))])` with
`HOST=127.0.0.1`, `PORT=0`, temp `DB_PATH`; parse `/running at (http:\/\/\S+)/` from stdout.

### Tests (all)
- `node:test` + `node:assert/strict`; compare `{ ...row }`, not raw rows.
- Price assertions use the NBSP string `'1 290 Kč'`.
- Busy port test: `net.createServer().listen(0)`, start the store on that port.
- e2e runs outside the sandbox (Chromium cannot launch inside it, R § Pitfall 6).

## Shared Patterns

### Imports (all `.ts` files)
Relative imports with `.ts` extension; `import type` for type-only imports; no tsconfig `paths`;
no `enum`/`namespace`/parameter properties/decorators (`.claude/CLAUDE.md` What NOT to Use).

### DB access
**Source:** `src/db/connection.ts` (created this phase). Apply to: migrate, seed, catalog.repo, scripts.
Only `connection.ts` imports `node:sqlite`; every write path uses `tx()`.

### Paths
Resolve every repo path from `import.meta.dirname`, never `process.cwd()` (D-19, R § Pitfall 5).

### Error handling (process level)
Plain-language one-line messages to stderr, then `process.exitCode = 1` / exit 1; no stack traces to the owner.
Applies to: start.js, main.ts, config.ts, migrate.ts, seed.ts, seed-reset.ts.

### Error handling (HTTP)
`app.onError` generic page, `app.notFound` 404; escaping by `hono/html`.

## No Analog Found

Every file except `.gitignore`: the repo is greenfield. Use the R section named in the File Classification
table for each file. The main sections are: Pattern 1 (start.js), Pattern 2 (schema + migrate),
Pattern 3 (validator), Pattern 4 (seed load/reset), Pattern 5 (integrity check), Pattern 6 (listen/port/shutdown),
Pattern 7 (repo/service/view/labels), Code Examples (package.json, connection.ts, money, startup lines, test harness).

## Metadata

**Analog search scope:** all git-tracked files outside `.planning/` and `.claude/` (`git ls-files`): `.gitignore`, `IDEA.md`.
**Files scanned:** 2
**Pattern extraction date:** 2026-12-01
