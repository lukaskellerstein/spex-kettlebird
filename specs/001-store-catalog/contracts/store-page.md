# Contract: the store page (UI)

This contract fixes what a visitor sees, and the HTML landmarks that the tests
use. The visual design (colors, fonts, spacing) is free, inside the rules
below. The server builds the HTML (research R4). The page has no JavaScript.

---

## Page frame (all pages)

- `<!doctype html>`, `<html lang="en">`, `<meta charset="utf-8">`.
- `<meta name="viewport" content="width=device-width, initial-scale=1">`.
- One stylesheet: `<link rel="stylesheet" href="/static/styles.css">`. No
  inline `style` and no `<script>` (CSP in `http-routes.md`).
- `<header>` with `<h1>Kettlebird</h1>` and one line of text:
  `Loose-leaf tea, teapots and cups.`
- `<main>` holds the page content.
- No `<form>`, no `<button>`, no basket, no buy link, no login (FR-017).
- System fonts only. No files from other sites.

## Store page: `GET /` with products

- `<title>Kettlebird — tea, teapots and cups</title>`

For each group that has products, in this order (FR-002, FR-015):

| Group code | `<h2>` text |
|:--|:--|
| `green` | `Green tea` |
| `black` | `Black tea` |
| `oolong` | `Oolong tea` |
| `herbal` | `Herbal tea` |
| `teaware` | `Teapots and cups` |

A group with no products has no `<section>` and no heading.

### Structure

```html
<section class="group" aria-labelledby="group-green">
  <h2 id="group-green">Green tea</h2>
  <ul class="products">
    <li class="product">
      <img src="/photos/12" alt="Sencha" width="800" height="600">
      <h3>Sencha</h3>
      <p class="text">A fresh, grassy green tea from Japan.</p>
      <p class="price">189&nbsp;Kč <span class="unit">for 100 g</span></p>
      <p class="stock stock-in">In stock</p>
    </li>
  </ul>
</section>
```

The class names and the `aria-labelledby` link are part of the contract. The
tests find products with them.

### One product

| Part | Rule | Requirement |
|:--|:--|:--|
| Photo | `img` with `src="/photos/{id}"`, or `src="/static/placeholder.svg"` when the product has no photo. | FR-005, FR-013 |
| Photo text | `alt` is the product name, also on the placeholder. | FR-012 |
| Photo size | `width="800" height="600"` and CSS `aspect-ratio: 4 / 3`, `object-fit: cover`. The space stays the same if the photo fails. | FR-013 |
| Name | `<h3>`, exactly as stored. | FR-005 |
| Text | `<p class="text">`, the whole text. Never cut. | FR-005, edge case |
| Price | `<p class="price">`, see "Price text" below. | FR-006, FR-007 |
| Stock | `<p class="stock stock-in">In stock</p>` when stock is 1 or more. `<p class="stock stock-out">Out of stock</p>` when stock is 0. | FR-008, FR-010 |
| Stock count | Never in the HTML, not even in an attribute. | FR-011 |
| Order | Inside a group: by name, research R9. | FR-004 |

An out-of-stock product stays in its group, in the same place in the order
(FR-009). It can look different (for example a muted color on the mark), but
the words `Out of stock` are always there (FR-010).

### Price text

| Product | Example price | Text in `<p class="price">` |
|:--|:--|:--|
| Tea | 189 | `189 Kč for 100 g` |
| Tea | 1290 | `1 290 Kč for 100 g` |
| Teapot or cup | 1290 | `1 290 Kč each` |
| Teapot or cup | 12490 | `12 490 Kč each` |

- The space between groups of 3 digits and the space before `Kč` are no-break
  spaces (U+00A0). The space before the unit text is a normal space.
- Whole korunas only. No `,00`, no `CZK`.

### Text and special characters

- Every product value is HTML-escaped. `Pu'er`, `Lapsang Souchong — smoky`,
  `Matcha 抹茶`, and `<b>` show exactly as written, as text (edge case).
- Long words wrap (`overflow-wrap: anywhere`), so they never push the page
  wider than the screen.

## Store page: `GET /` with no products

- Same frame and title.
- `<main>` holds only `<p class="empty">No products yet</p>` (FR-015).
- No group headings.

## Closed page: `GET /` when the data cannot be read

- Status `503`.
- `<title>Kettlebird — closed for a moment</title>`
- `<main>` holds only
  `<p class="closed">The store is closed for a moment. Please try again later.</p>`
  (FR-016).
- No error text, no stack trace, no file path, no SQL.

## Not-found page: unknown path

- Status `404`.
- `<title>Kettlebird — page not found</title>`
- `<main>` holds `<p>This page does not exist.</p>` and
  `<p><a href="/">Go to the store</a></p>`.

## Layout rules

| Screen | Rule | Requirement |
|:--|:--|:--|
| 360 px wide (phone) | One product for each row. No sideways scroll: `document.documentElement.scrollWidth <= 360`. | FR-014, SC-006 |
| 1280 px wide (desktop) | Several products for each row. No sideways scroll. | FR-014 |
| Any width | Grid: `repeat(auto-fill, minmax(min(100%, 16rem), 1fr))`, or an equal rule. | FR-014 |

## Accessibility rules

- One `<h1>`, one `<h2>` for each shown group, one `<h3>` for each product.
- The stock mark is text. Color is extra, never the only signal (FR-010,
  SC-007).
- Text color on its background has a contrast of at least 4.5 : 1.
