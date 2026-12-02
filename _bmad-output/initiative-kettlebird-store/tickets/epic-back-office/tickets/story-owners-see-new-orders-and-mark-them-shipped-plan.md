---
title: "Owners see new orders and mark them shipped"
type: feature
ticket: 2
created: '2026-12-02'
status: done
route: full
route_source: auto
risk: low
review: quick
review_source: pinned
---

## Intent

**Problem:** Owners cannot see or ship orders.

**Approach:** Add the orders and order_line tables, an orders module (list, detail, idempotent mark shipped) and owner-only pages.

## Tasks & Acceptance

**Execution:**
- [x] `db/migrations.ts` -- 002_orders
- [x] `modules/orders/orders.ts` -- listOrders, getOrder, markShipped
- [x] `app/admin/orders` -- list with new/shipped views, detail, mark shipped action behind requireOwner
- [x] `tests/backoffice-orders.test.ts` -- criteria 1-3

## Implementation Notes

- Criterion 4: every orders page and the ship action call requireOwner; /admin/orders redirects a visitor to /login (smoke-checked in story 1).
- Criterion 5: no logging calls touch order data.
- Verified: 17 tests pass, typecheck clean, build ok.
