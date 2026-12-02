# Quickstart: validating Kettlebird

A validation guide, not implementation. Routes: [contracts/http-routes.md](contracts/http-routes.md). Entities: [data-model.md](data-model.md).

## Prerequisites
- Python 3.12, `pip install -r requirements.txt`
- Environment variables (never committed): `SECRET_KEY`, `STRIPE_SECRET_KEY` (test mode), `STRIPE_WEBHOOK_SECRET`, `EMAIL_*` (or console backend locally), `SHIP_TO_COUNTRY`, `CURRENCY`, `SITE_URL`
- Stripe CLI for local webhooks: `stripe listen --forward-to localhost:8000/webhooks/stripe/`

## Setup
1. `python manage.py migrate`
2. `python manage.py create_owner you@example.com` (twice, one per owner)
3. `python manage.py runserver`

## Automated checks
- `pytest tests/unit tests/integration` — money, holds, last-unit race (exactly one succeeds), webhook idempotency, late-payment refund, access test over every `/office/` URL.
- `pytest tests/e2e` — critical path on desktop and phone viewport.

## Manual scenarios (map to spec)
1. **Browse (US1)**: sign in, add a product per kind plus one hidden; open `/` and check grouping, photo, text, price, stock status; hidden product's URL returns 404.
2. **Buy (US2)**: add two products, check out with test card `4242 4242 4242 4242`; expect confirmation page, customer email, owner notice email, stock reduced, one order. Refresh/replay webhook: still one order.
3. **Failures**: invalid email → inline error; other country → refused before payment; cancel on Stripe page → basket kept, no paid order.
4. **Last unit**: two browsers, one unit; first to press Pay holds it, second sees out of stock. Let the hold lapse (set hold length to 1 min locally), pay on the first: order is refunded and the customer told.
5. **Back office (US3/US4)**: add/edit/hide/show product and see it on the store; new order in `/office/`, mark shipped, it leaves new orders; logged-out visit to `/office/` redirects to login; password-reset email arrives.
6. **Operations (SC-007)**: follow `docs/runbooks/backup.md` then `restore.md` on a clean machine; store works with the restored data.

## Expected outcome
All scenarios pass; no name, address or email appears in application logs; no secret is in the repository.
