---
title: "Customers pay as guests and the order appears"
type: feature
ticket: 2
created: '2026-12-02'
status: done
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
---

## Intent

**Problem:** Customers cannot pay; no order path exists.

**Approach:** Guest checkout that holds stock under a row lock, a payment adapter (Stripe Checkout hosted page; fake for dev/tests), and orders created only from the verified provider event.

## Tasks & Acceptance

**Execution:**
- [x] `db/migrations.ts` -- 003 checkout, checkout_line
- [x] `modules/platform/payment.ts` -- adapter, Stripe signature verify and event parsing, fake provider
- [x] `modules/checkout/checkout.ts`, `shipping.ts`, `modules/orders/create.ts` -- start, hold, webhook processing, cancel/expire, one-order-per-session
- [x] `app/(shop)/checkout/*`, `app/api/webhook`, `app/pay/fake` -- form, done/cancel/success, webhook route
- [x] `tests/checkout.test.ts` -- criteria 1-8 and Stripe signature cases

## Implementation Notes

- High-risk check beyond criteria: ran the full flow in tests against the fake provider (start, confirm, replay, forge, expire, cancel, foreign address, amount mismatch). Production-mode server returns 500 on the webhook without STRIPE keys by design. `next dev` cannot run in the sandbox (FSEvents blocked), so pages were smoke-tested on the production build only up to the keyed routes.
- The last-unit test passes under PGlite, which serialises transactions; on managed Postgres the `FOR UPDATE` row lock in startCheckout provides the same guarantee.
- Not verifiable here: real Stripe test keys and the pinned API version `2025-09-30.clover` (env STRIPE_API_VERSION overrides); the owners confirm once at deploy.
- Late payment after a hold expired still creates the order and clamps stock at 0.
- Verified: 45 tests pass, typecheck clean, build ok.
