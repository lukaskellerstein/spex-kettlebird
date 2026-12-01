# Contract: basket UI

This contract fixes what a visitor sees, and the HTML landmarks that the tests
use. It changes `specs/001-store-catalog/contracts/store-page.md` where it
says so. The visual design is free, inside the rules below.

---

## Changes to the 001 page frame (all pages)

001 said: no `<button>`, no `<script>`, no basket. That part of 001 FR-017 is
replaced (spec, "Changes to 001"). Now:

- The `<head>` loads `<script type="module" src="/static/basket.js"></script>`.
  No inline script.
- The `<header>` gets a basket link after the line of text:

```html
<nav aria-label="Basket">
  <a class="basket-link" href="/basket">Basket <span class="basket-count">0 items</span></a>
</nav>
```

- The server writes `0 items`. The script puts in the count from the stored
  basket when it starts (FR-007).
- Count text: `0 items`, `1 item`, `2 items`, and so on.
- The link is on every page: store, basket, closed, not found (FR-007).
- Still no `<form>`, no checkout, no payment, no login (FR-016).

## Store page: each product (changed)

An in-stock product gets a button and a note area after the stock mark:

```html
<li class="product" id="product-12">
  …the 001 parts…
  <p class="stock stock-in">In stock</p>
  <button type="button" class="add-to-basket" data-product-id="12" hidden>Add to basket</button>
  <p class="basket-note" role="status"></p>
</li>
```

| Part | Rule | Requirement |
|:--|:--|:--|
| Button | Only when stock ≥ 1. Teas and teaware the same. | FR-001, FR-002 |
| No button | When stock is 0. The `Out of stock` mark of 001 stays. | FR-003 |
| `hidden` | The server writes it. The script removes it when it starts (research B10). | — |
| `data-product-id` | The product id. No other data attribute, never the stock. | 001 FR-011 |
| Note | `role="status"`, so a screen reader reads it. The script writes the `note` from the server answer. | FR-005, FR-020 |
| Place | The page does not move or reload after a press. | FR-005 |
| Busy | The button is `disabled` while the request runs, so a double tap adds 1 at a time. | FR-004 |

If the `/basket/add` answer is `out-of-stock` or `unknown`, the script hides
the button and writes the note.

If the request fails (network or `503`), the note is `The store is closed for
a moment. Please try again later.` The basket does not change.

## Basket page: `GET /basket`

- `<title>Kettlebird — your basket</title>`
- `<main>`:

```html
<h2>Your basket</h2>
<noscript><p>Turn on JavaScript in your browser to use the basket.</p></noscript>
<div id="basket-area" aria-live="polite"></div>
<p><a class="back-to-store" href="/">Back to the store</a></p>
```

The script calls `POST /basket/view` and puts the `html` from the answer into
`#basket-area`.

| Case | `#basket-area` holds |
|:--|:--|
| Request fails, or `503` | `<p class="closed">The store is closed for a moment. Please try again later.</p>` The stored basket does not change. |
| Basket has lines | See "Basket area" below. |
| Basket empty | `<p class="empty">Your basket is empty</p>` (FR-013) |

The "Back to the store" link is there in every case (FR-013, FR-014).

## Basket area (the `html` of `/basket/view`)

```html
<div class="basket">
  <p class="dropped">Pu'er is no longer in the store, so we took it out of your basket.</p>
  <ul class="basket-lines">
    <li class="basket-line" data-product-id="12">
      <img src="/photos/12" alt="Sencha" width="800" height="600">
      <h3>Sencha</h3>
      <p class="price">189 Kč <span class="unit">for 100 g</span></p>
      <div class="amount">
        <button type="button" class="amount-down" aria-label="One less Sencha">−</button>
        <input type="number" class="amount-input" inputmode="numeric" min="1" step="1" value="2" aria-label="Amount of Sencha">
        <button type="button" class="amount-up" aria-label="One more Sencha">+</button>
      </div>
      <p class="line-price">378 Kč</p>
      <p class="line-note" role="status"></p>
      <button type="button" class="remove" aria-label="Remove Sencha">Remove</button>
    </li>
    <li class="basket-line out-of-stock" data-product-id="3">
      <img src="/photos/3" alt="Gyokuro" width="800" height="600">
      <h3>Gyokuro</h3>
      <p class="price">1 290 Kč <span class="unit">for 100 g</span></p>
      <p class="stock stock-out">Out of stock</p>
      <button type="button" class="remove" aria-label="Remove Gyokuro">Remove</button>
    </li>
  </ul>
  <p class="total">Total <span class="total-price">378 Kč</span></p>
  <p class="shipping-note">Shipping is not in the total. It comes at the checkout.</p>
</div>
```

| Part | Rule | Requirement |
|:--|:--|:--|
| One `li.basket-line` for each line | In stored order. | FR-004, FR-008 |
| Photo | As on the store page: `/photos/{id}` or the placeholder, `alt` is the name. | FR-008 |
| Name | `<h3>`, the name of now. | FR-008 |
| `.price` | Price of now for one, with the unit, as on the store page. | FR-006, FR-011, FR-012 |
| Amount field | No `max` attribute (it shows the stock). | FR-017, 001 FR-011 |
| `.amount-down` | `disabled` at amount 1. | Story 3, scenario 4 |
| `.line-price` | Price × amount, `formatPrice`. | FR-008, FR-011 |
| `.line-note` | `We do not have more of this in stock` when the server lowered the amount. Else empty. | FR-020, FR-027 |
| `.remove` | One press takes the line out. On every line. | FR-018, FR-026 |
| Out-of-stock line | Class `out-of-stock`. No amount controls, no line price. `Out of stock` as text. | FR-026 |
| `.dropped` | One `<p>` for each gone product, before the list. Only when there is one. | FR-028 |
| `.dropped` in memory mode | `A product is no longer in the store, so we took it out of your basket.` (no name stored, research B9). | FR-029 |
| `.total` | Sum of in-stock line prices. `0 Kč` when every line is out of stock. | FR-009 |
| `.shipping-note` | Always there when the basket has lines. | FR-010 |
| No checkout button | — | FR-016 |

If every line is gone (all dropped), the area shows the `.dropped` notes and
then `Your basket is empty`.

## Script behavior on the basket page

| Visitor action | Script does | Requirement |
|:--|:--|:--|
| `+` | amount + 1, store, call `/basket/view`, show the answer. | FR-017, FR-019 |
| `−` | amount − 1 when amount ≥ 2, same as above. | Story 3, scenario 4 |
| Type in the field, then Enter or leave it | If the text is a whole number 1 to 999: as above. Else put the old value back, no call. | FR-017, FR-021 |
| `Remove` | Take the line out, store, call `/basket/view`. | FR-018 |
| After the answer | Put the focus back on the same control of the same line, if the line is still there. Else on the `<h2>`. | SC-002 |

The basket link count changes after every answer (FR-019).

## Layout rules

| Screen | Rule | Requirement |
|:--|:--|:--|
| 360 px | One basket line for each row. Photo small (for example 72 px wide) on the left, text on the right. `document.documentElement.scrollWidth <= 360`. | FR-015, SC-007 |
| 1280 px | The same list, wider. No sideways scroll. | FR-015 |
| Any | Buttons at least 44 × 44 px, so a finger hits them. | SC-002 |

## Accessibility rules

- The rules of 001 stay: one `<h1>`, text marks, contrast 4.5 : 1.
- Every button has a name a screen reader can read (`aria-label` with the
  product name where the visible text is a symbol).
- Notes use `role="status"`, so a change is read out without a focus move.

## Texts

Every text that a visitor reads in this feature:

| Text | Where |
|:--|:--|
| `Add to basket` | Store page button |
| `{name} is in your basket` | Note after add |
| `We do not have more of this in stock` | Note after add, line note |
| `Out of stock` | Note after add, basket line |
| `This product is no longer in the store` | Note after add |
| `Basket` / `0 items` / `1 item` / `{n} items` | Basket link |
| `Your basket` | Basket page heading |
| `Your basket is empty` | Empty basket |
| `Back to the store` | Basket page link |
| `Total` | Basket total |
| `Shipping is not in the total. It comes at the checkout.` | Under the total |
| `{name} is no longer in the store, so we took it out of your basket.` | Dropped product |
| `A product is no longer in the store, so we took it out of your basket.` | Dropped product, memory mode |
| `Remove` | Basket line |
| `Turn on JavaScript in your browser to use the basket.` | `<noscript>` |
| `The store is closed for a moment. Please try again later.` | Request failed (same as 001 FR-016) |

The server texts live in `src/messages.ts` and the page files. The script holds
only the count text and the closed text. A unit test checks that the closed
text in the script equals the one in `src/messages.ts`.
