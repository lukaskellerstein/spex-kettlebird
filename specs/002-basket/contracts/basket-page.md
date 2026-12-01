# Contract: the basket

The basket page, its forms, the basket cookie, and what 002 adds to the store page.
Interfaces `basket-page` and `store-page` (ui) of `requirements.yaml`. The base
address is `http://localhost:3000`, or the port of the `PORT` setting
(specs/001-store-catalog/contracts/start.md). Every page comes whole from the server,
with no script (001 D8).

## The basket cookie

- Name `basket`. The only cookie the store sets (D7).
- Value: one `<id>:<amount>` pair for each line, joined by `.`, as `1:2.9:1`. `id` is
  the id of a product, `amount` a whole number of 1 or more; each id once. No price, no
  name, no stock (D2).
- Attributes when a line is left: `Max-Age=7200; Path=/; HttpOnly; SameSite=Lax`
  (D7, D11). When no line is left: `Max-Age=0` with the same `Path`.
- The whole `Set-Cookie` line stays under 4096 bytes for a basket of every product of
  the seed, each at its stock (research.md#u2).
- A value that does not have this form counts as an empty basket. A pair whose id is
  not in the data file is left out (D2).

## What the store reads at each request

- The name, price and stock of each line come from the data file of now (D2).
- A line shows the smaller of its amount in the cookie and its stock (D4).

## GET /basket (also HEAD)

- Status `200`, `Content-Type: text/html; charset=utf-8`. No cookie needed.

```html
<h1>Basket</h1>

<article data-line="Sencha">
  <h3>Sencha</h3>
  <p data-price>189 CZK</p>
  <form method="post" action="/basket/set">
    <input type="hidden" name="id" value="1">
    <input type="number" name="amount" value="2" min="0" max="10">
    <button>Change</button>
  </form>
  <p data-sum>378 CZK</p>
  <p data-stock-note>…</p>
  <form method="post" action="/basket/remove">
    <input type="hidden" name="id" value="1">
    <button>Remove</button>
  </form>
</article>

<p data-total>1668 CZK</p>
<a href="/">Back to the store</a>
```

- One `<article data-line="…">` for each line, `data-line` the product name exactly as
  the data file gives it, in the order the lines were first added.
- In it, each once: `<h3>` the name; `<p data-price>` the price; the amount form (field
  `amount`, its value the amount, `max` the stock); `<p data-sum>` price × amount; the
  Remove form. Each price as formatPrice writes it: `378 CZK` (D6).
- `<p data-stock-note>`, only when it applies:
  - `Only 10 in stock`, with the real stock, when the amount equals a stock of 1 or more
    (D10).
  - `Out of stock` when the stock is 0; then the amount shows 0 and the sum `0 CZK` (D4).
- `<p data-total>`: the sum of the line sums, no shipping charge (D6).
- With no line: `<p data-empty>Your basket is empty</p>` and a link to `/`, and no
  `data-total`.
- No button that places an order (003 adds it).

## The forms: POST, body `application/x-www-form-urlencoded`

| Address | Fields | What it does |
| --- | --- | --- |
| `/basket/add` | `id` | adds 1 piece, up to the stock (D4); stock 0: the basket stays as it was (D3) |
| `/basket/set` | `id`, `amount` | sets the amount; above the stock it becomes the stock; `0` takes the line out (D5) |
| `/basket/remove` | `id` | takes the line out; a product not in the basket: nothing changes (D5) |

- Answer: `303`, `Location: /basket`, with the `Set-Cookie` of the new basket (D1, D8).
- An `id` that is not a product of the data file, or an `amount` that is not a whole
  number of 0 or more (digits only): `400`, a short HTML page with a link to `/`, no
  `Set-Cookie` (D9).
- A body over 1024 bytes: `413`, no `Set-Cookie` (D9).

## On the store page (GET /, specs/001-store-catalog/contracts/store-page.md)

- At the top: `<a href="/basket" data-basket-link>Basket (3)</a>`, the number the sum
  of the amounts the basket page shows; `Basket (0)` with no cookie (D8).
- In each `<article data-product="…">` with a stock of 1 or more, one form:

```html
<form method="post" action="/basket/add">
  <input type="hidden" name="id" value="1">
  <button>Add to basket</button>
</form>
```

- An article with a stock of 0 has no such form (D3). Every part of 001's contract
  holds.

## Any other address or method

- Status `404`, as in 001 (D19): a POST to `/`, a GET of `/basket/add`, any request to
  `/basket/clear`.
