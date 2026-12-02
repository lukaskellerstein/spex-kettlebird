# Research: Kettlebird Online Store

All technical unknowns are settled here (constitution Principle V). No NEEDS CLARIFICATION remain.

## 1. Stack
- **Decision**: Python 3.12 + Django 5, server-rendered templates, gunicorn behind the host's HTTPS proxy.
- **Rationale**: Django ships auth, password-reset emails, forms, migrations and CSRF protection, which covers FR-014/FR-019 with little custom code. Boring and widely documented (Principle II).
- **Alternatives**: Node/Next.js + separate API (more moving parts); Shopify/WooCommerce (the spec asks for our own back office); Rails (equivalent, no advantage here).

## 2. Database
- **Decision**: SQLite in WAL mode on a persistent volume; one app host with short write transactions.
- **Rationale**: No database server to run or secure; backup is a file copy. Volume is tiny. Hold/stock checks run in `BEGIN IMMEDIATE` transactions, which serialise writers, so "exactly one buyer of the last unit" (SC-003) holds.
- **Alternatives**: Managed PostgreSQL (more robust, but an extra service, cost and credentials; revisit if traffic outgrows one host).

## 3. Payment provider and flow
- **Decision**: Stripe Checkout (hosted page), one-time payment, one line per order line plus a shipping line. An order is marked paid only from the signed `checkout.session.completed` webhook with `payment_status = paid`.
- **Rationale**: Card data never touches us (FR-009). The webhook covers "customer closed the browser". The session id is the idempotency key (FR-010, scenario 2.6).
- **Alternatives**: PayPal, Mollie, Adyen (similar; Stripe has the best docs and test tooling). Embedded card fields rejected: larger PCI scope.
- **Note**: Stripe sessions live at least 30 minutes; our hold is 15, so a payment can land after the hold lapses. That is the FR-011a refund case, handled in the webhook.

## 4. Stock holds (FR-011, FR-011a)
- **Decision**: When the customer clicks "Pay", in one transaction re-check availability = stock − unexpired holds of other orders, create a `pending` Order with `StockHold` rows expiring in 15 min, then create the Stripe session. Expired holds are ignored by availability checks, so no sweeper is needed for correctness. On the webhook: if stock still covers every line, decrement stock and mark paid; otherwise issue a full Stripe refund, mark the order `refunded`, email the customer, and show the message on the return page. On cancel return, holds are released at once.
- **Rationale**: Correct under concurrency without background workers.
- **Alternatives**: Decrement stock at checkout start (needs a sweeper); no hold plus refund-only (customers would lose the last unit too often).

## 5. Tax and money (FR-008, FR-022)
- **Decision**: Prices are tax-inclusive; total = sum(price × qty) + flat shipping; integer minor units; one currency set in configuration; no tax line.
- **Alternatives**: Stripe Tax / separate tax line (ruled out by clarification).

## 6. Shipping charge
- **Decision**: One flat amount in `ShopSettings`, editable in the back office. Starting value 5.00 in the shop currency, a placeholder the owners confirm before launch.
- **Alternatives**: Weight or tiered rules (out of scope).

## 7. Country restriction (FR-007)
- **Decision**: The shipping country is a single configuration value. The checkout form has a country field pre-filled with it; any other value is refused before a payment session is created.
- **Alternatives**: Postcode validation only (too weak and country-specific).

## 8. Owner authentication (FR-014, FR-019)
- **Decision**: Django auth with email as username; two owners created with `manage.py create_owner`; password reset through Django's built-in flow and email; failed-login throttling so repeated wrong attempts stay refused. A middleware denies every `/office/` path unless the user is an authenticated owner. Owners change their own email and password in the back office; the runbook covers recovery by running the command on the host.
- **Alternatives**: Magic links / SSO (more dependencies).

## 9. Email
- **Decision**: Transactional provider over SMTP, configured by environment variables. Four emails: customer confirmation, owners' new-order notice (link to the order), password reset, out-of-stock refund notice. Sent after the order commits; failures are stored on the order and shown in the back office, and owners can resend.
- **Alternatives**: Self-hosted mail server (deliverability and upkeep).

## 10. Photos
- **Decision**: Uploaded in the back office; Pillow verifies it is an image, strips metadata, resizes to max 1200 px, stores on the volume under `media/`, served with long cache. One photo per product.
- **Alternatives**: S3/CDN (extra service; revisit later).

## 11. Hosting, backup, recovery (Principle I, FR-021, SC-007)
- **Decision**: One container on a managed host with one persistent volume. A nightly job makes a consistent backup (`sqlite3 .backup` plus photo archive) copied to off-site object storage, kept 30 days. Runbooks in `docs/runbooks/`: start, deploy, backup, restore (under 1 hour), recover owner access.
- **Alternatives**: Multi-host or Kubernetes (rejected).

## 12. Privacy and logging (Principle III, FR-020)
- **Decision**: A logging filter drops request bodies and query strings on checkout routes; application logs use order ids, never name, address or email. Customer data is stored only on `Order`. Secrets come from environment variables, never the repository.

## 13. Testing (Principle V)
- **Decision**: pytest-django for unit and integration (holds, last-unit race with threads, webhook idempotency, refund path, an access test that enumerates every `/office/` URL). Stripe is stubbed behind `payments.py`. One Playwright run covers browse → basket → pay → emails → office → shipped, including a phone viewport for SC-008.

## 14. Later sizes
- **Decision**: Price and stock live on `Product` today; `OrderLine` already snapshots name and unit price, and availability goes through one function (`available_units`), so adding a `ProductSize` later changes that seam only.
