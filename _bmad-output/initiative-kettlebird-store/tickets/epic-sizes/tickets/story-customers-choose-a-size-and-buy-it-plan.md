---
title: "Customers choose a size and buy it"
type: feature
ticket: 2
created: '2026-12-02'
status: done
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
---

## Intent

**Problem:** Customers cannot pick a size, and the shop reads one variant per product.

**Approach:** Shop reads list a tea once (from the lowest price) and its sizes separately; the product page offers a size picker; basket, hold, checkout line, order line and email all carry the size label.

## Tasks & Acceptance

**Execution:**
- [x] `modules/catalog/storefront.ts` -- aggregated product list, per-size variant reads
- [x] `app/(shop)/product/[id]`, `basket`, `checkout`, `ProductCard` -- size picker, labelled lines, "from" price
- [x] `modules/checkout/checkout.ts` -- variant label stored on checkout lines and sent to the provider
- [x] `tests/sizes.test.ts` -- criteria 1-5

## Implementation Notes

- Per-size holds reuse the variant row lock, so "last unit" is per size.
- Verified: 63 tests pass, typecheck clean, build ok. Pages not exercised in a browser (sandbox blocks the dev server); logic is covered through the module tests.
