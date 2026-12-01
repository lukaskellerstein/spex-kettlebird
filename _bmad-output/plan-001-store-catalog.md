---
title: '001 Store catalog'
type: feature
ticket: ''
created: '2026-12-01'
status: built
baseline_revision: '0ba4d8a6a031c63421af9aef86961296255c2bad'
route: 'full'
route_source: 'auto'
risk: 'low'
review: 'quick'
review_source: 'pinned'
lenses_ran: ['quick']
review_loop_iteration: 0
context: ['{project-root}/IDEA.md']
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Kettlebird customers cannot see what is for sale, or if it is in stock, without an email or a call. The repo has no app yet, and every later spec (002–010) builds on this one.

**Approach:** One small web app: TypeScript on Node with SQLite, one process and one data file. Its home page lists the products in groups (green, black, oolong, herbal, then "Teapots and cups"). Each product shows a photo, a short text, a price in CZK, and "In stock" or "Out of stock". A seed file in the repo fills an empty database with sample products.

**Success signal:** On a fresh clone, `npm install && npm start` and a browser at `http://localhost:3000` shows the five groups with sample products. The e2e test proves the same.

**Decisions (human, 2026-12-01):** loose work, no initiative. Country Czechia, currency Czech koruna (CZK). Teapots and cups show, in their own group after the four tea kinds. An out-of-stock product stays on the page, marked "Out of stock". First products come from a seed file in the repo.

## Boundaries & Constraints

**Always:**
- Runtime needs only Node (24 or later) — no native modules, no build step, no other server. Use built-in `node:sqlite` and Node's own TypeScript type stripping.
- All data in one SQLite file under `data/` (gitignored). Backup = copy that one file.
- Prices stored as integer haléře (minor units of CZK), shown in `cs-CZ` CZK format, for example `450 Kč`.
- Group order is fixed: green, black, oolong, herbal, teapots and cups. A group with no products is not shown.
- Every product text that goes into HTML is escaped.
- A README tells two non-developers how to install, start, stop, and back up the store.

**Never:**
- No basket, checkout, payment (002, 003, 004). No sizes (009).
- No back office and no edit routes (006, 007). The seed runs only into an empty database; it never overwrites data.
- No hosting, domain, or deploy config.
- No front-end framework, no CSS framework, no ORM, no client-side JavaScript.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| First start | No `data/kettlebird.db` | Create the file, schema, and seed products; page shows them | No error expected |
| Restart | DB has products | Seed does not run again; data stays as it is | No error expected |
| Stock 0 | A product with `stock = 0` | Product stays in its group, marked "Out of stock" | No error expected |
| Stock > 0 | A product with `stock = 12` | Marked "In stock"; the count is not shown | No error expected |
| Empty group | No oolong products | No oolong heading on the page | No error expected |
| HTML in text | Name or text holds `<script>` | Shown as text, not run | Escape on render |
| Unknown path | `GET /nope` | 404 page | No crash |
| Missing image | `GET /images/missing.svg` | 404 | No crash |
| Path escape | `GET /images/../data/kettlebird.db` | 404, file not served | Resolve and check the path stays in `public/` |
| Port busy | Port 3000 in use | Clear message naming the port and `PORT=3001 npm start` | Exit with code 1 |

</frozen-after-approval>

## Code Map

Greenfield. The repo holds only `IDEA.md`, `.gitignore`, BMad files (`_bmad/`, `.claude/`), and `skills-lock.json`. Do not change any of these, except `.gitignore`.

- Node `v26.1.0` here: `node:sqlite` (`DatabaseSync`) works, and `process.features.typescript` is `strip`, so `node src/server.ts` runs TypeScript directly.
- Type stripping means: only erasable TS syntax (no `enum`, no `namespace`, no parameter properties), and imports end in `.ts`.
- Playwright `1.65.1` and its browsers are on the machine; npm registry is reachable.

## Tasks & Acceptance

**Execution:**
- [x] `package.json`, `tsconfig.json`, `.gitignore` -- `"type": "module"`, `engines.node >=24`, scripts `start`, `test` (`node --test`), `test:e2e` (Playwright), `typecheck` (`tsc --noEmit`). Dev deps only: `typescript`, `@types/node`, `@playwright/test`. tsconfig: `noEmit`, `strict`, `allowImportingTsExtensions`, `erasableSyntaxOnly`. Ignore `data/` and Playwright output -- the app has zero runtime deps.
- [x] `src/db.ts` -- open the DB (path from `DB_PATH`, default `data/kettlebird.db`, make the folder), create table `products` (id, kind, name, description, image, price_halere, stock), seed from `seed/products.json` when the table is empty -- one data file.
- [x] `src/catalog.ts` -- `KINDS` with labels in fixed order; `listGroups(db)` returns non-empty groups in that order; `formatPrice(halere)` -- pure logic, unit-testable.
- [x] `src/render.ts` -- `escapeHtml`, `renderCatalogPage(groups)` with inline CSS, `renderNotFound()` -- HTML strings only.
- [x] `src/server.ts` -- `node:http`: `GET /` page, `GET /images/<file>` from `public/images/` with path check, 404 else; `PORT` default 3000; clear port-busy message -- the one process.
- [x] `seed/products.json`, `public/images/*.svg` -- about 12 sample products over all five groups, at least one with `stock: 0`; simple SVG pictures as stand-in photos -- test project data.
- [x] `test/catalog.test.ts` -- node:test unit tests for the I/O matrix: grouping order, empty group hidden, stock flag, price format, escaping, seed runs once, path escape blocked.
- [x] `e2e/catalog.spec.ts`, `playwright.config.ts` -- start the server on a free port with a temp `DB_PATH`; check group headings in order, one tea's photo/text/price/stock, an "Out of stock" product.
- [x] `README.md` -- for the two owners: what to install (Node 24+), `npm install`, `npm start`, open the URL, stop with Ctrl+C, back up `data/kettlebird.db`, reset by deleting it.

**Acceptance Criteria:**
- Given a fresh clone with Node 24+, when the owner runs `npm install` then `npm start`, then `http://localhost:3000` shows headings Green, Black, Oolong, Herbal, Teapots and cups, in that order.
- Given the page, when a visitor looks at any product, then it shows a photo, a name, a short text, a price ending in `Kč`, and "In stock" or "Out of stock".
- Given the owner stops and starts the app, when the page loads, then the products are the same and no product is doubled.

## Implementation Notes

- `src/server.ts` exports `createApp`, `startServer`, `resolveImagePath` and only listens when run directly, so unit tests drive the real handler. Images are confined to `public/images/` (stricter than `public/`), and only image extensions are served.
- The startup line prints the actual bound port, so e2e uses `PORT=0`: `e2e/global-setup.ts` spawns `node src/server.ts` with a temp `DB_PATH`, reads the URL from stdout and hands it to tests in `KETTLEBIRD_URL`; teardown kills the server and deletes the temp folder.
- Port busy message suggests `PORT=<port+1> npm start` (so `PORT=3001 npm start` for the default port).
- `npm test` uses `node --test "test/**/*.test.ts"` so the Playwright spec is not picked up by node:test.
- Products within a group are listed in insert (id) order, i.e. seed-file order.
- Dev deps pinned: `typescript ^5.9.3`, `@types/node ^24.19.4`, `@playwright/test 1.65.1` (matches installed browsers).
- Verification: typecheck clean; 23 unit tests pass; 5 Playwright tests pass (Chromium must run outside the Claude sandbox on macOS); manual `npm start` smoke on port 3457 showed the five headings in order, two "Out of stock", image 200, `/nope` 404, `/images/../data/kettlebird.db` 404, Ctrl+C clean stop.

## Plan Change Log

## Review Triage Log

Pass 1 (quick lens). Verdicts: high 0, medium 1, low 5, false 0, maybe-false 0. Lens found all three ACs met.

| # | Finding | Verdict | Route | Evidence / action |
|---|---------|---------|-------|-------------------|
| 1 | `src/server.ts` `listen(port)` binds all interfaces; on macOS starts while `127.0.0.1:<port>` is taken | medium | patch | Reproduced: with a blocker on `127.0.0.1`, the store printed "running" and did not exit. Fix: listen on `127.0.0.1`; test blocker binds `127.0.0.1`. |
| 2 | `src/server.ts` `main`: empty `PORT` → port 0 → random port | low | patch | `Number('') === 0` passes the range check. Direct correction: empty = unset. |
| 3 | `src/server.ts:784` hint says `PORT=65536` when 65535 is busy | low | reject | Nobody runs the store on 65535; the fix adds a branch. |
| 4 | `src/db.ts` `seedIfEmpty` re-seeds when all products are gone, not only on a new DB | low | reject | No path in this change removes products (no back office until 006/007). The fix guards state this change cannot reach. Flagged to the user for 007. |
| 5 | `e2e/global-setup.ts` leaks the child server and temp dir when startup fails | low | patch | The failure path never kills `child` or removes `dataDir`. Direct cleanup on that path. |
| 6 | `test/catalog.test.ts` shipped-seed test does not check image files exist | low | patch | `resolveImagePath` only checks name and extension. Add an existence assert. |
| 7 | `README.md` quoted start line incomplete; Node 24 `ExperimentalWarning` not explained | low | patch | Server prints `  (press Ctrl+C to stop)` too. Owners are non-developers. Reword and add one sentence. |

## Design Notes

- Store text is in English, like `IDEA.md`. Only the price uses Czech format.
- Price in haléře, not whole crowns: the payment spec (004) will need minor units, and this costs nothing now. `formatPrice(45000)` → `450 Kč` (no decimals when whole).
- `kind` is a text column with a check: `'green' | 'black' | 'oolong' | 'herbal' | 'teaware'`. The label for `teaware` is "Teapots and cups".
- No separate seed command: seeding on first start is one step less for the owners.

## Verification

**Commands:**
- `npm run typecheck` -- expected: no errors
- `npm test` -- expected: all unit tests pass
- `npm run test:e2e` -- expected: all Playwright tests pass

**Manual checks (if no CLI):**
- `npm start`, open `http://localhost:3000`, see five groups with photos, prices in Kč, and one "Out of stock".
