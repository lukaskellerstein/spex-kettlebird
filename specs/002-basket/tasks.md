---

description: "Task list for 002 Basket"
---

# Tasks: Basket

**Input**: Design documents from `specs/002-basket/`

**Prerequisites**: plan.md, spec.md, research.md (B1 to B12), data-model.md,
contracts/ (http-routes.md, basket-ui.md, browser-storage.md), quickstart.md

**Built on**: plan choice **A** (browser script and `localStorage`, research
B1). If the owner picks choice B, research, contracts, plan, and this file
must change before `/speckit-implement`.

**Tests**: included. The plan names each test file, and quickstart.md part B
maps every FR and SC to a test level. Write each test task before its
implementation task, and see it fail first.

**Organization**: tasks are grouped by user story, so each story can be built
and tested on its own.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no open dependency)
- **[Story]**: the user story of the task (US1 to US4)
- Paths are from the repo root. One project at the root, as in 001.

## Fixed values for every task

- Sample stock in the e2e store (research B12): Sencha 12, Cast-iron teapot 3,
  Yixing clay teapot 1, Gyokuro 0, Porcelain cup 0.
- The stock count never reaches the browser: not in HTML, not in JSON, not in a
  `max` attribute, not in a `data-*` attribute (001 FR-011).
- HTML on the server is built only with `html` from `hono/html`. Never `raw()`.
- The browser script never builds HTML from stored data. It sets text with
  `textContent`. The only HTML it puts in the page is the `html` field of a
  `/basket/view` answer.
- No cookie, no `<form>`, no checkout, no payment, no login (FR-016, FR-025).
- Every visitor text is in contracts/basket-ui.md → "Texts". Use it word for word.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: let the toolchain check browser JavaScript, and open the 001
guards for the one script file.

- [X] T001 Change `tsconfig.json`: add `"allowJs": true` and `"checkJs": true`, and add `"public/*.js"` to `include` (research B6). Run `npm run typecheck` and make sure it still passes.
- [X] T002 [P] Make sure `npm run lint` (Biome) checks `public/*.js`: the `files.includes` in `biome.json` already has `"**"`, so only change `biome.json` if a test run shows the files are skipped.
- [X] T003 [P] Change the guards in `tests/unit/html-safety.test.ts`: (a) `src/` may hold `<script` only as the exact tag `<script type="module" src="/static/basket.js"></script>` in `src/web/pages/layout.ts`; all other `src/` files still must not hold `<script`. (b) `public/` must not hold `<script` or `url(http` (keep). (c) New: `public/*.js` must not hold `eval(`, `new Function`, `insertAdjacentHTML`, `outerHTML`, or `document.write`, and `innerHTML` may appear in `public/basket.js` only, exactly once (the `#basket-area` write). (d) New: `public/*.js` must not hold `fetch('http` or `fetch("http` (no other sites).

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: the pure basket rules (server and browser), the texts, the page
frame, the CSP, and the shared JSON route frame. Every story needs them.

**⚠️ CRITICAL**: no user story work can start until this phase is complete.

### Texts

- [X] T004 In `src/messages.ts`, add one exported function for each server text of contracts/basket-ui.md → "Texts": `storeClosed()` → `The store is closed for a moment. Please try again later.`; `inBasket(name)` → `{name} is in your basket`; `noMoreInStock()` → `We do not have more of this in stock`; `outOfStock()` → `Out of stock`; `noLongerInStore()` → `This product is no longer in the store`; `droppedNamed(name)` → `{name} is no longer in the store, so we took it out of your basket.`; `droppedUnnamed()` → `A product is no longer in the store, so we took it out of your basket.`; `basketEmpty()` → `Your basket is empty`; `shippingNote()` → `Shipping is not in the total. It comes at the checkout.`; `noScript()` → `Turn on JavaScript in your browser to use the basket.`; `itemCount(n)` → `0 items` / `1 item` / `{n} items`. Then change `src/web/pages/closed-page.ts` to use `storeClosed()` instead of its own string.
- [X] T005 [P] Add tests for every new text in `tests/unit/messages.test.ts`: exact words, `itemCount(0)` = `0 items`, `itemCount(1)` = `1 item`, `itemCount(2)` = `2 items`, and the closed page still shows the same text.

### Server rules (no HTTP, no SQL)

- [X] T006 [P] Write `tests/unit/parse-basket.test.ts` for every rule of research B4: body is not an object → bad; no `lines` array → bad; more than 200 lines → bad; `productId` not a whole number ≥ 1 → bad (add only); a line is dropped with no note when `id` is not "a whole number ≥ 1", or `amount` is not "a whole number from 1 to 999", or `name` is not "a string of up to 200 characters" (also `1.5`, `"2"`, `0`, `1000`, `-1`, `null`, missing fields, extra fields ignored); an empty string `name` is accepted (memory mode, research B9); two lines with one `id` join into one at the place of the first, amounts added, the sum capped at 999 (browser-storage.md → Read rules).
- [X] T007 Write `src/basket/parse-basket.ts` (no HTTP, no SQL, no schema library): `parseBasketBody(value: unknown)` → `{ ok: true, lines: StoredLine[] } | { ok: false }`, and `parseAddBody(value: unknown)` → the same plus `productId`. Export `type StoredLine = { id: number; amount: number; name: string }` and `MAX_LINES = 200`, `MAX_AMOUNT = 999`, `MAX_NAME = 200`. Make T006 pass.
- [X] T008 [P] Write `tests/unit/basket.test.ts` for every row of research B5, with plain `Product` objects (no database). `checkBasket`: product gone → line dropped, its stored name in `dropped`; stock 0 → status `out-of-stock`, no `linePriceCzk`, not in `totalCzk`, amount kept; amount > stock → amount = stock, `lowered: true`; else `linePriceCzk` = price of now × amount (a changed price shows the new price, FR-012); `totalCzk` = sum of in-stock line prices (`0` when all are out of stock); `count` = sum of all amounts, out-of-stock lines too; stored order kept. `addToBasket`: `unknown`, `out-of-stock`, `at-limit` (amount = stock), `added` (+1, or a new line with amount 1 at the end); teapot and cup the same as a tea (FR-002); names in the result are the names of now. Add an SC-003 table test: at least 10 baskets, total equals the sum of price × amount of in-stock lines, to the koruna.
- [X] T009 Write `src/basket/basket.ts`: `checkBasket(lines: StoredLine[], products: Product[]): BasketView` and `addToBasket(lines, productId, products): AddResult`, with the types of data-model.md → "Basket view", "View line" (`status: 'in-stock' | 'out-of-stock'`, `linePriceCzk?: number`, `lowered: boolean`), and "Add result" (`result: 'added' | 'at-limit' | 'out-of-stock' | 'unknown'`). `addToBasket` first applies the `checkBasket` rules to the stored lines (gone lines out, amounts clamped, names of now), then the add. Also export `toStoredLines(view)` → `{ id, amount, name }[]` with the names of now. Make T008 pass.

### Browser rules (no DOM)

- [X] T010 [P] Write `tests/unit/basket-core.test.ts` (it imports `../../public/basket-core.js` directly, research B12), with a fake storage object: read rules of browser-storage.md (no key → empty; not JSON, not an object, or `v` not `1` → empty, no throw; a bad line is dropped; two lines with one `id` join, amounts added up to 999); write gives exactly `{"v":1,"lines":[…]}` with only `id`, `amount`, `name`; `isValidAmountText` accepts only `^[1-9][0-9]{0,2}$` (`"1"`, `"999"` yes; `"0"`, `"-2"`, `"1.5"`, `"abc"`, `""`, `"1000"`, `" 3"` no); `setAmount`, `removeLine`, `countItems`; `itemCountText` equals `itemCount` of `src/messages.ts` for 0, 1, 2, 57; `CLOSED_TEXT` equals `storeClosed()` of `src/messages.ts`; the storage test (write, read, delete key `kettlebird.test`) returns false when the fake storage throws; memory mode: `encodeHash([{id:12,amount:2},{id:1,amount:1}])` = `b=12.2,1.1`, and `decodeHash` drops bad parts and gives empty names.
- [X] T011 Write `public/basket-core.js` (`// @ts-check`, ES module, JSDoc types, no DOM, under about 150 lines): `STORAGE_KEY = 'kettlebird.basket'`, `TEST_KEY = 'kettlebird.test'`, `CLOSED_TEXT`, `storageWorks(storage)`, `readBasket(storage)`, `writeBasket(storage, lines)`, `isValidAmountText(text)`, `setAmount(lines, id, amount)`, `removeLine(lines, id)`, `countItems(lines)`, `itemCountText(n)`, `encodeHash(lines)`, `decodeHash(hash)`. Storage is passed in as an argument. Make T010 pass, and make `npm run typecheck` pass on it.

### Page frame, headers, route frame

- [X] T012 Change the CSP in `src/web/app.ts` to exactly `default-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self'; style-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` (contracts/http-routes.md, research B11). Update the `CSP` constant in `tests/integration/app-frame.test.ts` to the same string, and change its "no `<script`" check (line 74) to "only the one module script tag, no inline script".
- [X] T013 Change `src/web/pages/layout.ts`: in `<head>`, add `<script type="module" src="/static/basket.js"></script>`; in `<header>`, after the `<p>`, add `<nav aria-label="Basket"><a class="basket-link" href="/basket">Basket <span class="basket-count">0 items</span></a></nav>` (contracts/basket-ui.md → "Changes to the 001 page frame"). The server always writes `0 items`. Add a test in `tests/integration/app-frame.test.ts`: the store page, the closed page, and the not-found page each hold the basket link and the script tag (FR-007).
- [X] T014 Create `src/web/basket-routes.ts` with `basketRoutes({ store }: { store: CatalogStore }): Hono` and one shared JSON frame for its `POST` routes: `bodyLimit` from `hono/body-limit` at 16 KB → `413 { "error": "bad-request" }`; `Content-Type` not `application/json` → `415 { "error": "bad-request" }`; body not JSON → `400 { "error": "bad-request" }`; `store.listProducts()` throws → `console.error(pageReadError())`, `console.error(error)`, then `503 { "error": "closed" }` (never the HTML closed page); every answer has `Cache-Control: no-store` and sets no cookie. Mount it in `src/web/app.ts` before `app.notFound`. `GET /basket/add` and `GET /basket/view` stay `404`.
- [X] T015 Create `public/basket.js` (`// @ts-check`, ES module, imports `./basket-core.js`) with only the start part: test the storage once with `storageWorks(localStorage)` inside `try`; if it fails, use memory mode (an in-memory list, filled from `location.hash` with `decodeHash`); read the basket; write `itemCountText(countItems(lines))` into every `.basket-count` with `textContent`; export nothing. A write that throws switches to memory mode (browser-storage.md → Write rules). Keep a small `post(path, body)` helper that calls `fetch` with `Content-Type: application/json` and returns the parsed JSON, or `null` on a network error or a status that is not `200`.
- [X] T016 [P] Add base styles to `public/styles.css`: the header basket link (`.basket-link`, `.basket-count`) and a shared button style, at least 44 × 44 px (basket-ui.md → Layout rules), contrast 4.5 : 1.

**Checkpoint**: `npm run typecheck`, `npm run lint`, and `npm test` pass. Every
page shows `Basket 0 items`. The basket rules are tested with no HTTP.

---

## Phase 3: User Story 1 - Put a product in the basket (Priority: P1) 🎯 MVP

**Goal**: an "Add to basket" button on each in-stock product. A press adds 1,
shows a note, and updates the basket link, with no reload and no page jump.

**Independent Test**: start the store with the sample products. Add Sencha,
then Cast-iron teapot, then Sencha again. The basket link shows `3 items`.

### Tests for User Story 1 ⚠️

> Write these tests first. See them fail before the implementation.

- [X] T017 [P] [US1] Change `tests/integration/store-page.test.ts`: replace the "no `<button>`" check of the FR-017 test with: each in-stock product `li` has `id="product-{id}"`, exactly one `<button type="button" class="add-to-basket" data-product-id="{id}" hidden>Add to basket</button>`, and an empty `<p class="basket-note" role="status"></p>`; each out-of-stock product has no button (FR-001, FR-003, SC-004); teaware has the button the same as a tea (FR-002); the page has no `<form>`, no `data-stock`, and no `max=` (001 FR-011).
- [X] T018 [P] [US1] Write the add part of `tests/integration/basket-routes.test.ts` with `app.request()` on a temp database (as the 001 integration tests): each `result` of contracts/http-routes.md (`added` with note `{name} is in your basket`, `at-limit`, `out-of-stock`, `unknown`) with its `lines`, `count`, and `note`; out-of-stock and unknown never change `lines`; a stored name that differs from the product gets the name of now; `415`, `413`, `400` (not JSON, no `lines`, 201 lines, bad `productId`) each with `{ "error": "bad-request" }`; `503 { "error": "closed" }` when the store throws; `Cache-Control: no-store`; no `Set-Cookie`.
- [X] T019 [P] [US1] Change `tests/e2e/store-page.spec.ts`: the "offers no form and no button (FR-017)" test now checks no `<form>`, and that the only buttons are `.add-to-basket` buttons on in-stock products.
- [X] T020 [P] [US1] Write `tests/e2e/basket-add.spec.ts` (all 4 Playwright projects): story 1 scenarios 1 to 5; the basket link text after each add (`1 item`, `2 items`, `3 items`); `window.scrollY` is the same before and after a press (FR-005); Gyokuro and Porcelain cup show `Out of stock` and no button; Yixing clay teapot: the first press adds, the second shows `We do not have more of this in stock` and no number (FR-020); the link count changes in under 1 s (SC-006); the stored value in `localStorage` holds only `v`, `id`, `amount`, `name`.

### Implementation for User Story 1

- [X] T021 [US1] Change `renderProduct` in `src/web/pages/store-page.ts`: put `id="product-${product.id}"` on the `li`; when `product.stock >= 1`, add after the stock mark `<button type="button" class="add-to-basket" data-product-id="${product.id}" hidden>Add to basket</button>` and `<p class="basket-note" role="status"></p>` (contracts/basket-ui.md → "Store page: each product"). No other data attribute. Make T017 pass.
- [X] T022 [US1] Add `POST /basket/add` to `src/web/basket-routes.ts`: parse with `parseAddBody` (`400` on bad), call `addToBasket(lines, productId, store.listProducts())`, answer `200 { result, lines, count, note }` with the note texts of `src/messages.ts` (T004). Make T018 pass.
- [X] T023 [US1] Add the store page part to `public/basket.js`: remove `hidden` from every `.add-to-basket`; on click, set the button `disabled`, `post('/basket/add', { lines, productId })`, then store the answer `lines`, update every `.basket-count`, write the `note` into the `.basket-note` of the same product with `textContent`, and enable the button again. If `result` is `out-of-stock` or `unknown`, hide the button. If the call fails, write `CLOSED_TEXT` in the note and do not change the basket. The page must not move (no focus jump, no reload).
- [X] T024 [P] [US1] Add store page styles to `public/styles.css`: `.add-to-basket` (44 × 44 px at least) and `.basket-note`, in the product card at 360 px and 1280 px with no sideways scroll.

**Checkpoint**: T017 to T020 pass. A visitor adds products and sees the count.

---

## Phase 4: User Story 2 - See what is in the basket (Priority: P1)

**Goal**: a basket page with one line for each product: photo, name, price for
one, amount, line price, the total, and the shipping note.

**Independent Test**: put 2 × Sencha and 1 × Cast-iron teapot in the basket.
Open the basket. The lines show `378 Kč` and `1 290 Kč`, and the total
`1 668 Kč`.

### Tests for User Story 2 ⚠️

- [X] T025 [P] [US2] Write `tests/integration/basket-page.test.ts`: `GET /basket` → `200`, `text/html; charset=utf-8`, `Cache-Control: no-cache`, `<title>Kettlebird — your basket</title>`, `<h2>Your basket</h2>`, the `<noscript>` text, an empty `<div id="basket-area" aria-live="polite">`, the `Back to the store` link to `/`, and it does not read products (`GET /basket` is `200` even when `listProducts` throws). `renderBasketArea` HTML: the structure of basket-ui.md → "Basket area" (photo or placeholder with `alt` = name, `<h3>` name, `.price` with unit, `.amount-input` with `value` and no `max`, `.amount-down` `disabled` at amount 1, `.line-price`, empty `.line-note`, `.remove` with `aria-label="Remove {name}"`); an out-of-stock line has class `out-of-stock`, `Out of stock`, `.remove`, and no amount controls and no line price (FR-026); `.line-note` says `We do not have more of this in stock` when `lowered` (FR-027); one `.dropped` `<p>` per gone product before the list, with the name, or the unnamed text for an empty name (FR-028, FR-029); total `0 Kč` when every line is out of stock; `.shipping-note` (FR-010); empty basket → `<p class="empty">Your basket is empty</p>` (FR-013); all dropped → the notes, then `Your basket is empty`; a product name like `<b>Tea & "Co"</b>` is escaped everywhere (001 R4); no checkout, payment, or login link, and no `<form>` (FR-016); no name or email field (FR-023).
- [X] T026 [P] [US2] Add the view part to `tests/integration/basket-routes.test.ts`: `POST /basket/view` → `200 { lines, count, html }` with gone products out, amounts clamped, and names of now in `lines`; prices of now after a price change in SQL (FR-012); a product made out of stock in SQL (FR-026), a stock lowered below the amount (FR-027), and a deleted row (FR-028); story 2 numbers (`378 Kč`, `1 290 Kč`, total `1 668 Kč`, with no-break spaces from `formatPrice`); the same errors as `/basket/add`.
- [X] T027 [P] [US2] Write `tests/e2e/basket-view.spec.ts`: story 2 scenarios 1 to 6 (lines in added order, photo, name, price, amount, line price, total, shipping note, empty basket text and link, back link keeps the basket); at 360 px `document.documentElement.scrollWidth <= 360` (FR-015, SC-007); no checkout link.

### Implementation for User Story 2

- [X] T028 [US2] Create `src/web/pages/basket-page.ts`: `renderBasketPage()` (the page frame of basket-ui.md → "Basket page", through `renderLayout`, with the `<noscript>` text from `noScript()`), and `renderBasketArea(view: BasketView)` (basket-ui.md → "Basket area"). Use `formatPrice` from `src/catalog/price.ts`, the unit from `groupByCode(...).unit` in `src/catalog/groups.ts`, `/photos/{id}` or `/static/placeholder.svg` as on the store page, and the texts of `src/messages.ts`. A `dropped` entry that is an empty string renders `droppedUnnamed()`. No `max` attribute, no `data-stock`. Make the HTML part of T025 pass.
- [X] T029 [US2] Add `GET /basket` (renders `renderBasketPage()`, `200`, `text/html; charset=utf-8`, `Cache-Control: no-cache`, reads no products) and `POST /basket/view` (parse with `parseBasketBody`, `checkBasket(lines, store.listProducts())`, answer `200 { lines: toStoredLines(view), count, html: await renderBasketArea(view) }`) to `src/web/basket-routes.ts`. Make T025 and T026 pass.
- [X] T030 [US2] Add the basket page part to `public/basket.js`: when `#basket-area` is on the page, `post('/basket/view', { lines })`; on success put `html` into `#basket-area` with `innerHTML` (the one allowed place), store the answer `lines`, update every `.basket-count`; on failure write `<p class="closed">` with `CLOSED_TEXT` by `textContent` and do not change the stored basket. In memory mode, set the `href` of `.basket-link` and `.back-to-store` to carry `#` + `encodeHash(lines)` after every change (browser-storage.md → Memory mode).
- [X] T031 [P] [US2] Add basket page styles to `public/styles.css`: one `.basket-line` per row, photo about 72 px wide on the left and text on the right at 360 px, a wider list at 1280 px, `.total`, `.shipping-note`, `.dropped`, `.out-of-stock`, and no sideways scroll at 360 px (basket-ui.md → Layout rules).

**Checkpoint**: stories 1 and 2 together are the smallest useful slice. T025
to T027 pass.

---

## Phase 5: User Story 3 - Change the amount, or take a product out (Priority: P2)

**Goal**: `+`, `−`, a typed amount, and `Remove` on each line. The line price,
total, and count change with no reload.

**Independent Test**: put 1 × Sencha in the basket. Change the amount to 3,
then to 1, then remove it. After each step, check the line price, the total,
and the link.

### Tests for User Story 3 ⚠️

- [X] T032 [P] [US3] Write `tests/e2e/basket-change.spec.ts`: story 3 scenarios 1 to 5; `+` gives amount 3 and `567 Kč`; typed `1.5`, `0`, `-2`, `abc` each put the old value back and send no request (FR-021); typed `50` on Sencha gives amount 12 and `We do not have more of this in stock` (FR-020); `−` is `disabled` at 1 (scenario 4); `Remove` on the last line shows `Your basket is empty` and `0 items`; an out-of-stock line has only `Remove` (set up through `localStorage` with Gyokuro's id); focus returns to the same control of the same line after an answer, or to the `<h2>` when the line is gone; each change shows in under 1 s (SC-006).

### Implementation for User Story 3

- [X] T033 [US3] Add the change part to `public/basket.js`, with one delegated `click` and one `change` listener on `#basket-area` (the area is replaced after each answer): `.amount-up` → `setAmount(+1)`; `.amount-down` → `setAmount(−1)` only when the amount is 2 or more; `.amount-input` on `change` → if `isValidAmountText(value)`, `setAmount(Number(value))`, else put the old value back and send nothing; `.remove` → `removeLine`. Each change writes the store at once (before the call), then refreshes through `post('/basket/view')` as in T030 (browser-storage.md → Write rules). After the answer, put the focus back on the same control (class) of the same `data-product-id` line, else on the `<h2>` (basket-ui.md → "Script behavior").
- [X] T034 [P] [US3] Add the amount control styles to `public/styles.css`: `.amount` row with `.amount-down`, `.amount-input`, `.amount-up` (each at least 44 × 44 px), `.remove`, and `.line-note`, all in one row or wrapped cleanly at 360 px.

**Checkpoint**: T032 passes. Stories 1 to 3 work.

---

## Phase 6: User Story 4 - The basket stays after the visitor leaves (Priority: P2)

**Goal**: the basket stays in the same browser across page loads, tabs, and a
browser restart, and does not show in another browser.

**Independent Test**: put 2 products in the basket. Close the browser. Open
the store again in the same browser. The basket holds the same 2 products and
amounts.

### Tests for User Story 4 ⚠️

- [X] T035 [P] [US4] Write `tests/e2e/basket-keep.spec.ts` (research B12): add 2 × Sencha, close the page, open a new page in the same context → `2 items` and 2 × Sencha (FR-022, SC-005); save `storageState`, open a new context from it → the same basket ("close the browser"); two pages in one context: add a teapot in page 2, page 1's basket link updates through the `storage` event, and the basket page of page 1 shows the teapot (scenario 2); a fresh context → `0 items` (scenario 3).

### Implementation for User Story 4

- [X] T036 [US4] Add the tabs part to `public/basket.js`: listen to the `storage` event for `STORAGE_KEY` only; on it, read the basket again and update every `.basket-count`; on the basket page also refresh `#basket-area` through `post('/basket/view')` (browser-storage.md → Tabs). Last write wins. Make T035 pass.

**Checkpoint**: all 4 stories work on their own.

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: edge cases across stories, safety, speed, docs.

- [X] T037 [P] Write `tests/e2e/basket-edge.spec.ts`: storage blocked through `addInitScript` (make `localStorage.setItem` and `getItem` throw): story 1 and story 2 still work while the page is open, the link carries `#b=…`, and no technical error text shows (FR-029); a dropped product in memory mode shows `A product is no longer in the store, so we took it out of your basket.`; JavaScript off (`javaScriptEnabled: false`): no visible `Add to basket` button, and the basket page shows `Turn on JavaScript in your browser to use the basket.` (research B10); `/basket/view` answering `503` (through `page.route`) shows the closed text in `#basket-area`, and the stored basket does not change; `localStorage` set to `not json` → empty basket, no error; an amount of `500` → amount lowered with the line note; an id of `9999` → `{name} is no longer in the store, so we took it out of your basket.` (quickstart D).
- [X] T038 [P] Add a stock-leak test to `tests/integration/basket-routes.test.ts`: set the stock of each sample product to a rare number in SQL (for example 7331), then check that no answer of `GET /`, `GET /basket`, `POST /basket/add`, and `POST /basket/view` holds that number, a `max=` attribute, or a `data-stock` attribute (001 FR-011). Also check that no answer sets a cookie and that the data file still has `user_version = 1` and no new table (FR-025).
- [X] T039 [P] Add a speed test to `tests/integration/speed.test.ts`: `POST /basket/view` with 100 lines on a temp database with 100 products answers in under 50 ms (plan → Performance Goals).
- [X] T040 [P] Add a short basket part to `OWNERS-GUIDE.md`, in the plain style of that file: the basket lives in each visitor's browser, the owners do not see baskets, nothing new to back up, and Safari can clear a basket after 7 days with no visit (plan → Risks).
- [X] T041 Run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run test:e2e` in this worktree. All must pass. If port 4546 is busy, set `E2E_PORT` to a free port and report it.
- [X] T042 Walk through `specs/002-basket/quickstart.md` parts C and D by hand with `npm start`, and note any step that does not match in this file.
  - 2026-12-01: walked by a script that drives `npm start` (port 4547, temp data file) in Chromium 360 px, Chromium 1280 px, and WebKit 360 px, with screenshots checked by eye. Every step of C (stories 1 to 3, and "stop the store, press +") and D (1 to 5) matched. Not walked: C story 4 "quit the browser" and the private window and Safari "block all cookies" rows. `tests/e2e/basket-keep.spec.ts` and `basket-edge.spec.ts` cover them in Playwright only.
  - Playwright with `javaScriptEnabled: false` never draws `<noscript>`. So `basket-edge.spec.ts` checks the `<noscript>` text in the DOM. A real browser with JavaScript off shows it.

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: no dependencies.
- **Foundational (Phase 2)**: needs Setup. Blocks every story.
- **US1 (Phase 3)** and **US2 (Phase 4)**: need Foundational. They do not
  need each other: US2 tests set up the basket through `localStorage` or the
  JSON body, not through the add button.
- **US3 (Phase 5)**: needs US2 (it changes the lines that US2 renders).
- **US4 (Phase 6)**: needs Foundational. Its tests use the add button (US1)
  and the basket page (US2), so run it after both.
- **Polish (Phase 7)**: after the stories you want to ship.

### Inside Phase 2

- T004 before T005, T010, T011, T014 (texts), and before T028.
- T006 → T007. T008 → T009. T007 before T009 (`StoredLine` type).
- T010 → T011. T011 before T015.
- T012 before T014 (both change `src/web/app.ts`). T013 after T012 (both
  change `tests/integration/app-frame.test.ts`).

### Inside each story

- Tests first, and they fail. Then server HTML, then routes, then
  `public/basket.js`, then styles.
- `src/web/basket-routes.ts` is changed by T014, T022, T029: in that order.
- `public/basket.js` is changed by T015, T023, T030, T033, T036: in that order.
- `public/styles.css` is changed by T016, T024, T031, T034: in that order.
- `tests/integration/basket-routes.test.ts` is changed by T018, T026, T038: in
  that order.

---

## Parallel Example: Phase 2

```bash
# The three test files of the pure rules, together:
Task: "T006 Write tests/unit/parse-basket.test.ts"
Task: "T008 Write tests/unit/basket.test.ts"
Task: "T010 Write tests/unit/basket-core.test.ts"
```

## Parallel Example: User Story 1

```bash
# All US1 tests together, before the implementation:
Task: "T017 Change tests/integration/store-page.test.ts"
Task: "T018 Write the add part of tests/integration/basket-routes.test.ts"
Task: "T019 Change tests/e2e/store-page.spec.ts"
Task: "T020 Write tests/e2e/basket-add.spec.ts"
```

## Parallel Example: User Story 2

```bash
Task: "T025 Write tests/integration/basket-page.test.ts"
Task: "T026 Add the view part to tests/integration/basket-routes.test.ts"
Task: "T027 Write tests/e2e/basket-view.spec.ts"
```

## Parallel Example: Polish

```bash
Task: "T037 Write tests/e2e/basket-edge.spec.ts"
Task: "T039 Add a speed test to tests/integration/speed.test.ts"
Task: "T040 Add a basket part to OWNERS-GUIDE.md"
```

---

## Implementation Strategy

### MVP first (stories 1 and 2)

1. Phase 1: Setup.
2. Phase 2: Foundational. This blocks every story.
3. Phase 3: US1. Stop and check: the count changes on add.
4. Phase 4: US2. Stop and check: the basket page shows the right totals.

The spec says stories 1 and 2 together are the smallest useful slice. A basket
that the visitor cannot see is no help.

### Incremental delivery

1. Setup and Foundational → the rules are tested, every page has the link.
2. US1 → products go in the basket.
3. US2 → the visitor sees the basket. First release.
4. US3 → the visitor fixes amounts.
5. US4 → the basket stays across tabs and restarts (most of it already works
   through `localStorage`; this phase adds the tabs part and the proof).
6. Polish → edge cases, leak test, speed, owners' guide.

---

## Notes

- [P] tasks use different files and have no open dependency.
- Do not commit unless the owner asks.
- 001 tests that check "no `<button>`", "no `<script>`", or the old CSP change
  in T003, T012, T017, T019. No other 001 test may change.
