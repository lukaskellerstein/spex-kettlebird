# Research: Basket

**Feature**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md)

The stack of 001 stays: Node.js 26, TypeScript with no build step, Hono,
`node:sqlite`, `node:test`, Playwright (001 research R1 to R15). This file
settles only what is new for the basket. The decisions are B1 to B12.

---

## B1. Where the basket lives: `localStorage`, with a small browser script

**Decision**: the basket lives in the visitor's browser, in `localStorage`. A
small browser script (plain JavaScript ES modules, no build step) reads and
writes it. The server keeps no basket and sets no cookie. When the script
needs prices, stock, or names, it sends the basket to the server, and the
server answers. The server does not save what it gets.

This ends the 001 rule "no JavaScript in the browser" (001 research R4). It is
the one big choice of this plan, and the owner must agree to it (plan.md,
"Open decision").

**Rationale**:

- FR-005: the visitor stays at the same place on the store page. With a
  script, the page does not change at all. A form post reloads the page, and
  a jump to an anchor puts the product at the top of the screen, not at the
  same place.
- FR-019: the line price, the total, and the count change with no reload.
- FR-028: the basket must name a product that is gone from the store. The
  server cannot know the name of a row that is gone. So the browser keeps the
  name with each line. In `localStorage` that costs nothing. In a cookie, 100
  lines with names come close to the 4 096-byte cookie limit.
- FR-029: if the browser does not let the store keep data, a script can hold
  the basket in memory while the page is open (B9). A cookie-only basket stops
  working at once when cookies are off.
- FR-025: the server never stores a basket. It only checks one when the
  browser asks.
- No cookie means no ambient login state, so cross-site request forgery
  (CSRF, a foreign site that makes the visitor's browser send a request) has
  nothing to misuse. The two new routes change nothing on the server (B3).

**Costs**:

- A visitor with JavaScript turned off sees the products, but cannot use the
  basket. The page says so in a `<noscript>` note (B10). Under 1 % of visitors
  turn JavaScript off.
- Safari deletes the script data of a site after 7 days of Safari use with no
  visit to that site (Intelligent Tracking Prevention). So in Safari, a basket
  that waits longer than that is gone. See plan.md, "Risks".

**Alternatives considered**:

- **A cookie and HTML forms, no script.** The server reads the basket from a
  cookie and renders every page. This keeps the 001 rule. Rejected as the
  default because FR-005 then is only close (anchor jump), FR-028 needs names
  in a cookie near the size limit, and FR-029 fails when cookies are off. It
  also adds CSRF protection to every form. It is the fallback choice in the
  open decision.
- **Forms and a cookie, plus a script on top (progressive enhancement).**
  Works with and without a script. Rejected: two code paths for one feature,
  and twice the tests, for under 1 % of visitors.
- **A basket in the server database, keyed by a cookie.** Breaks FR-025: the
  owners must not keep baskets. It also adds a table to back up.
- **`IndexedDB`.** More power than a list of under 100 lines needs, and an
  async API for no gain.

## B2. Who does the math: the server

**Decision**: the server makes every number and every text that the visitor
reads about a line: the price of now, the line price, the stock mark, the
total, and the notes. The browser script keeps only ids, amounts, and names,
and the item count in the basket link.

**Rationale**:

- One price formatter (`formatPrice`, 001 R8), one stock rule, one place for
  texts. The unit tests of 001 already cover them.
- FR-012: the server always has the price of now. The browser never shows an
  old price, because it never stores one.
- FR-011: the stock count never leaves the server. The server clamps the
  amount and sends back only the result.

**Alternatives considered**: a JSON list of products, and the math in the
browser. Rejected: a second price formatter in the browser, and the stock
count would have to go to the browser to clamp amounts.

## B3. Two JSON routes, both with no side effects

**Decision**:

- `POST /basket/add`: the basket and one product id in, the new basket and a
  result out.
- `POST /basket/view`: the basket in, the checked basket and the basket HTML
  out.

The full shape is in [contracts/http-routes.md](contracts/http-routes.md).
Both routes only read the product table. They write nothing.

**Rationale**:

- `POST`, not `GET`, because the basket goes in the body. A basket in a URL
  ends up in the browser history and in server logs.
- The "add" step needs the stock (FR-003, FR-020), and the stock is on the
  server only (B2). So "add" is a server call.
- "Change the amount" and "Remove" change the list in the browser, then call
  `/basket/view`. One route renders the basket for every case, so one set of
  tests covers it.
- `/basket/view` returns the HTML of the basket, made by the server with
  `html` from `hono/html` (001 R4). The script puts it in the page. So the
  escaping rules of 001 still hold for every product value.

**Alternatives considered**: one route with an `action` field. Rejected:
add and view answer different questions, and two small routes are easier to
test.

## B4. Input checks on the server

**Decision**:

- Body limit 16 KB (Hono `bodyLimit`). A basket of 100 lines with long names
  is about 8 KB.
- `Content-Type` must be `application/json`. Else `415`.
- Body that is not a JSON object with a `lines` array: `400`.
- Each line: `id` a whole number ≥ 1, `amount` a whole number from 1 to 999,
  `name` a string of up to 200 characters. A line that breaks a rule is
  dropped without a note. The browser already checks the same rules (B8), so
  only a changed or broken `localStorage` gets here.
- Two lines with the same `id`: the server joins them into one, and adds the
  amounts (FR-004).
- More than 200 lines: `400`. The store has under 100 products (001).
- Hand-written checks in `src/basket/parse-basket.ts`. No schema library: the
  shape is small, and every dependency must earn its place (plan.md).

**Rationale**: a basket from the browser is input from outside. The checks
stop bad data before it reaches SQL or HTML.

## B5. The rules for a line, in one pure function

**Decision**: `checkBasket(lines, products)` in `src/basket/basket.ts` has no
HTTP and no SQL. It takes the lines from the browser and the products of now,
and gives back a `BasketView` (see [data-model.md](data-model.md)):

| Case | Result | Requirement |
|:--|:--|:--|
| Product gone | Line dropped. Its stored name goes to the "dropped" list. | FR-028 |
| Stock 0 | Line stays, status `out-of-stock`, no line price, not in the total. | FR-026 |
| Amount > stock | Amount lowered to the stock. Line note `We do not have more of this in stock`. | FR-020, FR-027 |
| Else | Line price = price of now × amount. | FR-008, FR-012 |
| Total | Sum of line prices of in-stock lines. | FR-009 |
| Count | Sum of all amounts, out-of-stock lines too. | FR-007 |

`addToBasket(lines, productId, products)` uses the same rules, plus:

| Case | Result |
|:--|:--|
| Product gone | `unknown`. Basket not changed. |
| Stock 0 | `out-of-stock`. Basket not changed. (FR-003) |
| Amount in basket already = stock | `at-limit`. Basket not changed. (FR-020) |
| Else | `added`. Amount + 1, or a new line with amount 1 at the end. (FR-004) |

**Rationale**: the rules sit in `src/basket/`, next to `src/catalog/`, with no
database or HTTP. So unit tests cover every case in milliseconds (001 plan,
structure decision).

**One text for two cases.** FR-020 (the visitor asks for too many) and FR-027
(the stock dropped since) both lower the amount. Both use the text `We do not
have more of this in stock`. One text keeps the page simple, and neither text
shows the stock count (001 FR-011).

## B6. The browser script: two files, no build step

**Decision**:

- `public/basket-core.js`: pure basket logic. Read and write the stored
  basket, check an amount, set an amount, remove a line, count items. No DOM.
  Storage is passed in, so `node:test` tests it with a fake storage.
- `public/basket.js`: the page part. It finds the buttons, the basket link,
  and the basket area, calls the two routes with `fetch`, and puts the result
  in the page.
- Both are plain JavaScript ES modules with JSDoc types and `// @ts-check`.
  `tsc --noEmit` checks them (`allowJs`, `checkJs` in `tsconfig.json`). Biome
  lints them.
- The layout loads `<script type="module" src="/static/basket.js">` on every
  page. A module script waits for the HTML by itself, so it needs no
  `DOMContentLoaded` handler.

**Rationale**: no bundler and no build step, the same as 001 R2. Under 300
lines in all. Browsers load ES modules natively.

**Alternatives considered**:

- TypeScript in the browser: needs a build step (browsers do not strip
  types). Rejected by 001 R2.
- htmx or Alpine.js: a new dependency to learn and keep up to date for
  4 actions. Rejected.

## B7. What is stored

**Decision**: one `localStorage` key, `kettlebird.basket`. The value is JSON
with a version number:

```json
{ "v": 1, "lines": [{ "id": 12, "amount": 2, "name": "Sencha" }] }
```

The full rules are in [contracts/browser-storage.md](contracts/browser-storage.md).

- No price and no stock in storage (B2, FR-012).
- The name is a copy, for FR-028 only. The page always shows the name from
  the server.
- If the value is not valid JSON, has another `v`, or has bad lines, the
  script drops what is bad and goes on. It never shows an error (FR-029 spirit).
- After every server answer, the script stores the `lines` that the server
  sent back. So the stored basket is always the checked one.

**Rationale**: `v` lets 009 (sizes) change the line shape later. A line in 009
needs a size, and the script can then move `v: 1` data to `v: 2`.

## B8. Amount input and its checks

**Decision**:

- Each in-stock line has a `−` button, a number field, and a `+` button, and a
  `Remove` button.
- The field is `<input type="number" inputmode="numeric" min="1" step="1">`.
  It has **no `max` attribute**: a `max` shows the stock count (001 FR-011).
- The script takes the field value on `change` (Enter, or leaving the field).
  It accepts only `^[1-9][0-9]{0,2}$` (1 to 999). Else it puts the old value
  back (FR-021). The server clamps to the stock (FR-020).
- `−` at amount 1 does nothing (story 3, scenario 4). The button is
  `disabled` at 1.
- An out-of-stock line has no amount controls. It has only `Remove` (FR-026).

**Rationale**: `+` and `−` make the common change one tap on a phone (SC-002).
The field covers a big change, for example 1 to 10.

## B9. When the browser does not let the store keep data

**Decision**:

- The script tests `localStorage` once: write, read, and delete a test key in
  a `try`. If any step throws, the script uses a basket in memory.
- In memory, the basket lives only while the page is open. To carry it from
  the store page to the basket page and back, the script writes it into the
  link: `/basket#b=12.2,9.1` (id `.` amount, lines joined by `,`). The part
  after `#` never goes to the server.
- Names are not in the link, so a dropped product in this mode gets a general
  note. This mode is rare, and FR-029 asks only that the basket works while
  the page is open, with no technical error.
- Private windows: `localStorage` works there, and the browser clears it when
  the window closes. Nothing to do (edge case).

**Rationale**: FR-029 with no cookie and no server state.

## B10. The page with no script

**Decision**:

- The server renders "Add to basket" buttons with the `hidden` attribute. The
  script removes `hidden` when it starts. So a visitor with no script never
  sees a button that does nothing.
- The basket page has `<noscript><p>Turn on JavaScript in your browser to use
  the basket.</p></noscript>`.
- The basket link in the header works without a script. It goes to the basket
  page, which shows the note.

## B11. Security headers

**Decision**: the CSP of 001 R15 gets these changes:

- `script-src 'self'`: only the store's own script files. No inline script,
  no `eval`.
- `connect-src 'self'`: `fetch` only to the store.
- `form-action 'none'`: the store has no forms.

`default-src 'self'` already allows the first two. They are written out, so a
later change to `default-src` cannot open them by mistake.

The JSON routes answer with `Cache-Control: no-store`, so no cache keeps a
basket.

## B12. Tests for a browser script

**Decision**:

- `node:test` unit tests import `public/basket-core.js` directly. Node runs
  plain ES modules, so no extra tool is needed.
- Playwright tests (001 R14) cover the page part in Chromium and WebKit, at
  360 px and 1280 px.
- Persistence (story 4): close the page and open a new page in the same
  browser context, which keeps `localStorage`. A new context is "another
  browser" (scenario 3). A test with a saved `storageState` covers "close the
  browser".
- FR-029: an `addInitScript` makes `localStorage` throw, then the test runs
  story 1 and story 2.
- FR-005: the test reads `window.scrollY` before and after "Add to basket",
  and expects the same value.
- The e2e store uses a fresh data file (001 `playwright.config.ts`), so the
  sample stock is known: Sencha 12, Cast-iron teapot 3, Yixing clay teapot 1,
  Gyokuro 0, Porcelain cup 0.
- To test "stock drops" and "product gone" (FR-026 to FR-028) without a back
  office (007), integration tests use a temp database and change rows with
  SQL. E2E tests change `localStorage` to hold an amount above the stock, or
  an id that does not exist.
