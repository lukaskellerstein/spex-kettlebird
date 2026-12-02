# Implementation Plan: Kettlebird Online Store

**Branch**: `001-kettlebird-store` | **Date**: 2026-12-02 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `/specs/001-kettlebird-store/spec.md`

## Summary

A server-rendered Django web app: public storefront (browse, basket, checkout) and a
private back office (products, orders, shipping charge, owner accounts). Payment goes
through Stripe Checkout (hosted page); an order becomes paid only on Stripe's signed
webhook. Stock is protected by a 15-minute hold taken when payment starts, with automatic
refund if a payment lands on stock that is gone. One container, one SQLite file and one
photo folder on a single persistent volume, with a nightly backup. See [research.md](research.md)
for the decisions and rejected alternatives.

## Technical Context

**Language/Version**: Python 3.12

**Primary Dependencies**: Django 5.x (ORM, auth, password reset, forms), gunicorn, WhiteNoise, Pillow (photo validation/resizing), `stripe` SDK, SMTP email via a transactional provider

**Storage**: SQLite (WAL mode) on a persistent volume; product photos as files on the same volume; money as integer minor units

**Testing**: pytest + pytest-django; Stripe faked at the SDK boundary; Playwright for the one critical-path end-to-end check

**Target Platform**: Linux container on one small managed host with a persistent volume (e.g. Fly.io or a single VPS); HTTPS terminated by the host

**Project Type**: web application (single Django project, server-rendered, no separate frontend)

**Performance Goals**: small shop; tens of orders per day; pages under 1 s on a phone connection

**Constraints**: two non-developer operators; no card data on our servers; no personal data in logs; mobile-first pages; exact money arithmetic

**Scale/Scope**: ~100 products, <1,000 orders/year, 2 owners; ~12 screens

## Constitution Check

*GATE: passed before Phase 0; re-checked after Phase 1 — still passed.*

| Principle | Check | Result |
|---|---|---|
| I. Two people can run it | One container + one volume; back office for all routine work; runbooks (start, deploy, backup, restore, recover access) are a deliverable ([quickstart.md](quickstart.md)); managed email and Stripe | Pass |
| II. Simplicity first | No customer accounts; no sizes (stock/price access goes through one seam so variants can be added later, see research §14); no SPA, queue or cache | Pass |
| III. Money and data safe | Stripe-hosted payment; paid only on verified webhook, idempotent on Stripe session id; HTTPS only; logging scrubs PII; secrets via environment | Pass |
| IV. Back office private | Every `/office/` route behind owner login (deny-by-default middleware); hidden products 404 publicly and are rejected at basket and checkout | Pass |
| V. Testable delivery | Each acceptance scenario mapped to tests; Playwright critical-path check; open decisions settled in research.md | Pass |

No violations; Complexity Tracking is empty.

## Project Structure

### Documentation (this feature)

```text
specs/001-kettlebird-store/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── http-routes.md
│   └── stripe-webhook.md
└── tasks.md             # created later by /speckit-tasks
```

### Source Code (repository root)

```text
manage.py
kettlebird/              # project settings, urls, wsgi, logging filter
shop/                    # storefront: catalogue, basket, checkout, holds
│   ├── models.py        # Product, Order, OrderLine, StockHold, ShopSettings
│   ├── services/        # basket, holds, checkout, payments, orders, email, money
│   ├── views.py  urls.py  forms.py
│   └── templates/shop/
office/                  # back office: products, orders, settings (login required)
│   ├── views.py  urls.py  forms.py  middleware.py
│   └── templates/office/
accounts/                # Owner (custom user), password reset wiring, create_owner command
tests/
├── unit/                # money, holds, stock rules
├── integration/         # checkout + webhook flows, access tests
└── e2e/                 # Playwright critical path
deploy/                  # Dockerfile, host config, backup script
docs/runbooks/           # start, deploy, backup, restore, recover access
```

**Structure Decision**: one Django project with three small apps; a single deployable.
A separate frontend or API service was rejected under Principles I and II.

## Complexity Tracking

No violations to justify.
