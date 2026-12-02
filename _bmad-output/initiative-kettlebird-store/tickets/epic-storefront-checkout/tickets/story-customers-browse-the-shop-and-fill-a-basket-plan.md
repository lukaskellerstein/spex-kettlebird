---
title: "Customers browse the shop and fill a basket"
type: feature
ticket: 1
created: '2026-12-02'
status: done
route: full
route_source: auto
risk: low
review: quick
review_source: pinned
---

## Intent

**Problem:** Customers have no shop pages or basket.

**Approach:** Public read functions that exclude hidden products, a cookie basket priced from the database, and shop pages with a draft legal footer.

## Tasks & Acceptance

**Execution:**
- [x] `modules/catalog/storefront.ts` -- visible-only reads with live availability
- [x] `modules/checkout/basket.ts` -- cookie basket, add/change/remove, refusal above available
- [x] `app/(shop)/*` -- home, kind, product, basket, legal draft pages, layout with footer
- [x] `tests/storefront-browse.test.ts` -- criteria 1-4

## Implementation Notes

- Criterion 5 (legal footer): terms, privacy and withdrawal pages exist, each shows a DRAFT banner; the footer links them on every shop page.
- No UX design exists (Sally offer declined headless); layout is plain.
- Verified: 24 tests pass, typecheck clean, build ok.
