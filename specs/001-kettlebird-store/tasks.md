---

description: "Task list for the Kettlebird online store"
---

# Tasks: Kettlebird Online Store

**Input**: Design documents from `/specs/001-kettlebird-store/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/http-routes.md, contracts/stripe-webhook.md, quickstart.md

**Tests**: Included. The constitution (Principle V) requires every acceptance scenario to be covered by an automated test or documented manual check, plus an end-to-end critical-path check, so test tasks are generated for every story.

**Organization**: Tasks are grouped by user story. Paths are relative to the repository root (a single Django project with apps `shop/`, `office/`, `accounts/`, project package `kettlebird/`).

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on an incomplete task)
- **[Story]**: US1 Browse · US2 Basket and pay · US3 Manage products · US4 Orders and shipping
- Money is always integer minor units; never use floats (FR-022).

---

## Phase 1: Setup

**Purpose**: Project skeleton and tooling

- [X] T001 Create the project layout from plan.md: `manage.py`, packages `kettlebird/`, `shop/` (with `services/`, `templates/shop/`), `office/` (with `templates/office/`), `accounts/`, and directories `tests/unit/`, `tests/integration/`, `tests/e2e/`, `deploy/`, `docs/runbooks/` (each Python package with `__init__.py`)
- [X] T002 Create `requirements.txt` (Django 5.x, gunicorn, whitenoise, Pillow, stripe) and `requirements-dev.txt` (pytest, pytest-django, playwright, pytest-playwright), plus `pytest.ini` setting `DJANGO_SETTINGS_MODULE=kettlebird.settings` and test paths
- [X] T003 [P] Create `.gitignore` (venv, `db.sqlite3*`, `media/`, `.env`, `__pycache__`, backups) and `.env.example` listing `SECRET_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `EMAIL_*`, `SHIP_TO_COUNTRY`, `CURRENCY`, `SITE_URL`, `HOLD_MINUTES` (default 15) with placeholder values only (no real secrets)
- [X] T004 [P] Configure linting/formatting (ruff) in `pyproject.toml`

---

## Phase 2: Foundational (blocking prerequisites)

**Purpose**: Settings, shared models, owner authentication, deny-by-default back-office guard, money, logging scrub. No user story can start until this is complete.

**⚠️ CRITICAL**: complete before any user story phase.

- [X] T005 Write `kettlebird/settings.py`: all secrets and config from environment variables (see `.env.example`); SQLite database with WAL mode enabled on connect (per research §2); `AUTH_USER_MODEL = "accounts.Owner"`; WhiteNoise; `MEDIA_ROOT`/`MEDIA_URL` for `media/`; signed-cookie sessions; `SECURE_SSL_REDIRECT`, secure cookies and HSTS when not in DEBUG; email backend from `EMAIL_*` (console backend locally); `SHIP_TO_COUNTRY`, `CURRENCY`, `SITE_URL`, `HOLD_MINUTES`
- [X] T006 [P] Create `kettlebird/wsgi.py` and `kettlebird/urls.py` including `shop.urls`, `office.urls` under `/office/`, and media serving
- [X] T007 [P] Implement `kettlebird/logging_filters.py`: a logging filter that drops request bodies and query strings on `/checkout/` routes and never logs name, address or email; wire it in `LOGGING` in `kettlebird/settings.py` (research §12, FR-020)
- [X] T008 Implement `accounts/models.py` `Owner` custom user: `email` unique and used as login, password hash, `is_active`; no username; no sign-up route. Add `accounts/migrations/0001_initial.py`
- [X] T009 [P] Implement `accounts/management/commands/create_owner.py`: `python manage.py create_owner <email>` prompts for a password and creates an active Owner (used by runbooks)
- [X] T010 Implement `shop/models.py` `Product` per data-model.md: `kind` enum (green, black, oolong, herbal, teapot, cup) required; `name` text ≤ 120 required; `short_text` text ≤ 500 required; `photo` required image (≤ 1200 px after processing); `price` int ≥ 0 required, tax-inclusive; `stock` int ≥ 0 required; `visible` bool default true; `created_at`, `updated_at`. Add model validators/`CheckConstraint`s for price ≥ 0 and stock ≥ 0
- [X] T011 Implement `shop/models.py` `Order` per data-model.md: public reference is a random unguessable `token` (not the id); `customer_name`, `address`, `email` required text; `items_total`, `shipping`, `total` ints with total = items_total + shipping; `stripe_session_id` unique nullable (idempotency key); `payment_status` enum pending/paid/failed/refunded; `status` enum new/shipped (meaningful only when paid); `created_at`, `paid_at`, `shipped_at`; `customer_email_error`, `owner_email_error` nullable text
- [X] T012 Implement `shop/models.py` `OrderLine` (FK Order; FK Product never deleted; `product_name` snapshot; `unit_price` int snapshot; `quantity` int ≥ 1; never modified after creation, FR-016), `StockHold` (FK Order, FK Product, `quantity` int ≥ 1, `expires_at` = created + 15 min, `released` bool), and `ShopSettings` single row (`shipping_charge` int ≥ 0, `terms_text`, `privacy_text`) with a `ShopSettings.load()` helper that creates the row with shipping_charge 500 if missing; then generate `shop/migrations/0001_initial.py`
- [X] T013 [P] Implement `shop/services/money.py`: integer-minor-unit helpers (`format_money(minor, currency)`, `line_total`, `order_total`) with no float arithmetic anywhere (FR-022, research §5)
- [X] T014 Implement `shop/services/availability.py` with the single seam `available_units(product)` = `stock` − units in active holds (not released, not expired, order pending) of other pending orders, plus `in_stock(product)` (research §14, data-model Derived); all stock/availability reads must go through it
- [X] T015 Implement `office/middleware.py` deny-by-default guard: every `/office/` path requires an authenticated active Owner, except the login and the four password-reset routes (`/office/login/`, `/office/password-reset/`, `.../done/`, `.../<uidb64>/<token>/`, `.../complete/`); unauthenticated GET redirects to `/office/login/` revealing nothing; unauthenticated POST is refused; register it in `MIDDLEWARE` in `kettlebird/settings.py`
- [X] T016 Implement owner sign-in in `office/views.py` and `office/urls.py`: `/office/login/` (email + password, throttled — lock out after repeated failures so repeated wrong attempts stay refused), POST `/office/logout/`, and Django's password-reset flow at `/office/password-reset/…` sending an emailed link; templates `office/templates/office/login.html`, `password_reset_*.html`, and base layout `office/templates/office/base.html` (mobile-first)
- [X] T017 [P] Create the public base layout `shop/templates/shop/base.html` (mobile-first, links to kinds, basket, legal pages) and minimal CSS in `shop/static/shop/site.css`
- [X] T018 [P] Test fixtures in `tests/conftest.py`: factories for Product (every kind), Owner, Order/OrderLine, temp `MEDIA_ROOT`, locmem email backend, and a fake Stripe client interface stub (to be used by `shop/services/payments.py`)
- [X] T019 [P] Unit tests in `tests/unit/test_money.py` (exact totals, no rounding differences, formatting) and `tests/unit/test_availability.py` (stock minus active holds; expired and released holds ignored; other-order holds only)
- [X] T020 [P] Integration test `tests/integration/test_office_access.py`: enumerate every `/office/` URL from the URLconf; logged-out GET redirects to login and POST is refused with nothing revealed; only the login and the four reset routes are open; repeated wrong sign-ins stay refused (SC-006)

**Checkpoint**: owners can sign in; guard and models are in place; user stories can begin.

---

## Phase 3: User Story 1 — Browse the teas (Priority: P1) 🎯 MVP

**Goal**: A visitor sees visible products grouped by kind with photo, short text, price and in-stock status, and can open a product.

**Independent Test**: With products in each kind (plus one hidden, one out of stock), `/` shows them grouped; the hidden product's URL is 404; the out-of-stock one shows as out of stock.

### Tests for User Story 1

- [X] T021 [P] [US1] Integration tests in `tests/integration/test_catalogue.py`: grouping by kind with photo, text, price and in/out-of-stock (scenario 1.1); hidden product not listed and `/products/<id>/` returns 404 (1.2); out-of-stock shown as out of stock and public pages never expose stock counts (1.3, Principle IV)

### Implementation for User Story 1

- [X] T022 [US1] Implement `shop/views.py` `catalogue` (GET `/`): visible products grouped in order green, black, oolong, herbal, teapot, cup, using `in_stock()` from `shop/services/availability.py`; and `product_detail` (GET `/products/<id>/`) returning 404 for hidden products
- [X] T023 [US1] Add routes in `shop/urls.py` for `/` and `/products/<id>/`, and templates `shop/templates/shop/catalogue.html` and `shop/templates/shop/product_detail.html` (photo, short text, price via `format_money`, in-stock/out-of-stock label only, no counts; the add-to-basket control is disabled for out-of-stock)
- [X] T024 [P] [US1] Add the legal pages: `shop/views.py` `terms` and `privacy` (GET `/legal/terms/`, `/legal/privacy/`) rendering `ShopSettings.terms_text` / `privacy_text`, template `shop/templates/shop/legal.html`, routes in `shop/urls.py`
- [X] T025 [P] [US1] Add a `seed_demo` management command `shop/management/commands/seed_demo.py` creating a few products per kind with small generated photos, for local checks only

**Checkpoint**: US1 independently demonstrable (MVP catalogue).

---

## Phase 4: User Story 2 — Fill a basket and pay (Priority: P1)

**Goal**: A visitor builds a basket, checks out with name, address, email, pays through Stripe Checkout, and gets a confirmation page and email; the order is paid only on the verified webhook, stock holds and late-payment refunds work, and the owners get a notice.

**Independent Test**: Add two products, check out, pay with the Stripe test card; one paid order, stock reduced, confirmation page, customer email and owner notice sent; replaying the webhook still yields one order.

### Tests for User Story 2

- [X] T026 [P] [US2] Unit tests in `tests/unit/test_basket.py`: add/update/remove, quantity ≥ 1, hidden and out-of-stock refused, basket re-priced from current prices, quantity above available flagged
- [X] T027 [P] [US2] Integration tests in `tests/integration/test_checkout.py`: invalid name/address/email gives inline errors and no payment session (2.2); non-home country refused before payment (2.4, FR-007); empty basket redirects; shown total = items + shipping with no tax line and the Stripe session total equals `Order.total` (FR-008); stock below basket quantity at pay time gives the conflict page (2.5); a product price change is shown before paying and charged as shown
- [X] T028 [P] [US2] Integration tests in `tests/integration/test_webhook.py`: bad signature returns 400 and processes nothing; `checkout.session.completed` marks paid, decrements stock, releases holds, sends customer and owner emails; duplicate/replayed delivery yields exactly one paid order (2.6, FR-010); late payment on gone stock creates a full refund, marks `refunded`, records no paid order and sends the refund email; `checkout.session.expired` marks failed and releases holds; unknown events return 200; email failure keeps the order paid and stores the error on the order
- [X] T029 [P] [US2] Integration test `tests/integration/test_last_unit_race.py`: concurrent attempts (threads) to pay for the last unit — exactly one gets the hold, the other is told it is out of stock (SC-003); an expired hold lets another buyer succeed, and the late first payment is refunded
- [X] T030 [P] [US2] Integration tests in `tests/integration/test_return_pages.py`: `/checkout/return/` shows paid, refunded-out-of-stock, or still-processing from the DB and ignores the query string for state; `/checkout/cancelled/` releases holds, keeps the basket and creates no paid order (2.3, FR-013)

### Implementation for User Story 2

- [X] T031 [US2] Implement `shop/services/basket.py`: basket stored in the signed session as `{product_id: quantity}`; add/update/remove; every read re-validates visibility, `available_units` and current price (quantity ≥ 1); returns lines with flags for unavailable items
- [X] T032 [US2] Implement basket views and routes in `shop/views.py`/`shop/urls.py`: POST `/basket/add/` (refuses hidden and out-of-stock), GET `/basket/`, POST `/basket/update/`, POST `/basket/remove/`; template `shop/templates/shop/basket.html` showing current prices and flagging unavailable items; add the basket count to `shop/templates/shop/base.html`
- [X] T033 [P] [US2] Implement `shop/forms.py` `CheckoutForm`: name, address, email, country (pre-filled from `SHIP_TO_COUNTRY`), all required and validated; any other country refused with a clear "we ship only inside <country>" message (FR-006, FR-007)
- [X] T034 [US2] Implement `shop/services/payments.py`, the only module importing `stripe`: `create_checkout_session(order)` (mode `payment`, shop currency, one line item per order line with snapshot name and unit price plus one "Shipping" line, `client_reference_id` and `metadata.order` = order token, `customer_email`, `success_url` `/checkout/return/?o=<token>`, `cancel_url` `/checkout/cancelled/?o=<token>`, asserting the Stripe total equals `Order.total`), `refund_session(session_id)` (full refund), and `verify_webhook(payload, signature)` using `STRIPE_WEBHOOK_SECRET`; no card data is ever handled
- [X] T035 [US2] Implement `shop/services/holds.py` and `shop/services/checkout.py`: `start_payment(basket, customer)` runs in a `BEGIN IMMEDIATE` transaction that re-checks `available_units` for every line, creates a `pending` Order (items_total, shipping from `ShopSettings`, total computed once with `money.py`), OrderLines with name/price snapshots, StockHolds expiring `HOLD_MINUTES` (15) from now, then creates the Stripe session and stores `stripe_session_id`; raises a stock-changed error (no order) if any line is short; `release_holds(order)` sets `released`
- [X] T036 [US2] Implement checkout views and routes in `shop/views.py`/`shop/urls.py`: GET/POST `/checkout/` (form, items, shipping, final total; empty basket redirects), POST `/checkout/pay/` (calls `start_payment`, redirects to Stripe; shows the stock-changed page with the 409-style status if short), GET `/checkout/return/` and GET `/checkout/cancelled/` (look up by token `o`; return page renders paid / refunded "out of stock" notice / "still processing" from DB state only; cancelled releases holds, keeps the basket, marks the order failed if still pending); templates `checkout.html`, `checkout_conflict.html`, `confirmation.html`, `cancelled.html` in `shop/templates/shop/`
- [X] T037 [US2] Implement `shop/services/orders.py` `complete_payment(session)` used by the webhook: look up the order by `stripe_session_id`; if already `paid`/`refunded` do nothing; otherwise in one transaction, if every line's stock ≥ quantity then decrement stock, set `payment_status=paid`, `status=new`, `paid_at`, release holds; else call `refund_session`, set `payment_status=refunded`, release holds; return the outcome so emails can be sent after commit
- [X] T038 [US2] Implement `shop/services/email.py`: customer order confirmation (items, quantities, totals, delivery address), owners' new-paid-order notice to every active Owner with a link `SITE_URL/office/orders/<token>/`, and the customer out-of-stock refund notice; sent after the order transaction commits; on failure store the error in `customer_email_error` / `owner_email_error` and never undo the order; templates under `shop/templates/shop/email/`; include a `resend_confirmation(order)` function
- [X] T039 [US2] Implement the webhook view in `shop/views.py` and route POST `/webhooks/stripe/` in `shop/urls.py` (CSRF-exempt, signature verified via `payments.verify_webhook`, invalid → 400): `checkout.session.completed` with `payment_status=paid` → `complete_payment` then emails; `checkout.session.expired` → mark `failed` and release holds; other events → 200; respond 200 after durable processing (contracts/stripe-webhook.md)
- [X] T040 [US2] Ensure logging never leaks personal data in the checkout flow: use order tokens/ids only in log calls in `shop/services/*.py` and `shop/views.py`; add a test `tests/integration/test_no_pii_in_logs.py` that runs a checkout and webhook and asserts name, address and email are absent from captured logs (FR-020)

**Checkpoint**: US1 + US2 give a working paid store (owners can see orders in the admin only after US4).

---

## Phase 5: User Story 3 — Owners manage products (Priority: P2)

**Goal**: A signed-in owner adds and edits products (with photo), changes price and stock, hides and re-shows them; changes show on the public store.

**Independent Test**: Sign in as an owner, add a product, edit price/stock, hide it, show it again, verifying each on the public store.

### Tests for User Story 3

- [X] T041 [P] [US3] Integration tests in `tests/integration/test_office_products.py`: add product appears under its kind (3.1); edit text/price/stock reflected publicly (3.2); hide removes it from the store and makes it 404, un-purchasable via basket add and checkout, show returns it (3.3, FR-003, Principle IV); negative price or stock, empty required fields, `name` > 120 and `short_text` > 500 are refused with messages; hiding never alters past OrderLines (FR-016)
- [X] T042 [P] [US3] Unit tests in `tests/unit/test_photo_processing.py`: non-image upload rejected; valid image is resized to ≤ 1200 px, metadata stripped, stored under `media/`

### Implementation for User Story 3

- [X] T043 [US3] Implement `shop/services/photos.py`: use Pillow to verify the upload is an image, strip metadata, resize to max 1200 px, save under `media/products/`; return the stored path (research §10)
- [X] T044 [US3] Implement `office/forms.py` `ProductForm`: kind, name (max 120), short_text (max 500), photo (required on create, optional on edit; processed through `photos.py`), price (int minor units ≥ 0, entered as decimal in the UI and converted exactly via `money.py`), stock (int ≥ 0); clear error messages
- [X] T045 [US3] Implement product views and routes in `office/views.py`/`office/urls.py`: GET `/office/products/` (list incl. hidden), GET/POST `/office/products/new/`, GET/POST `/office/products/<id>/`, POST `/office/products/<id>/hide/` and `/show/`; templates `office/templates/office/product_list.html` and `product_form.html`; nav links in `office/templates/office/base.html`
- [X] T046 [US3] Add the "Hide" and "Show" controls and a visible "Hidden" badge in `office/templates/office/product_list.html`; confirm by hand that `shop/services/basket.py` and `shop/services/checkout.py` reject hidden products (already covered by T041)

**Checkpoint**: US3 independently works; catalogue is self-service for owners.

---

## Phase 6: User Story 4 — Owners see and ship orders (Priority: P2)

**Goal**: Owners see new paid orders with full details, mark them shipped, resend failed emails, set the shipping charge and legal texts, and change their own account.

**Independent Test**: Place a paid order, sign in, find it under new orders, mark shipped, see it leave new orders; unpaid/abandoned checkouts never appear.

### Tests for User Story 4

- [X] T047 [P] [US4] Integration tests in `tests/integration/test_office_orders.py`: paid order appears as new with items, quantities, totals, name, address, email (4.1); marking shipped sets `status=shipped`, `shipped_at`, and removes it from `/office/` new orders (4.2); pending/failed/refunded orders are never listed (4.3); the order detail at `/office/orders/<token>/` works from the owner notice link; email failure is visible on the order and `resend-email` retries it
- [X] T048 [P] [US4] Integration tests in `tests/integration/test_office_settings.py`: shipping charge change (≥ 0, integer minor units) applies to the next checkout total; legal texts editable and shown on `/legal/*`; owner can change own email and password and the old password stops working; negative shipping charge refused (FR-018, FR-019)

### Implementation for User Story 4

- [X] T049 [US4] Implement order views and routes in `office/views.py`/`office/urls.py`: GET `/office/` (paid orders with `status=new`, newest first), GET `/office/orders/` (all paid orders), GET `/office/orders/<token>/` (detail), POST `/office/orders/<token>/ship/` (sets `status=shipped`, `shipped_at`; only for paid orders), POST `/office/orders/<token>/resend-email/` (calls `shop/services/email.py` `resend_confirmation`); templates `office/templates/office/order_list.html` and `order_detail.html` showing any `customer_email_error` / `owner_email_error` prominently
- [X] T050 [P] [US4] Implement GET/POST `/office/settings/` in `office/views.py`/`office/forms.py`: `shipping_charge` (int ≥ 0, entered as decimal and converted exactly), `terms_text`, `privacy_text`; template `office/templates/office/settings.html`
- [X] T051 [P] [US4] Implement GET/POST `/office/account/` in `office/views.py`/`office/forms.py`: owner changes own email (unique) and password (requires current password); template `office/templates/office/account.html`
- [X] T052 [US4] Add the new-orders count and order links to the back-office navigation in `office/templates/office/base.html`

**Checkpoint**: all four stories work independently and together.

---

## Phase 7: Polish and cross-cutting concerns

**Purpose**: Critical-path check, deployment, runbooks, final validation

- [X] T053 [US4] End-to-end Playwright critical path in `tests/e2e/test_critical_path.py`: browse → basket → checkout → (Stripe stubbed at `payments.py`, webhook posted with a valid test signature) → confirmation page and customer email → owner notice → sign in to `/office/` → order visible → mark shipped; run on desktop and a phone viewport (SC-008, Principle V)
- [X] T054 [P] Create `deploy/Dockerfile` (Python 3.12 slim, installs `requirements.txt`, runs `collectstatic` and gunicorn, single container, volume mounted for the SQLite file and `media/`) and `deploy/fly.toml` (or equivalent host config) with an HTTPS-only service and one persistent volume
- [X] T055 [P] Create `deploy/backup.sh`: consistent backup using `sqlite3 .backup` plus an archive of `media/`, copied to off-site object storage, retaining 30 days; schedule it nightly in the host config (research §11)
- [X] T056 [P] Write runbooks for non-developers in `docs/runbooks/`: `start.md`, `deploy.md`, `backup.md`, `restore.md` (target under 1 hour, SC-007), `recover-access.md` (running `create_owner` / password reset on the host); plain language, numbered steps (FR-021, Principle I)
- [X] T057 [P] Write a `README.md` pointing to the specs, `quickstart.md` setup, and the runbooks; document the placeholder shipping charge (5.00) the owners must confirm before launch
- [ ] T058 Run the full suite (`pytest tests/unit tests/integration`, then `pytest tests/e2e`), then walk through every manual scenario in `specs/001-kettlebird-store/quickstart.md`; fix any failures; confirm no personal data appears in logs and no secrets are in the repository (`git grep` for key patterns)
- [X] T059 [P] Run ruff and fix lint issues across `kettlebird/`, `shop/`, `office/`, `accounts/`, `tests/`

---

## Dependencies and execution order

- **Phase 1 → Phase 2** (blocks everything). Within Phase 2: T005 before T006/T007; T008 before T010–T012 (models need `Owner` for `AUTH_USER_MODEL`); T010–T012 before T013-dependent code, T014, T015, T016; T018–T020 after the models they exercise.
- **US1 (P1)**: after Phase 2. No dependency on other stories. **MVP.**
- **US2 (P1)**: after Phase 2; uses US1's catalogue and base layout for add-to-basket (T023), so start after T023. Internally: T031 → T032; T034 → T035 → T036; T037 → T038 → T039.
- **US3 (P2)**: after Phase 2 (uses owner auth, models); independent of US2.
- **US4 (P2)**: after Phase 2; to test with real data it needs US2's order flow (or factory-made paid orders from T018 for independence). T049 uses `shop/services/email.py` (T038) for resend.
- **Polish**: after the stories it covers; T053 needs US1–US4.

Story completion order: US1 → US2 → (US3 ∥ US4) → Polish.

## Parallel execution examples

- Phase 1: T003 and T004 together.
- Phase 2: T006, T007, T009, T013, T017, T018 together once T005 is done; later T019 and T020 together.
- US1: T021 (test) with T024 and T025 once T022/T023 exist.
- US2: tests T026–T030 together; then T033 with T034.
- US3: T041 and T042 together; US3 and US4 phases can be worked in parallel by different people.
- US4: T047 and T048 together; T050 and T051 together.
- Polish: T054, T055, T056, T057, T059 together.

## Implementation strategy

1. **MVP**: Phase 1 + Phase 2 + US1 (browsable catalogue), demonstrate.
2. **Revenue path**: US2 (basket + payment + holds + emails), test against the Stripe test mode and the last-unit race.
3. **Self-service**: US3 and US4 so the owners can run the shop without a developer; seed data is then replaced by real products.
4. **Release**: Polish phase — E2E check, deploy config, backups and runbooks, then the quickstart walk-through.

Commit after each completed phase or story (project rule: commit when a part is done; never push).
