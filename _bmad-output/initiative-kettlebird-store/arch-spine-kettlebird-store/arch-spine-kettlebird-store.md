---
title: "Kettlebird online store — Architecture Spine"
template: arch-spine
label: "Architecture Spine"
version: 1.0.0
status: final
created: "2026-12-02"
updated: "2026-12-02"
sources: [IDEA.md, ../prd-kettlebird-store/prd-kettlebird-store.md, ../initiative-kettlebird-store.md]
---

# Kettlebird online store — Architecture Spine

Fast draft: the owners said "your pick", so every pick is `[ASSUMPTION]` until confirmed. Greenfield, no code exists; scaled to a two-person shop, not a platform.

## Table of Contents
- [Context](#context-and-inherited-invariants) · [Coupling radar](#coupling-radar) · [Paradigm and boundaries](#design-paradigm-and-boundaries) · [Decisions](#invariants-and-decisions) · [Conventions](#consistency-conventions) · [Stack](#stack) · [Structure and operations](#structural-seed-and-operations) · [Contract index](#contract-index) · [Capability map](#capability-map) · [Deferred](#explicitly-deferred-decisions) · [Open questions](#open-questions)

## Context and inherited invariants
Inputs: [initiative ticket](../initiative-kettlebird-store.md), [PRD](../prd-kettlebird-store/prd-kettlebird-store.md). No parent `arch-enterprise`; no brownfield code to ratify.

| Handle | ID | Bound this spine must clear |
|---|---|---|
| Notebook retired | OKR-1 | Passable 50% / Good 80% of orders via store |
| Checkout works | OKR-2 | Passable 50% / Good 65% of started checkouts paid |
| Owners cope alone | OKR-3 | Passable: all tasks without code; Good: each under 5 min |
| Owners only | INV-1 | Only two owners reach back office |
| No card data | INV-2 | Cards only at hosted provider |
| No oversell | INV-3 | Stock never below zero |
| Paid before counted | INV-4 | Order "paid" only on provider confirmation, one order per payment |
| Domestic only | INV-5 | Address in home country |
| Two-person operation | INV-6 | No routine ops work |
| Personal data | INV-7 | Keep only what fulfilment/legal needs |

## Coupling radar
Swept the PRD's `Saved for this epic` notes. Cross-cutting signals only:
- **Variant-ready stock and price (E01, E02, E03):** E03 adds sizes with own price and stock; E01 baskets/orders and E02 stock editing must not assume one price per tea → AD-2.
- **Owner auth (E02, and any back-office route in E01 data):** one session model → AD-5.
- **Payment confirmation feeds orders and stock (E01 writes, E02 reads):** one write path → AD-3, AD-4.
- **Transactional email (E01 confirmation; maybe E02 ship notice later):** one outbound mail rail → AD-7.

## Design paradigm and boundaries
**Modular monolith**: one deployable web app, one database, modules with one-way dependencies. No microservices, no queue broker. `[ASSUMPTION]`

| Module | Owns (writes) | Used by |
|---|---|---|
| `catalog` | Product, Kind, Variant (price, stock) | storefront, backoffice |
| `checkout` | Basket, stock Reservation, payment session | storefront |
| `orders` | Order, payment confirmation handling | checkout (webhook), backoffice |
| `backoffice` | Owner sessions, admin screens | owners only |
| `platform` | config, email sender, logging, payment/mail adapters | all |

```mermaid
flowchart LR
  SF[storefront UI] --> CO[checkout]
  SF --> CA[catalog]
  BO[backoffice UI] --> CA
  BO --> OR[orders]
  CO --> CA
  CO --> OR
  OR --> CA
  CO --> PL[platform adapters]
  OR --> PL
  PL --> P[Payment provider]
  PL --> M[Email service]
```

Rule: `catalog` depends on nothing; `orders` and `checkout` may call `catalog`; UI layers call modules, never the reverse. Only `orders` creates orders; only `catalog` changes stock rows (via its functions).

**Telemetry proving the OKRs:** log events `checkout_started`, `checkout_paid`, `checkout_expired` (OKR-2, weekly ratio); `order.source` column, value `web` (OKR-1; notebook orders counted by owners by hand); an owner-task timing is by walk-through, no telemetry (OKR-3).

## Invariants and decisions

### AD-1 — Single deployable, one Postgres database
- **Binds:** all
- **Prevents:** a split into services or two datastores that owners must run and keep in sync.
- **Rule:** one app, one relational database holds all state; no second datastore except file storage for photos.
- **Why:** INV-6; scale is a few orders a day.

### AD-2 — Sellable unit is a Variant
- **Binds:** E01, E02, E03
- **Prevents:** E01 hard-coding "price and stock live on the tea", forcing a rewrite when sizes arrive.
- **Rule:** price and stock belong to a Variant; every Product has at least one Variant; teapots and cups have exactly one default Variant; baskets and order lines reference a Variant. E03 adds rows, not columns.
- **Why:** PRD asks for size to be addable without rework.

### AD-3 — Orders are born only from the payment webhook
- **Binds:** E01, E02
- **Prevents:** an order marked paid from the browser redirect, duplicates on webhook retry.
- **Rule:** an Order is created as `paid` solely by the verified provider webhook; the Order stores the provider session id with a unique constraint, so a replay is a no-op; the success page only reads state. Webhook signature is always verified.
- **Why:** INV-4. OKR-2 counter-metric target is zero duplicates.

### AD-4 — Stock is reserved at checkout start, committed at payment
- **Binds:** E01, E02
- **Prevents:** two customers paying for the last unit (the PRD's "reduce at payment" alone would oversell).
- **Rule:** starting checkout atomically reserves quantities (single conditional update; fails if not enough available) with an expiry equal to the provider session expiry; paid webhook converts the reservation to a sale; expiry or cancel releases it. Available = stock − live reservations. Owners edit stock; they cannot set it below live reservations.
- **Why:** INV-3 and INV-4 together; refines OQ-3 `[ASSUMPTION]`. Cost: a small expiry sweep.

### AD-5 — Owner access by allowlist, one session model
- **Binds:** E02
- **Prevents:** a public sign-up path, or back-office routes guarded inconsistently.
- **Rule:** back-office routes are all behind one server-side check; sign-in is allowed only for two configured owner emails; method (password vs magic link) is decided in E02 (OQ-6) but must go through this check; customers have no sessions.
- **Why:** INV-1; PRD "never accounts".

### AD-6 — Payment through a hosted checkout page only
- **Binds:** E01
- **Prevents:** card fields inside our pages, card data touching our servers or logs.
- **Rule:** customers pay on the provider's hosted page; we store only provider ids and amounts. Server computes the amount from the Variant price and shipping rule, never from client input. Hosted page restricts shipping country to the home country, and the server rechecks it on the webhook (reject/flag otherwise).
- **Why:** INV-2, INV-5.

### AD-7 — One outbound email rail, sent after the order is saved
- **Binds:** E01, later E02
- **Prevents:** a lost order because email failed, or email sent for an order not yet stored.
- **Rule:** confirmation email is sent after the order commit; a send failure never rolls back the order; it is recorded and retried by the daily job; the content is ours, delivery is the mail service's.
- **Why:** INV-4.

### AD-8 — Daily reconciliation against the provider
- **Binds:** E01, E02
- **Prevents:** paid-but-missing orders going unnoticed.
- **Rule:** a daily job lists the provider's completed payments and compares to orders; any mismatch creates the missing order or emails the owners. Also sweeps expired reservations and unsent emails.
- **Why:** PRD risk "paid-but-failed-order mismatches".

### AD-9 — Managed everything, no servers to patch
- **Binds:** all
- **Prevents:** self-run servers, self-managed backups.
- **Rule:** managed app hosting and managed Postgres with automated backups and point-in-time restore; deploys from the repository; no routine owner action. `[ASSUMPTION: provider pick in Stack]`
- **Why:** INV-6, OQ-4.

## Consistency conventions
| Concern | Convention |
|---|---|
| Money | integer minor units (cents) plus currency code; never floats |
| IDs | opaque unique ids (UUID); provider ids stored as separate unique columns |
| Dates | UTC timestamps in storage; shown in the shop's local time zone |
| Names | `snake_case` tables/columns, singular entity names; TypeScript `PascalCase` types |
| Errors | one JSON error shape `{ code, message }` for any internal API |
| Mutations | only through module functions; all multi-row changes in one transaction |
| Config/secrets | environment variables, never in the repository; test and live provider keys kept apart |
| Logging | structured, no personal data beyond order id; never log payloads with address/email (INV-7) |
| Photos | stored in object storage, referenced by URL; size/type limits set in E02 (OQ-7) |

## Stack
Versions seeded from web checks on 2026-12-02; **re-verify exact patch at scaffold time** (search results were cached and partly conflicting).

| Name | Version |
|---|---|
| Node.js | 26.x LTS (Active LTS since Oct 2026; 24.x also supported) |
| Next.js (App Router) | 16.x (Active LTS) — 16.3 is the newest minor seen; apply the Nov 2026 security release |
| TypeScript | current 5.x/6.x at scaffold |
| PostgreSQL | 18.x (current major; 18.6 seen) |
| Payment provider | Stripe Checkout (hosted), event `checkout.session.completed`; pin the API version on the webhook endpoint at creation |
| Email service | transactional email API, provider chosen at E01 `[ASSUMPTION]` |

Trade-off behind the app choice (AD-1, AD-9): one TypeScript codebase, UI and server together, managed hosting nearly free to run; costs: tied to a mainstream JS platform and its release churn. Alternatives ruled out: a hosted store builder (Shopify-style) would remove most code but not the choice to "build"; flagged as a build-vs-buy question in OQ below because it could beat this whole spine on INV-6.

## Structural seed and operations
- **Environments:** local, preview (per branch), production; payment in test mode everywhere except production.
- **Hosting:** managed app platform plus managed Postgres, one region near customers. `[ASSUMPTION: concrete vendor pair chosen at E01 scaffold; cost envelope target under a small monthly figure the owners accept (OQ-4)]`
- **Backups:** automated daily with point-in-time restore; a restore rehearsed once before launch.
- **Capacity:** a few orders a day; no scaling work needed. Provider and mail API costs are per-use; no spend cap beyond provider fees.
- **Pre-ship gate:** a test purchase end to end in test mode (pay, webhook, order, email, stock) and a failed/abandoned payment releasing stock.
- **Scaffold:**
  ```
  app/            routes (storefront, backoffice, webhook)
  modules/        catalog/ checkout/ orders/ backoffice/ platform/
  db/             migrations
  jobs/           daily reconcile and sweeps
  ```

```mermaid
erDiagram
  KIND ||--o{ PRODUCT : groups
  PRODUCT ||--|{ VARIANT : "sold as"
  VARIANT ||--o{ RESERVATION : held
  VARIANT ||--o{ ORDER_LINE : bought
  ORDER ||--|{ ORDER_LINE : has
  OWNER }o--o{ ORDER : handles
```
Names and relations only; columns belong to `arch-epic`.

## Contract index
| Contract | Status | Owning epic | Canonical path |
|---|---|---|---|
| Payment webhook (events, signature, idempotency) | Planned | E01 | arch-epic E01 (not yet written) |
| Confirmation email content | Planned | E01 | arch-epic E01 |
| Variant/stock model | Planned | E02 (E03 extends) | arch-epic E02 |

## Capability map
| Epic | Lives in | Governed by |
|---|---|---|
| E01 Storefront and checkout | `catalog` (read), `checkout`, `orders` | AD-2, AD-3, AD-4, AD-6, AD-7, AD-8 |
| E02 Back office | `backoffice`, `catalog` (write), `orders` (read, mark shipped) | AD-2, AD-5, AD-4 |
| E03 Sizes (later) | `catalog` Variants, basket/order lines | AD-2 |

## Explicitly deferred decisions
| Deferred | Owner | Revisit when |
|---|---|---|
| Table columns, API shapes | `arch-epic` E01/E02 | epic inception |
| Owner sign-in method and lock-out recovery (OQ-6) | E02 | E02 inception |
| Photo limits and storage layout (OQ-7) | E02 | E02 inception |
| Shipping rate rule (OQ-1) | E01 | before checkout build |
| Size schema beyond "more Variant rows" | E03 | E01+E02 live |
| Email vendor, hosting vendor pair | E01 scaffold | first deploy |

## Open questions
- **OQ-A — Build vs buy:** would a hosted store builder satisfy the PRD better than custom code (owners decide; Winston can run a `tech-evaluation`)? Needed before E01 starts.
- **OQ-B — Monthly running cost** the owners accept (OQ-4 in the PRD): needed to pick the hosting pair.
- **OQ-C — Tax/VAT display and legal pages** (PRD OQ-5): affects checkout amounts and the provider's tax setup; owners, before launch.
- **OQ-D — Reservation window:** accept the provider's minimum session expiry as the stock hold time? Owners, E01.
