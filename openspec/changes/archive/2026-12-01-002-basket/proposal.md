# Proposal

## Why

A customer often wants more than one tea in one order. Today they list the
teas in an email or on the phone (IDEA.md L4, L11). The store needs a basket:
a place where a visitor collects products before an order. The checkout (003)
takes its products from this basket, so the basket must come first.

## What Changes

- New: an "Add to basket" button on each product in the catalog that is in
  stock. Each click adds one. A product that is out of stock has no button.
- New: a basket page at `/basket`. It lists each product in the basket with
  its price, its amount and its line price, and the total of all lines. The
  total does not include shipping.
- New: on the basket page, the visitor changes the amount of a product, or
  takes it out of the basket.
- New: a "Basket" link with the number of items in the page header of the
  catalog and of the basket page.
- New: the basket never holds more of a product than the store has. When a
  visitor asks for more, or when the stock drops, the basket lowers the amount
  and says why, with the real stock number ("We have only 5.").
- New: the basket lives only in the visitor's browser, in one cookie, for 2
  hours after its last change. There is no account and no login. The data file
  holds no baskets.

Not in this change:

- No checkout, no order and no payment (003, 004). The basket page has no
  order button yet. 003 adds it.
- No account: the store has none.
- No sizes (009). A basket line is one product.
- No shipping price. 003 adds it.

Decisions taken from the open questions in the request:

- A product that is out of stock cannot go in the basket, because the store
  cannot ship it.
- A visitor can change the amount of a product and take a product out, because
  without that a wrong click costs a new order.
- Teapots and cups go in the basket too, like the teas, because the store
  sells them (IDEA.md L3-L4).
- The basket shows a total: the sum of the line prices. Shipping comes in 003.
- How long a basket stays: **2 hours after its last change**, not "until the
  order is placed". The owners decided this on 2026-12-01. The store sells in
  Czechia, so EU cookie rules apply. A basket cookie needs no consent only if
  it ends with the browser session or a few hours later. The store has no
  cookie notice and no consent step. When 003 places an order, it also empties
  the basket.

Other decisions:

- The basket page shows the real stock number when a visitor wants more than
  the store has (owners, 2026-12-01). This is the one place that shows a
  stock number. The catalog still shows only "In stock" or "Out of stock".
- After "Add to basket", the visitor stays on the catalog, at the same
  product. The product shows how many of it are in the basket.
- The basket shows the current price of each product, not the price at the
  time it went in.

## Capabilities

### New Capabilities

- `basket`: how a visitor collects products before an order. Add from the
  catalog, the basket page, change the amount, take a product out, the total,
  the stock limits, how long the basket stays, and where it is kept.

### Modified Capabilities

None. The catalog gets the "Add to basket" button and the basket link, but no
`store-catalog` requirement changes. The `basket` spec owns the new parts of
the catalog page.

## Impact

- New code: `src/basket.ts` (the basket and its cookie), `src/pages/basket.ts`
  (the basket page), and a small form and cookie helper for POST requests.
- Changed code: `src/routes.ts` gets 3 POST routes and the basket page, and
  the request handler becomes async to read a form body.
  `src/pages/catalog.ts` and `src/pages/layout.ts` get the button, the amount
  in the basket and the header link. `public/styles.css` gets the basket
  styles.
- The store now accepts POST, but only on the 3 basket routes and only from
  its own pages. All other routes stay GET and HEAD only.
- The store now sets one cookie, `basket`. It sets it only when a visitor
  changes the basket.
- No change to the data file layout. No new dependencies.
- Tests: new unit, integration and e2e tests for the basket. The test seed
  stays as it is.
- `README.md`: a short note for the owners about the basket and its cookie.
- 003 (checkout) reads the basket through the same code, and empties it when
  the order is placed. 006 (back office) must say what happens to a basket
  line when the owners hide a product.
