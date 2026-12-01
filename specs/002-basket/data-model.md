# Data model: Basket

**Feature**: [spec.md](spec.md) | **Research**: [research.md](research.md)

The basket adds **no table** to the data file. The schema stays at
`user_version = 1` (001 data-model.md). So there is no migration, and the
store data backup does not change (spec, assumptions; FR-025).

The basket exists in two places only:

1. In the visitor's browser, as stored lines (below, "Stored basket").
2. For a moment, in the server memory, while it answers one request (below,
   "Basket view"). The server drops it after the answer.

---

## Product (from 001, not changed)

`src/catalog/product.ts`. The basket reads these fields:

| Field | Use in the basket |
|:--|:--|
| `id` | The key of a basket line. |
| `name` | The line name, the "added" note. |
| `groupCode` | Unit text: a tea is `for 100 g`, teaware is `each` (FR-006). |
| `priceCzk` | Price for one, of now (FR-012). |
| `stock` | In stock or not (FR-026). The upper limit of the amount (FR-020). Never sent to the browser (001 FR-011). |
| `hasPhoto` | Photo URL or the placeholder (001 FR-013). |

## Stored basket (browser)

Kept in `localStorage`, key `kettlebird.basket`. Exact format and read rules:
[contracts/browser-storage.md](contracts/browser-storage.md).

| Field | Type | Rule |
|:--|:--|:--|
| `v` | number | Always `1` in this feature. |
| `lines` | array of Basket line | In the order the visitor added them. At most 200. |

### Basket line (stored)

| Field | Type | Rule | Requirement |
|:--|:--|:--|:--|
| `id` | whole number | ≥ 1. Unique in the list. | FR-004 |
| `amount` | whole number | 1 to 999. | FR-017, FR-021 |
| `name` | string | Up to 200 characters. A copy of the product name from the last server answer. Used only to name a product that is gone. | FR-028 |

No price and no stock are stored (FR-012, 001 FR-011).

## Basket view (server, one request)

Made by `checkBasket(lines, products)` in `src/basket/basket.ts`. The page
renders it. It is never stored.

| Field | Type | Meaning | Requirement |
|:--|:--|:--|:--|
| `lines` | array of View line | The lines that still exist, in stored order. | FR-008 |
| `dropped` | array of string | Names of products that are gone. Empty when none. | FR-028 |
| `totalCzk` | whole number | Sum of `linePriceCzk` of lines with status `in-stock`. | FR-009 |
| `count` | whole number | Sum of `amount` of all `lines`. | FR-007 |

### View line

| Field | Type | Meaning | Requirement |
|:--|:--|:--|:--|
| `product` | Product | The product of now. | FR-012 |
| `amount` | whole number | After clamping: never more than `product.stock` while in stock. | FR-020, FR-027 |
| `status` | `in-stock` or `out-of-stock` | `out-of-stock` when `product.stock = 0`. | FR-026 |
| `linePriceCzk` | whole number or none | `product.priceCzk × amount` when in stock. None when out of stock. | FR-008, FR-026 |
| `lowered` | boolean | True when the server lowered the amount in this request. Shows the line note. | FR-020, FR-027 |

## Add result

Made by `addToBasket(lines, productId, products)`.

| Field | Type | Meaning |
|:--|:--|:--|
| `lines` | array of stored Basket line | The basket after the add. The same as the input, except for `added`. |
| `result` | `added`, `at-limit`, `out-of-stock`, or `unknown` | See research B5. |
| `count` | whole number | Sum of all amounts in `lines`. |

## Rules in one place

| Rule | Where | Requirement |
|:--|:--|:--|
| One line for each product. Two stored lines with one `id` join, amounts added. | `parse-basket.ts` | FR-004 |
| Add puts amount 1 on a new line, or +1 on the line that is there. | `basket.ts` `addToBasket` | FR-004 |
| An out-of-stock product cannot be added. | `basket.ts` `addToBasket` | FR-003 |
| An amount never goes above the stock. | `basket.ts` | FR-020, FR-027 |
| An amount is a whole number 1 to 999. | `parse-basket.ts` (server), `basket-core.js` (browser) | FR-021 |
| A gone product is dropped and named. | `basket.ts` `checkBasket` | FR-028 |
| The total counts in-stock lines only. | `basket.ts` `checkBasket` | FR-009, FR-026 |
| The price is always the price of now. | Never stored in the browser | FR-012 |

## State of a line

```text
             add (stock ≥ 1)
 (none) ───────────────────────▶ in-stock
                                  │   ▲
                stock drops to 0  │   │ stock comes back
                                  ▼   │
                              out-of-stock
 in-stock / out-of-stock ── Remove ──▶ (none)
 in-stock / out-of-stock ── product gone from the store ──▶ (none), name in "dropped"
```

A line that comes back in stock keeps its old amount, lowered to the stock if
needed.

## Later features

- 003 (checkout) reads the stored basket, takes only `in-stock` lines, and
  checks the stock again. 003 empties the basket after the order (FR-024).
- 007 (hide a product): a hidden product counts as "gone" for the basket.
  `checkBasket` gets only the products that the store page shows.
- 009 (sizes): a line gets a size. The stored `v` goes to `2`.
