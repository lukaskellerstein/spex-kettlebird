# Design

## Context

See proposal.md for the motivation, and the spec `basket` for the behavior.

What is there today (checked on 2026-12-01, after 001):

- One `node:http` server with a sync handler in `src/routes.ts`. It accepts
  only `GET` and `HEAD`. Any other method gets 405 with `Allow: GET, HEAD`.
- Pages are server-rendered with the escaping `html` template
  (`src/html.ts`). There is no client JavaScript. The page CSP has no
  `script-src`, and it already has `form-action 'self'`.
- `src/catalog.ts` reads the products for the catalog. On purpose, it gives
  the page only `inStock`, never the stock count.
- Prices are whole numbers in haléře. `formatPrice` in `src/money.ts` gives
  `189 Kč` and `1 290 Kč` with no-break spaces.
- The data file layout is at version 1. `products.id` is an
  `INTEGER PRIMARY KEY`. `npm run reset` deletes all products and inserts them
  again, so ids can point to another product after a reset.
- The test seed has "sencha" (stock 5, 189 Kč), "Gyokuro" (stock 0), "Assam"
  (stock 8), "Chamomile" (stock 3), "Clay teapot" (stock 2, 1 290 Kč) and
  "Tea cup" (stock 4). That covers every basket scenario, so the seed stays as
  it is.
- The e2e tests run in parallel against one shared data file.

Constraints:

- EU cookie rules: the basket cookie must be strictly needed and short-lived,
  or the store needs a consent step first. It has none (owners, 2026-12-01).
- Two owners with no developer run the store. No new dependency, no build
  step, no new thing to back up.
- 003 (checkout) builds on the basket: it reads the lines, checks them, and
  empties the basket when the order is placed.

## Goals / Non-Goals

**Goals:**

- A basket that works with no client JavaScript: plain HTML forms, POST, and
  a redirect.
- One place that checks a basket against the current stock and price. The
  basket page, the catalog and later the checkout all use it.
- POST only where the basket needs it, and only from the store's own pages.

**Non-Goals:**

- No change to the data file layout.
- No stock hold: a product in a basket stays for sale to everyone. 003 checks
  the stock again when it places the order.
- No product photo on the basket page. The line shows the name.
- No merge of baskets across browsers or devices.

## Decisions

### D1. The basket lives in one cookie, not in the data file

The cookie `basket` holds the lines: the product id and the amount, in the
order they first went in. Example: `basket=12:2.7:1` means 2 of product 12,
then 1 of product 7.

- Attributes: `Path=/; Max-Age=7200; HttpOnly; SameSite=Lax`. Each change
  sends the cookie again, so the 2 hours count from the last change.
- When the basket becomes empty, the store sends `basket=; Path=/; Max-Age=0`
  with the same attributes. So an empty basket leaves no cookie.
- No `Secure` flag yet: the store runs on plain `http://` (001). Add it when
  the store gets HTTPS.
- The cookie holds no price and no name. The store reads them from the data
  file each time, so a changed cookie cannot change a price.
- Parse rules: at most 50 lines. Each line is `<id>:<amount>`, with an id of
  1 to 15 digits and an amount from 1 to 9999. A second line for the same id
  is dropped. If any part breaks these rules, the store treats the whole
  basket as empty. A visitor never writes the cookie by hand, so a strict
  rule costs nothing.
- No format version. A basket lives 2 hours at most. If 009 (sizes) changes
  the line format, an old cookie fails the parse and the basket starts empty
  once.

Alternatives:

- Baskets in SQLite, with a random basket id in the cookie: it needs a layout
  step, a cleanup of old baskets, and an expiry check on the server. Every
  backup gets baskets that nobody needs. The owners cannot use them either.
- `localStorage` with client JavaScript: it breaks the no-script rule of 001.
  The EU rules treat `localStorage` like a cookie, so it saves nothing.
- A signed cookie: nothing to protect. The visitor can only change their own
  amounts, and the store checks them against the stock each time.

### D2. Forms, POST and a 303 redirect

| Route | Method | Form fields | Answer |
|:--|:--|:--|:--|
| `/basket` | GET, HEAD | — | the basket page |
| `/basket/add` | POST | `product` | 303 to `/#product-<id>` |
| `/basket/update` | POST | `product`, `amount` | 303 to `/basket` |
| `/basket/remove` | POST | `product` | 303 to `/basket` |

- The redirect after each POST means a reload never sends the form again.
- Every other route stays `GET` and `HEAD` only. A wrong method on a POST
  route gets 405 with `Allow: POST`. A wrong method elsewhere gets 405 with
  `Allow: GET, HEAD`, as now.
- The fragment `#product-<id>` is the `id` of the product heading on the
  catalog card, so the browser scrolls back to the product.
- The amount field is `<input type="number" min="0" step="1"
  inputmode="numeric">`, with no `max`. With a `max`, the browser blocks the
  form and shows its own message. The store's message names the stock
  instead (spec: Amount not above the stock).

Alternative: a small script that adds with `fetch` and no page load. It needs
a CSP change and a second code path. The page loads are small and local.

### D3. One basket check: `readBasket`

`src/basket.ts` has pure functions for the lines, and one function that
reads the data file:

- `addOne(lines, id, stock)`: the amount becomes `min(amount + 1, stock)`. A
  stock of 0 changes nothing.
- `setAmount(lines, id, amount)`: 0 takes the line out. Any other amount is
  kept as asked, up to 9999. A product that is not in the basket changes
  nothing.
- `removeLine(lines, id)`.
- `readBasket(db, lines)`: reads the products of the lines in one query. It
  returns the checked lines (name, price for one, amount, line price), the
  total, the item count, the messages, and a flag that says if the check
  changed the lines.

The check in `readBasket`, for each line in order:

1. The product does not exist: take the line out. Add the message "A product
   in your basket is no longer for sale. We took it out." once.
2. The stock is 0: take the line out, with "<name> is out of stock now. We
   took it out of your basket."
3. The amount is above the stock: set it to the stock, with "We have only
   <stock> of <name>."
4. Use the current price for the line price and the total.

Who uses it:

- `GET /basket` runs the check. If it changed the lines, the response sends
  the fixed cookie. So a message shows once, and the next view is clean
  (spec: Basket follows the current stock).
- `GET /` runs the same check for the amounts on the cards and the header
  count. It sends no cookie and shows no messages. The basket page shows them
  on the next visit.
- `POST /basket/update` keeps an amount above the stock as asked. The
  redirect to `/basket` then runs the check, which lowers it and shows "We
  have only 5 of sencha.". So one code path gives the message for both cases:
  the visitor asked for too many, or the stock dropped.
- 003 calls `readBasket` before it places an order.

The catalog card gets a small summary for each product: the amount in the
basket, and if that amount is all the stock. `src/catalog.ts` still gives the
page no stock count. The card shows "That is all we have." and no number
(spec: Basket amount on the catalog).

Alternative: cap the amount in the POST, and carry the message in the
redirect URL (`/basket?notice=...`). It needs a second message path, and a
link with the query shows the message again.

### D4. Only the store's own pages can change the basket

Before it reads a POST body, the store checks the `Origin` header. The host
part of `Origin` must equal the `Host` header. A missing `Origin`, `Origin:
null`, or another host gets 403 and a short page, and no cookie.

- Every current browser sends `Origin` on a form POST. But under
  `Referrer-Policy: no-referrer`, which 001 sent on every page, the browser
  sends `Origin: null` (Fetch standard). So the pages now send
  `Referrer-Policy: same-origin`. It still sends no referrer to another host.
  (Found in the e2e tests during apply.)
- `SameSite=Lax` already keeps the cookie off a POST from another site. But
  with no cookie, a POST from another site would write a new basket over the
  visitor's basket. The `Origin` check stops that too.
- The page CSP keeps `form-action 'self'`.
- Only the host is compared, not the scheme, so a later HTTPS proxy in front
  of the store still passes.

Alternative: a CSRF token in each form. It needs a secret and a second
cookie, and the `Origin` check covers the same case for this store.

### D5. The POST body

`src/request.ts` reads the form:

- `Content-Type` must be `application/x-www-form-urlencoded` (parameters such
  as `charset` are fine). Anything else gets 400.
- At most 1024 bytes. A bigger body gets 413, and the store stops the read.
- `URLSearchParams` parses it. `product` must be 1 to 15 digits, and the
  product must exist. `amount` must be digits only. Anything else gets 400,
  with the page "The basket did not change." and a link to `/basket` (spec:
  Bad basket request).
- `src/request.ts` also reads one cookie from the `Cookie` header. Node has
  no cookie parser built in, and the store needs only this one cookie.

### D6. The handler becomes async

A POST body comes in as a stream, so `route` becomes `async`. `createHandler`
wraps it: it awaits the route, and on any error it sends the short 500 page
and writes the error to the console, as now. A rejected promise never goes
unhandled. The stop on Ctrl+C already waits for open requests, so a POST in
progress finishes.

### D7. Pages

- The header of the catalog and of the basket page gets the link
  `Basket (N)` to `/basket`. The catalog keeps its `<h1>Kettlebird</h1>` and
  tagline. The basket page uses the brand link of the error pages and an
  `<h1>Your basket</h1>`.
- Catalog card: a form with a hidden `product` field and the button "Add to
  basket", only when the product is in stock and the basket does not hold all
  of it. The text "In your basket: N" shows when N is 1 or more. "That is all
  we have." replaces the button when the basket holds all the stock.
- Basket page: a list with one `<article>` for each line, labelled by the
  product name in an `<h2>`. Each line has the price for one (for example
  "189 Kč each"), an "Update" form with the amount field and its label
  "Amount", a "Remove" form, and the line price. Under the list: "Total" and
  the total, then "Shipping is not included." and a link "Back to the tea".
- Messages show at the top of the basket page in a box with `role="status"`.
- The 400 page links to `/basket`. The 403 page says that the basket can only
  change from the store's own pages, and links to `/`.
- The catalog and the basket page send `Cache-Control: no-store`, because
  they show the basket. So the Back button does not show an old amount. The
  error pages keep `no-cache`.
- The basket page has no order button. 003 adds it.
- Styles: a flex header row, buttons with visible focus styles, and basket
  lines that wrap at 360 px. All in `public/styles.css`.

### D8. Folder layout

```text
src/basket.ts          lines, cookie format, addOne, setAmount, removeLine,
                       readBasket
src/request.ts         readCookie, readForm (limit, content type),
                       isSameOrigin
src/pages/basket.ts    the basket page
src/pages/layout.ts    + the header basket link
src/pages/catalog.ts   + the add form, "In your basket", "That is all we have."
src/pages/errors.ts    + the 400, 403 and 413 pages
src/routes.ts          async route table with the 4 basket routes
public/styles.css      + header row, buttons, basket page
tests/unit/            basket.test.ts, request.test.ts, basket-page.test.ts
tests/integration/     basket-http.test.ts
tests/e2e/             basket.spec.ts
README.md              + a short "The basket" section for the owners
```

### D9. Tests

- Unit: the cookie parse and format, `addOne`, `setAmount`, `removeLine`,
  the check in `readBasket`, the request helpers, and the page HTML.
- Integration: the routes with a real server and fetch. Fetch sends no
  `Origin` header by itself, so the tests set it. Tests that change the stock,
  the price or a product run here, because the e2e tests share one data file.
- E2E: the visitor flows in Chromium. Each test has its own browser context,
  so its own cookies. These tests only read the data file. They never change
  stock or prices.

## Risks / Trade-offs

- [A visitor loses the basket after 2 hours with no change] → It is the price
  of no consent step. The owner guide says so. If the owners want longer, the
  store needs a consent step first.
- [No `Secure` flag on the cookie] → The store runs on plain HTTP on the
  owner's computer today. The go-live change that adds HTTPS must add
  `Secure`.
- [Two tabs change the basket at the same moment, and one change is lost] →
  The last cookie wins. This is rare, and the visitor sees the result on the
  next page.
- [A shared computer keeps the basket for the next person] → It lasts at
  most 2 hours. It holds products only, no name and no address.
- [A product id points to another product after `npm run reset`] → Reset is
  for sample data, not for a live store. The basket shows the product by its
  current name and price, so nothing is charged by mistake. 003 shows the
  lines again before the order.
- [The catalog card shows "That is all we have." and so tells the stock] →
  Only after the visitor put all of it in the basket. The owners approved
  that the basket shows the real stock (2026-12-01).
- [A browser that sends no `Origin` on POST cannot change the basket] → All
  current browsers send it. The 403 page says what happened.
- [The amount field has no `max`, so the browser lets a visitor type 9 when
  the stock is 5] → On purpose: the store answers with its own message and
  the real stock.

## Migration Plan

None for the data: the layout stays at version 1. Deploy is a restart of the
store. To undo, go back to the 001 code and restart. Old code ignores the
`basket` cookie, and the browsers drop it within 2 hours.

## Open Questions

- 006 (back office): when the owners hide a product, should a basket line of
  it go like "no longer for sale"? The check in D3 is the one place to add it.
- 003 (checkout): it must check the stock again in the same transaction that
  lowers the stock, because a basket holds no stock.
