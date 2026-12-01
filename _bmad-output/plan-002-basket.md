---
title: '002 Basket'
type: feature
ticket: ''
created: '2026-12-01'
status: built
baseline_revision: 'e6c8ff3bedc86c892554b5554716f8d07e20eb62'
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

**Problem:** A customer who wants several teas must list them in an email or on the phone. The checkout (003) needs a basket to take its items from.

**Approach:** A visitor puts products in a basket from the catalog page, changes the amount or takes a product out, and sees the basket on its own page with a total. The basket lives in a cookie in the visitor's browser; the server renders everything, still with no client-side JavaScript.

**Success signal:** On the running store, a visitor adds two teas and a cup, changes one amount, removes one item, and `/basket` shows the right lines and total. The e2e test proves the same.

**Decisions (human, 2026-12-01):** loose work, no initiative (as 001). An out-of-stock product cannot be put in the basket. The visitor can change the amount and take an item out. Teapots and cups go in the basket too. The basket shows a total: the sum of the items; shipping comes in 003. The basket stays in the visitor's browser until the order is placed; there is no account. The amount in the basket is capped at the stock: "Add" at the cap changes nothing, and the basket says "Only n in stock". When a basket product later goes out of stock, its line stays, marked "Out of stock", left out of the total, and the visitor can remove it.

## Boundaries & Constraints

**Always:**
- The cookie holds only product ids and amounts, never prices or names. Every page reads price, name, and stock fresh from the database.
- Amounts are whole numbers from 1 up; 0 or a remove takes the item out.
- Every basket change is a `POST` form that answers `303` to a `GET` page (post/redirect/get), so reload and back do not repeat it.
- Cookie: `HttpOnly`, `SameSite=Lax`, `Path=/`, long `Max-Age`. A `POST` whose `Origin` header names another host gets `403`.
- Any bad or tampered cookie value is cleaned, never an error page.
- All text into HTML is escaped (as 001).

**Never:**
- No checkout, name, address, shipping, or payment (003, 004). No sizes (009). No account or server-side basket table.
- No client-side JavaScript, no front-end or CSS framework, no new runtime dependency.
- Do not change the products schema or the seed.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| Add in-stock | `POST /basket/add` id=2, stock 7 | Line amount +1; `303` back to `/#product-2`; header shows count | No error expected |
| Add again | Same product already ×1 | Amount 2, still one line | No error expected |
| Add at the cap | Amount already = stock | Amount unchanged; basket line says "Only n in stock" | `303`, no change |
| Amount above stock | quantity=20, stock 7 | Amount set to 7 | No error expected |
| Sold out later | Basket line, stock now 0 | Line shown "Out of stock", not in the total, can be removed | No error expected |
| Add out-of-stock | Product with stock 0 | Basket unchanged; catalog shows no add button for it | `303`, no change |
| Change amount | `POST /basket/update` id=2, quantity=3 | Amount 3 | No error expected |
| Amount 0 | quantity=0 | Line removed | No error expected |
| Remove | `POST /basket/remove` id=2 | Line removed | No error expected |
| Bad amount | quantity=`-1`, `abc`, `2.5` | Basket unchanged | `303`, no change |
| Unknown product | id not in DB, in form or cookie | Ignored; dropped from the cookie | No crash |
| Tampered cookie | `basket=<script>,x:y` | Treated as empty or cleaned | No crash |
| Empty basket | No cookie | `/basket` says the basket is empty, link to the store | No error expected |
| Big body | Form body > 1 KB | Basket unchanged | `413` |
| Cross-site post | `Origin: https://evil.example` | Basket unchanged | `403` |
| Unknown POST path | `POST /nope` | Nothing changes | `405` (as now) |

</frozen-after-approval>

## Code Map

- `src/server.ts` -- `createApp(db)` router: today only `GET`/`HEAD`, others `405`. Add `GET /basket` and the three `POST /basket/*` routes here. Keep `resolveImagePath`, `serveImage`, `startServer`, `main` as they are. `sendHtml` sets security headers; reuse it.
- `src/catalog.ts` -- `Product`, `isInStock`, `formatPrice`, `listGroups` (reads all products ordered by id). Reuse; add a lookup of products by id here.
- `src/render.ts` -- `layout(title, body)` (header has the store name only), `renderProduct`, `renderCatalogPage(groups)`, `escapeHtml`, inline `STYLE`. Catalog cards carry `data-product-id`.
- `src/db.ts` -- schema and seed. Do not change.
- `test/catalog.test.ts` -- `dbWith(products)` and `product(overrides)` helpers build an in-memory DB; it calls `createApp` through a real HTTP server. Reuse the same pattern in a new test file.
- `e2e/global-setup.ts`, `playwright.config.ts` -- one shared store on `PORT=0` with a temp DB; tests read `KETTLEBIRD_URL`. Basket tests need a fresh browser context each (default per test), so they do not share a basket.
- Seed facts the e2e can use: "Dragon Well" green, 450 Kč, stock 7; "Oriental Beauty" oolong, stock 0.

## Tasks & Acceptance

**Execution:**
- [x] `src/basket.ts` -- pure logic: `parseBasket(cookie)` → `Map<id, qty>` (drops bad parts), `serializeBasket(map)`, `addItem` / `setQuantity` / `removeItem` with the stock rules, `basketLines(db, map)` → lines with current product data, line totals, and `totalHalere`; `itemCount` -- one unit-testable module.
- [x] `src/catalog.ts` -- `getProductsByIds(db, ids)` -- the basket needs fresh rows for its ids.
- [x] `src/render.ts` -- header link "Basket (n)" on every page; on each in-stock card an "Add to basket" form, plus "In basket: n" when present; `renderBasketPage(lines, total)` with per-line amount form, remove button, line price, and "Total" with the note "Shipping is added at checkout"; empty-basket text -- server-rendered UI.
- [x] `src/server.ts` -- read the `basket` cookie per request; `GET /basket`; `POST /basket/add|update|remove` with urlencoded body (1 KB cap), `Origin` check, `Set-Cookie`, `303`; pass count to all pages -- routing.
- [x] `test/basket.test.ts` -- node:test for every I/O matrix row, cookie round-trip, and total maths.
- [x] `e2e/basket.spec.ts` -- add Dragon Well twice and one teaware item, see the count; on `/basket` change an amount, remove a line, check the total; out-of-stock card has no add button; basket survives a page reload.
- [x] `README.md` -- one short paragraph for the owners: what the basket does and that it lives in the customer's browser.

**Acceptance Criteria:**
- Given an empty basket, when the visitor clicks "Add to basket" on Dragon Well twice, then the header shows "Basket (2)" and `/basket` shows one Dragon Well line ×2 at 900 Kč.
- Given a basket with items, when the visitor closes the tab and opens the store again in the same browser, then the basket is the same.
- Given a basket with a tea and a cup, when the visitor opens `/basket`, then the total equals the sum of price × amount of all lines.

## Implementation Notes

- New `src/basket.ts` holds the cookie format and the stock rules; `src/server.ts` routes `GET /basket` and `POST /basket/add|update|remove`; `src/catalog.ts` gained `getProductsByIds` (shares a `toProduct` helper with `listGroups`).
- Choices the plan left open: the header count sums all lines, sold-out lines too; a sold-out line can only be removed; amounts above a lowered stock are cut on the next page view; a duplicate id in the cookie keeps the first amount; `GET` on a `/basket/*` action is `405` with `Allow: POST`; HTML pages send `Cache-Control: no-store`.
- Verification: typecheck clean; 65 unit tests pass; 10 Playwright tests pass (Chromium outside the Claude sandbox).

## Plan Change Log

## Review Triage Log

Pass 1 (quick lens). Verdicts: high 0, medium 0, low 2, false 1, maybe-false 1. Lens found all three ACs met and every matrix row tested.

| # | Finding | Verdict | Route | Evidence / action |
|---|---------|---------|-------|-------------------|
| 1 | `src/server.ts` image 404 and unparsable-URL 404 show "Basket (0)" | low | reject | Real, but only on a broken image URL or a malformed request line. The fix threads the basket into `serveImage`, more than a direct correction. |
| 2 | Header count includes sold-out lines that the total leaves out | false | reject | By the human decision, a sold-out line stays in the basket; the header counts what is in the basket, and `/basket` shows why the total is lower. |
| 3 | `isCrossOrigin` compares `Origin` host with raw `Host` header | maybe-false | defer | Browsers send `Host` without a default port, and today the store is reached directly on localhost. A proxy that rewrites `Host` would turn every basket click into `403` (medium, unverified). Settled by the hosting choice. |
| 4 | `POST /basket/add` with an unknown id redirects to `/basket`, not the store | low | patch | Direct correction: an add that finds no product goes back to `/`, as an invalid id already does. |

## Design Notes

- Cookie, not `localStorage`: 001 forbids client-side JavaScript, and the server must render the basket. Format: `basket=2:1.5:3` (`id:qty` joined by `.`), only digits, `:` and `.`, so no encoding is needed. Max 50 lines.
- `Max-Age` is 400 days, the most Chrome keeps. 003 clears the cookie when the order is placed.
- After "Add", go back to `/#product-<id>` so the visitor keeps shopping; the card shows "In basket: n". Card `<li>` gets `id="product-<id>"`.
- Prices are never stored in the basket. If the owner changes a price, the basket shows the new one.
- Example line on `/basket`: `Dragon Well · 450 Kč · [2] [Update] [Remove] · 900 Kč`.

## Verification

**Commands:**
- `npm run typecheck` -- expected: no errors
- `npm test` -- expected: all unit tests pass
- `npm run test:e2e` -- expected: all Playwright tests pass (Chromium runs outside the Claude sandbox on macOS)
