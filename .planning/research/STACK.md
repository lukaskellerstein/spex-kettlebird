# Stack Research

**Domain:** Small server-rendered store catalog (Kettlebird, loose-leaf tea). TypeScript on Node, SQLite, one process, one data file, runs on the developer machine only.
**Researched:** 2026-12-01
**Confidence:** HIGH for the core picks (each was installed and run on this machine's Node v26.1.0). MEDIUM for the "why X over Y" judgments.

> **How confidence is labelled here.** The GSD `classify-confidence` seam rates every web/WebFetch source **LOW**, including first-party docs (nodejs.org, sqlite.org, hono.dev, devblogs.microsoft.com). Context7 and Tavily were not available in this session. So each claim below carries one of these tags:
> - **HIGH (run locally):** I installed it and ran it on this machine (Node v26.1.0, npm 11.13.0, macOS arm64) on 2026-12-01. The behaviour was observed, not read.
> - **LOW by seam (first-party docs):** read on the vendor's own docs or registry, not run. Trustworthy, but the seam tier is LOW.
> - **MEDIUM (judgment):** an opinion built from the facts above.

---

## The stack in one paragraph

Run TypeScript **directly with Node 26** (built-in type stripping, no build step). Use **`node:sqlite`** (built in, no native addon) for one SQLite file in rollback-journal mode. Put the photos in that same file as BLOBs. Use **Hono 4** on **`@hono/node-server` 2** for routing and static CSS. Render HTML with **`hono/html` tagged templates**, which auto-escape (no JSX, because Node cannot run `.tsx`). Load a **seed JSON file plus photo files from the repo** on first start. Test with **`node:test`** (built in) for units and **Playwright 1.65.1** for the page. Type-check with **TypeScript 7** (`tsc --noEmit`) as a separate check that never stands between the owners and `npm start`. That gives **two runtime dependencies, both pure JavaScript, with no install scripts**. The owners run `npm ci` once, then `npm start`, and back up with `npm run backup`, or by copying `data/kettlebird.db` while the store is stopped.

---

## Recommended Stack

### Core Technologies

| Technology | Version | Purpose | Why Recommended | Confidence |
|------------|---------|---------|-----------------|------------|
| **Node.js** | **26.x**. Machine has 26.1.0. Current LTS is 26.14.0 ("Lithium", LTS since 26.13.0, 2026-10-28). Set `engines.node: ">=26.1.0"`. | Runtime, HTTP server, SQLite, test runner, TS execution | One install gives all of it: type stripping (stable), `node:sqlite`, `node:test`, `--watch`. Every extra tool is one more thing two non-developers can break. Recommend the dev machine moves to 26.14.0 LTS at some point (security fixes). Nothing below *requires* it. | HIGH (run locally on 26.1.0); release dates LOW by seam (nodejs.org/dist/index.json) |
| **TypeScript via Node type stripping** | Built into Node 26 (stable since v24.12/v25.2) | Run `.ts` files with plain `node src/main.ts` | No build step, no `dist/`, no `tsx`, nothing to compile before the store starts. "One command to start" stays literally `node src/main.ts`. Limits: no `enum`, no runtime `namespace`, no parameter properties, no decorators, **no `.tsx`**, no tsconfig `paths`. Imports need the `.ts` extension. Type-only imports need `import type`. | HIGH (run locally; `process.features.typescript === "strip"`, no warning printed) |
| **`node:sqlite`** | Built in. Node 26.1.0 bundles SQLite 3.53.0. Stability **1.2 Release candidate** (since v25.7.0). | The one data file: products, variants, photos; later baskets, orders, owners | No native addon, so nothing to compile or download. It cannot break on a Node upgrade the way a `.node` binary can. Synchronous API, ideal for one process with a few visitors. Foreign keys are **on by default**, and so is `defensive` mode. Has `backup(db, path)` (online backup → Promise) and `createTagStore()`. Use the class **`DatabaseSync`**: see the rename note below. | HIGH (run locally: create, insert, select, BLOB round-trip as `Uint8Array`, STRICT tables); stability/rename LOW by seam (nodejs.org docs) |
| **Hono** | **4.13.23** (`latest`). Pin `~4.13`. `5.0.0-rc.1` is on the `next` tag, so do **not** take it in this milestone. | Routing, request/response, middleware, `c.html()` | Tiny, zero dependencies, Web-standard `Request`/`Response`. Its `html` helper gives safe server rendering without JSX or a template engine. `app.request('/path')` tests routes in-process with no port. Later milestones get built-ins: `hono/csrf`, `hono/secure-headers`, `hono/cookie`, `hono/basic-auth`, body parsing for the checkout (003) and back-office (006/007) forms. | HIGH (run locally: routing, `c.html`, escaping, nested arrays, `raw()`) |
| **@hono/node-server** | **2.1.11** (node ≥ 20, peer `hono ^4 \|\| ^5`) | Binds Hono to `node:http`; `serveStatic` for `/public` CSS | The official Node adapter. `serve({ fetch: app.fetch, port, hostname })` returns the `http.Server`, for a clean shutdown on SIGINT/SIGTERM. `serveStatic` comes from `@hono/node-server/serve-static`. | HIGH (installed and imported locally); API LOW by seam (hono.dev) |
| **SQLite file layout** | `data/kettlebird.db`, `PRAGMA journal_mode = DELETE` (the default; **not WAL**) | "One data file to back up" | In WAL mode, committed data can sit in `kettlebird.db-wal` until a checkpoint. SQLite says separating the DB from its WAL "might lose transactions or corrupt the database". With the rollback journal, the `.db` file *is* the data once a write ends. One process with low write volume gets nothing from WAL. | LOW by seam (sqlite.org/wal.html), MEDIUM (judgment) |

### Supporting Libraries

| Library | Version | Purpose | When to Use | Confidence |
|---------|---------|---------|-------------|------------|
| `hono/html` (part of `hono`) | 4.13.23 | `html\`...\`` tagged templates for views. Auto-escapes `${}` values. Arrays of nested `html` templates render. `raw()` is the explicit opt-out. | All views in 001. Product text comes from a seed file now and from owner input in 007. Escaping by default is what prevents XSS later. | HIGH (run locally: `<b>sencha</b>` → `&lt;b&gt;sencha&lt;/b&gt;`, `&` → `&amp;`) |
| `Intl.NumberFormat` (built in) | Node 26 ICU | CZK prices: `new Intl.NumberFormat('cs-CZ', { style: 'currency', currency: 'CZK', maximumFractionDigits: 0 })` | Every price on the page. Store prices as **integer haléře** (minor units), format at the edge. | HIGH (run locally: `1890` → `"1 890 Kč"`, both spaces U+00A0) |
| `node:sqlite` `backup()` | built in | `npm run backup` writes a consistent copy to `backups/kettlebird-YYYYMMDD-HHMM.db` while the store runs | From 001. It turns "copy one file" into a command the owners can run safely at any time. | LOW by seam (nodejs.org docs); typed in `@types/node` 26.6.11 (checked locally) |
| `node:test` + `node:assert/strict` (built in) | Node 26 | Unit tests: seed validation, money formatting, catalog grouping/sorting, repo queries against `:memory:` DB | From 001. Zero dependencies. `node --test` auto-discovers `*.test.ts` on Node 26.1. | HIGH (run locally) |
| **No validation library in 001** | — | Seed validation is a ~40-line hand-written checker in `src/seed/seed.schema.ts` that fails loudly with the file name and field. | Adopt **zod 4.6.x** (or valibot 1.5.x) at milestone 003, when real untrusted form input arrives. | MEDIUM (judgment) |
| **No image library in 001** | — | Seed photos are committed pre-resized (JPEG/WebP, about 800–1200 px, ≤ ~150 KB each) in `seed/images/`. | Evaluate **sharp 0.35.x** at milestone 007 (owner uploads). It is a native addon, so it gets its own decision then. | MEDIUM (judgment) |

### Development Tools

| Tool | Version | Purpose | Notes | Confidence |
|------|---------|---------|-------|------------|
| **TypeScript (tsc)** | **7.0.2** (native Go port, stable since 2026-07-08) | `npm run check` = `tsc --noEmit`. Type-checks only, never emits. | TS 7 defaults that bite: **`types` defaults to `[]`**, so you must set `"types": ["node"]` or `node:sqlite`/`process` are untyped. `strict` defaults to `true`. `rootDir` defaults to `./`. TS 7 ships **no programmatic API**, so typescript-eslint would need the `@typescript/typescript6` (6.0.2) alias. That is one more reason to skip ESLint here. | HIGH (run locally: tsc 7.0.2 accepted the config below with `node:sqlite` and Hono imports, exit 0); defaults LOW by seam (TS 7 announcement) |
| **@types/node** | **26.6.11** | Node 26 typings, including `node:sqlite` | Declares **only `DatabaseSync`/`StatementSync`**. It does **not** declare the new `Database` class yet. | HIGH (checked the `.d.ts` locally) |
| **@playwright/test** | **1.65.1** (matches the CLI already on the machine; node ≥ 20) | End-to-end: the catalog page shows every seeded product, groups, order, "Out of stock", CZK | Use the `webServer` option to start `node src/main.ts` against a **temporary DB file** on a **non-default port** (for example 3100), with `reuseExistingServer: !process.env.CI`. Run `npx playwright install chromium` once. The machine's browser cache has chromium builds 1234–1255, which may not match 1.65.1's revision. Chromium-only is enough for this test project. | HIGH (version on machine); config pattern MEDIUM |
| `node --watch` (built in) | Node 26 | `npm run dev` = `node --watch src/main.ts` | Replaces nodemon/tsx watch. | HIGH (stable built-in) |
| Formatter (optional) | Prettier 3.10.1 *or* Biome 2.6.9 | Consistent formatting | Optional, dev-only. Neither touches the run path. Skip a linter in 001. `tsc` strict mode catches what matters here. | LOW by seam (npm registry) |

---

## Key configuration (prescriptive)

**`package.json` (shape, not final):**

```json
{
  "name": "kettlebird",
  "private": true,
  "type": "module",
  "engines": { "node": ">=26.1.0" },
  "scripts": {
    "start": "node src/main.ts",
    "dev": "node --watch src/main.ts",
    "backup": "node scripts/backup.ts",
    "seed:reset": "node scripts/seed-reset.ts",
    "check": "tsc --noEmit",
    "test": "node --test",
    "test:e2e": "playwright test"
  },
  "dependencies": {
    "hono": "~4.13.23",
    "@hono/node-server": "~2.1.11"
  },
  "devDependencies": {
    "typescript": "~7.0.2",
    "@types/node": "~26.6.11",
    "@playwright/test": "1.65.1"
  }
}
```

**`tsconfig.json`.** Node's recommended block plus the TS 7 fixes (all verified with tsc 7.0.2 on this machine):

```json
{
  "compilerOptions": {
    "noEmit": true,
    "target": "esnext",
    "module": "nodenext",
    "rewriteRelativeImportExtensions": true,
    "allowImportingTsExtensions": true,
    "erasableSyntaxOnly": true,
    "verbatimModuleSyntax": true,
    "strict": true,
    "types": ["node"],
    "rootDir": "./"
  },
  "include": ["src", "scripts", "tests"]
}
```

`erasableSyntaxOnly` makes `tsc` reject `enum`, parameter properties and similar at check time, before Node rejects them at run time. Use `as const` objects or string-literal unions instead of enums, for example for the category kinds `green | black | oolong | herbal | teaware`.

**The only `node:sqlite` import site** (`src/db/connection.ts`):

```ts
import { DatabaseSync } from 'node:sqlite'; // see "rename" note; one-line change later
export function openDb(path: string): DatabaseSync {
  const db = new DatabaseSync(path, { timeout: 5000 }); // FKs + defensive are ON by default
  db.exec('PRAGMA journal_mode = DELETE;');             // keep all committed data in the one file
  return db;
}
```

**Static files.** `serveStatic({ root })` resolves `root` against `process.cwd()`. Compute it from `import.meta.dirname` so the store also works when someone starts it from another folder.

---

## Installation

```bash
# Once, after cloning (the owners do this one time):
npm ci

# Core (already listed in package.json)
npm install hono@~4.13.23 @hono/node-server@~2.1.11

# Dev dependencies
npm install -D typescript@~7.0.2 @types/node@~26.6.11 @playwright/test@1.65.1
npx playwright install chromium

# Every day after that:
npm start            # = node src/main.ts → http://127.0.0.1:3000
npm run backup       # consistent copy into backups/, safe while running
```

Commit `package-lock.json`, and use `npm ci` (not `npm install`) in the owner instructions so they always get the exact tested versions.

---

## Alternatives Considered

| Recommended | Alternative | When to Use Alternative |
|-------------|-------------|-------------------------|
| `node:sqlite` (built in) | **better-sqlite3 13.2.0** | Pick it if `node:sqlite` hits a real gap or regression. It is mature, has `db.transaction()`, `.pluck()`, and bundles a newer SQLite (3.54.1). Since **v13.0.0 it uses N-API with prebuilt binaries inside the package**, so the old "compile on every Node upgrade" pain is largely gone. It loaded on Node 26.1.0 without compiling (HIGH, run locally). Still a native `.node` file, and one more dependency. Avoid v13.1.0 (marked "not a viable release"). Because `connection.ts` is the only import site, a swap is a one-file change. |
| Hono 4 | **Express 5.3.0** | If the team already knows Express. It is fine, but it needs a template engine or a hand-rolled escape helper, and it has no built-in CSRF or secure-headers middleware. It also does not use Web-standard Request/Response. |
| Hono 4 | **Fastify 5.12.8** | For a JSON API with schema validation and high throughput. Its plugin/encapsulation model and view plugin (`@fastify/view` + an engine) are more ceremony than one catalog page needs. |
| Hono 4 | Plain `node:http`, no framework | If "zero `npm ci`" matters more than anything else: then `node src/main.ts` runs straight from a clone. Not worth it here. Static files, routing, forms, cookies and CSRF in 002–007 would all be hand-written. |
| `hono/html` tagged templates | Hono JSX (`hono/jsx`) | Only with a build step or `tsx`. Node type stripping does **not** run `.tsx`. JSX is nicer to write, but it breaks "no build step". |
| `hono/html` tagged templates | Eta 4.6.1 / other template files | If non-developers were to edit templates by hand. They are not. Templates in `.ts` get type-checked props. |
| Native type stripping | **tsx 4.23.15** | Only if a dependency forces `.tsx`, `enum` or decorators. It adds an esbuild binary to the run path, and its last release was 2026-09-20. |
| Native type stripping | `tsc` build to `dist/` | For publishing a library. For this app it adds a step between "edit" and "run" that the owners would have to understand. |
| Photos as BLOBs in the DB | Photos as files in `data/images/` | If photos grow past ~1 MB each or number in the thousands. SQLite's own measurements: BLOBs **< ~100 KB read faster from the DB** than from files. At tens of products this is irrelevant either way. Files would break "back up one file" as soon as owners upload photos (007). |
| Plain SQL + small repository modules | Drizzle ORM 0.45.4 / Kysely 0.29.9 | If the schema grows to dozens of tables. At 4–6 tables, plain SQL with `STRICT` tables and `PRAGMA user_version` migrations is simpler, and it has no driver-compatibility question with `node:sqlite`. |
| `journal_mode = DELETE` | WAL | Only with several processes or heavy concurrent writes. Neither applies, and WAL adds `-wal`/`-shm` side files that must travel with the `.db`. |

---

## What NOT to Use

| Avoid | Why | Use Instead |
|-------|-----|-------------|
| **WAL mode** (`PRAGMA journal_mode = WAL`) | Committed data can live only in `kettlebird.db-wal` until a checkpoint. If an owner copies just `kettlebird.db` while the store runs, they can lose orders or get a corrupt copy (sqlite.org/wal.html). | Default rollback journal (`DELETE`) plus `npm run backup` built on `backup()` |
| **`.tsx` / JSX views** | Node 26 type stripping does not support `.tsx`. It forces `tsx`, esbuild or a build step. | `hono/html` tagged templates in `.ts` |
| **`enum`, `namespace` with values, constructor parameter properties, decorators** | Not erasable, so Node throws `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX` at startup. `--experimental-transform-types` was **removed in v26.0.0**. | `as const` objects, string-literal unions, plain class fields. Enforce with `erasableSyntaxOnly`. |
| **tsconfig `paths` aliases** (`@/db`) | Node does not resolve them. Works in the editor, crashes at runtime. | Relative imports with `.ts` extension, or `package.json` `"imports"` (`#db/*`) |
| **`new Database(...)` from `node:sqlite` (the new name)** | Introduced in Node 26.11.0. **Absent on this machine's 26.1.0**, and **not in `@types/node` 26.6.11**. Both runtime and type-check would fail today. | `DatabaseSync`. It is a documentation-only deprecated alias (DEP0210) in 26.11+ and still works, with no runtime warning. Rename in one place once the machine is on ≥ 26.11 *and* `@types/node` declares `Database`. |
| **Hono 5 RC** (`hono@next`) | Pre-release. v4 → v5 deprecations (e.g. `app.mount()`, `hono/<adapter>` imports) are still moving. | `hono@~4.13` for this milestone; plan a deliberate upgrade later. |
| **Floating-point prices** (`189.0` as REAL) | Rounding errors once VAT, baskets and totals arrive (002/003). | `INTEGER` haléře (`price_halere = 18900`), formatted with `Intl.NumberFormat('cs-CZ', …)` |
| **sharp / image processing in 001** | Native addon with platform binaries. No uploads exist yet. | Commit pre-resized seed photos; decide in 007. |
| **ORMs / query builders in 001** | Adds driver-compatibility and migration-tool questions for 4–6 tables. | Plain SQL in repository modules, `STRICT` tables, `PRAGMA user_version` migrations |
| **nodemon, ts-node, tsx, dotenv** | All replaced by Node 26 built-ins (`--watch`, type stripping, `--env-file-if-exists`). | Built-ins |
| **ESLint + typescript-eslint** (in 001) | TS 7 has no programmatic API. typescript-eslint needs the TS 6 alias, which means two TypeScript versions for little gain on a tiny codebase. | `tsc --noEmit` strict; optional Prettier/Biome |
| **Docker / PM2 / systemd** | No hosting (PROJECT.md). Each adds a tool the owners would have to run. | `npm start` in a terminal; optional macOS `Start Kettlebird.command` double-click wrapper |
| **Seeding on every start** / seed that overwrites data | From 007 the owners edit products. A start-time reseed would wipe their changes. | Seed **only when the DB has no products** (first start). `npm run seed:reset` is dev-only and clearly named. |

---

## Stack Patterns by Variant

**If the dev machine is upgraded to Node ≥ 26.11 (e.g. 26.14.0 LTS):**
- Keep `DatabaseSync` until `@types/node` declares `Database`, then rename in `src/db/connection.ts` only.
- Because the deprecation is documentation-only (no runtime warning), there is no urgency.

**If `node:sqlite` shows a blocking bug (it is still a Release Candidate):**
- Swap to `better-sqlite3@^13.2.0` inside `src/db/connection.ts`.
- This works because both APIs are synchronous with `prepare().run/get/all`. v13's bundled N-API prebuilds remove the native-build risk on macOS arm64.

**If the owners want "double-click to start" rather than a terminal:**
- Add `Start Kettlebird.command` (macOS) that `cd`s to the repo and runs `npm start`, then opens `http://127.0.0.1:3000`.
- This adds no new technology. Probably belongs with the owner-README/ops work, not the catalog itself.

**If photos ever exceed ~1 MB each or the catalog reaches thousands of photos:**
- Reconsider files on disk + a backup script that zips DB + folder.
- Not expected for a family tea shop.

---

## Version Compatibility

| Package A | Compatible With | Notes |
|-----------|-----------------|-------|
| Node 26.1.0 | `node:sqlite` `DatabaseSync`, `backup()` | Verified locally. No `Database` export on 26.1.0. |
| Node ≥ 26.11.0 | `node:sqlite` `Database` (new name) + `DatabaseSync` (doc-deprecated alias) | LOW by seam (DEP0210/DEP0211, nodejs.org) |
| `@types/node@26.6.11` | `DatabaseSync`, `StatementSync`, `backup`, `createTagStore` | Does **not** declare `Database`/`Statement` yet (checked locally) |
| `hono@4.13.23` | `@hono/node-server@2.1.11` | Peer range `^4 \|\| ^5.0.0-0`; verified together on Node 26.1.0 |
| `@hono/node-server@2.1.11` | Node ≥ 20 | engines field |
| `typescript@7.0.2` | `@types/node@26.6.11`, `module: nodenext`, `erasableSyntaxOnly`, `rewriteRelativeImportExtensions`, `allowImportingTsExtensions` | Verified locally (exit 0). Needs `"types": ["node"]`. |
| `@playwright/test@1.65.1` | Node ≥ 20 | Browser revision must match: run `npx playwright install chromium` |
| `better-sqlite3@13.2.0` (fallback only) | Node ≥ 22; prebuilt `darwin-arm64.node` | Verified loading on Node 26.1.0 without compiling |

---

## Gaps / things not verified

- **Hono 5 timeline**: only a release candidate exists (`5.0.0-rc.1`). No official migration guide was found. Irrelevant for 001 if pinned to `~4.13`.
- **`node:sqlite` → Stable**: still 1.2 Release Candidate in the 26.14.0 docs. No date found for "Stable". The single-import-site rule covers the risk.
- **Playwright `toHaveText` and U+00A0**: `cs-CZ` currency output uses no-break spaces (`"1 890 Kč"`). Whether a given Playwright matcher normalises U+00A0 was not tested. Assert with a regex (`/1\s890\sKč/`) or a shared formatter in tests.
- **Context7/Tavily** were unavailable, so library docs were read on first-party sites via WebFetch. The core behaviour was confirmed by running it locally.

---

## Sources

- **Run locally on this machine (2026-12-01, Node v26.1.0, npm 11.13.0, macOS arm64)**: `node:sqlite` create/insert/select/BLOB, SQLite 3.53.0, exports list (`DatabaseSync, Session, StatementSync, backup, constants`); type stripping (`process.features.typescript = "strip"`, no warnings); Hono 4.13.23 `html` escaping, nested arrays and `raw()`; `@hono/node-server` 2.1.11 import; better-sqlite3 13.2.0 prebuilt load (SQLite 3.54.1); `tsc` 7.0.2 with the tsconfig above (exit 0); `node --test` discovering `*.test.ts`; `Intl.NumberFormat('cs-CZ', CZK)` output; `@types/node` 26.6.11 `sqlite.d.ts` contents. **HIGH**
- npm registry (`npm view`, 2026-12-01): hono 4.13.23 (next 5.0.0-rc.1), @hono/node-server 2.1.11, better-sqlite3 13.2.0, typescript 7.0.2, @types/node 26.6.11, @playwright/test 1.65.1, express 5.3.0, fastify 5.12.8, drizzle-orm 0.45.4, kysely 0.29.9, tsx 4.23.15, sharp 0.35.6, zod 4.6.7, valibot 1.5.0, prettier 3.10.1, @biomejs/biome 2.6.9. **HIGH (registry is authoritative for versions)**
- https://nodejs.org/dist/index.json: Node 26.14.0 (2026-11-30, LTS "Lithium" from 26.13.0). LOW by seam
- https://nodejs.org/api/sqlite.html and https://nodejs.org/docs/v26.1.0/api/sqlite.html: Stability 1.2 RC since v25.7.0; `Database` rename; constructor options; `defensive` default; `backup()`. LOW by seam
- https://nodejs.org/api/deprecations.html: DEP0210 / DEP0211, documentation-only, v26.11.0. LOW by seam
- https://nodejs.org/api/typescript.html: type stripping stable (v24.12/v25.2), `--experimental-transform-types` removed in v26.0.0, unsupported syntax, `.tsx` unsupported, recommended tsconfig. LOW by seam
- https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/: TS 7.0 stable 2026-07-08, changed defaults (`types: []`, `strict: true`, `rootDir`), no API in 7.0, `@typescript/typescript6` alias. LOW by seam
- https://hono.dev/docs/getting-started/nodejs and https://hono.dev/docs/helpers/html: `serve()`, `serveStatic` root resolves against cwd, `html`/`raw`. LOW by seam
- https://github.com/WiseLibs/better-sqlite3/releases: v13.0.0 N-API + bundled prebuilds; v13.1.0 not viable; v13.2.0 notes. LOW by seam
- https://www.sqlite.org/wal.html: WAL file is part of the DB state and must travel with it. LOW by seam
- https://www.sqlite.org/intern-v-extern-blob.html: BLOBs < ~100 KB read faster in-DB than from files. LOW by seam

---
*Stack research for: small server-rendered store catalog (Kettlebird, milestone 001)*
*Researched: 2026-12-01*
