---
title: "Owners sell each tea in three sizes"
type: feature
ticket: 1
created: '2026-12-02'
status: done
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
---

## Intent

**Problem:** Each tea has one price and one stock.

**Approach:** Add variant rows (AD-2): migration turns each existing tea variant into its 100 g size; owners add 50 g and 250 g with their own price and stock; teapots and cups keep one unlabelled variant.

## Tasks & Acceptance

**Execution:**
- [x] `db/migrations.ts` -- 005_sizes (label 100 g for existing teas, unique product+label)
- [x] `modules/catalog/sizes.ts`, `catalog.ts` -- addSize, setVariantPrice, setVariantHidden, per-size stock rule, no tea/teaware kind switch
- [x] `app/admin/products/[id]`, `actions.ts` -- Sizes table and add-size form
- [x] `tests/sizes.test.ts` -- criteria 1-5 (migration tested on pre-sizes data)

## Implementation Notes

- No schema column was added: sizes are rows, as the arch spine promised.
- Editing a tea's price now happens per size; the product form's price field shows only for teapots and cups.
- Verified: 63 tests pass (whole suite), typecheck clean, build ok.
