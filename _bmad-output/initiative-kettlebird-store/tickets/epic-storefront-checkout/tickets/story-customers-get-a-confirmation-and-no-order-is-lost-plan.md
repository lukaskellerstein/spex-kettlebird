---
title: "Customers get a confirmation and no order is lost"
type: feature
ticket: 3
created: '2026-12-02'
status: done
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
---

## Intent

**Problem:** A paid customer gets no email, and a missed webhook would lose an order.

**Approach:** Send the confirmation after the order commit, track failures, and run a daily job that reconciles with the provider, sweeps holds and retries mail.

## Tasks & Acceptance

**Execution:**
- [x] `modules/orders/confirmation.ts`, migration 004 -- send once, record failures, retry
- [x] `jobs/daily.ts`, `app/api/cron/daily` -- reconcile, expire, retry; bearer-protected
- [x] `README.md`, `.env.example` -- owner steps (criterion 6)
- [x] `tests/confirmation-daily.test.ts` -- criteria 1-5

## Implementation Notes

- OKR events were added with the checkout story (checkout_started/paid/expired); here tests prove them and that logs hold ids only.
- Not verified here: a real mail vendor (Resend adapter written to its documented HTTP API; failure path tested with a stubbed fetch).
- Verified: 51 tests pass, typecheck clean, build ok.
