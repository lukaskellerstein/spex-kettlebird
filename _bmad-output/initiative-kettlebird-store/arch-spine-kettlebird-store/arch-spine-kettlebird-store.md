---
title: "Kettlebird online store — architecture spine"
template: arch-spine
label: "Architecture Spine"
version: 1.0.0
category: delivery
status: draft
created: "2026-12-01"
updated: "2026-12-01"
sources:
  - ../initiative-kettlebird-store.md
  - ../prd-kettlebird-store/prd-kettlebird-store.md
  - ../../../IDEA.md
  - "User constraint (verbatim): one small web app in TypeScript on Node, with SQLite, because one process and one data file is the least that two people must run and back up."
  - "Local checks, 2026-12-01: Node 26.1.0 runs .ts by type stripping with no flags or warnings; node:sqlite DatabaseSync and backup() work, SQLite 3.53.0; Request.formData() parses multipart; node:test runs .ts files; scrypt N=2^17 takes about 185 ms with maxmem raised; tsc 7.0.2 accepts erasableSyntaxOnly and rejects enum"
  - https://nodejs.org/dist/index.json
  - https://docs.stripe.com/api/checkout/sessions/create
  - https://docs.stripe.com/webhooks/signature
---

# Kettlebird online store — architecture spine

## Table of Contents

- [Context and inherited invariants](#context-and-inherited-invariants) — PRD, OKR bounds, INV-1..INV-10, the user's stack constraint
- [Coupling radar](#coupling-radar) — what the epics' saved notes share
- [Design paradigm and boundaries](#design-paradigm-and-boundaries) — modular monolith, layers, who owns which table, telemetry hooks
- [AI and probabilistic boundaries](#ai-and-probabilistic-boundaries) — settled out: the store has none
- [Invariants and decisions](#invariants-and-decisions) — AD-1..AD-25, the rules every story cites
- [Consistency conventions](#consistency-conventions) — names, ids, time, URLs, cookies, forms, errors, logs
- [Stack](#stack) — checked versions, tsconfig
- [Structural seed and operations](#structural-seed-and-operations) — environments, exact commands, run envelope, folders, entities
- [Contract index](#contract-index) — where each shared contract will live
- [Capability map](#capability-map) — E01..E06 to modules, ADs and invariant tests
- [Explicitly deferred decisions](#explicitly-deferred-decisions) — what each epic decides, and when to revisit
- [Open questions](#open-questions) — OQ-15..OQ-17
- [Assumptions](#assumptions) — A-19..A-43, guesses for the owners to confirm

## Context and inherited invariants

**Reader.** Coding agents building [E01..E06](../prd-kettlebird-store/prd-kettlebird-store.md#epic-map) one story at a time, the product owner slicing those epics, and the architect writing each epic's own design. Read this before the first story of any epic. Cite decisions by handle and id, for example "sellable unit seam (AD-8)".

**Built on.** This spine builds on:
- the [initiative](../initiative-kettlebird-store.md);
- its [PRD](../prd-kettlebird-store/prd-kettlebird-store.md), a headless draft whose [Assumptions](../prd-kettlebird-store/prd-kettlebird-store.md#assumptions) the owners have not confirmed;
- the owners' brief, [IDEA.md](../../../IDEA.md);
- the user's constraint, verbatim: "one small web app in TypeScript on Node, with SQLite, because one process and one data file is the least that two people must run and back up."

That constraint is taken as given (AD-1, AD-5). No parent enterprise spine exists, and there is no code yet, so there are no live conventions to ratify. `[A-n]` marks point to [Assumptions](#assumptions), which continue the PRD's A-1..A-18.

**OKR bounds every decision clears** (from [OKRs](../prd-kettlebird-store/prd-kettlebird-store.md#okrs)):

| OKR | Handle | Passable | Good | Where it bites here |
|:--|:--|:--|:--|:--|
| OKR-3 | Fast shop pages, p95 server time | ≤ 800 ms | ≤ 300 ms | AD-3, AD-6, AD-21, AD-23 |
| OKR-4 | Restore time | ≤ 60 min | ≤ 15 min | AD-20, AD-22, operational envelope |
| OKR-6 | Uptime | 99.0% | 99.5% | AD-15, AD-23, AD-24 |
| OKR-2 | Checkout completion | 40% | 60% | AD-10, AD-13 |
| OKR-5 | Order handling time | ≤ 3 min | ≤ 1 min | AD-10, E04's desk |
| OKR-1, OKR-7 | Online share; order value | — | — | Read from order records (AD-10) |

**Invariants inherited** (from [Invariants](../prd-kettlebird-store/prd-kettlebird-store.md#invariants); cited, not restated):

| INV | Handle | Enforced by |
|:--|:--|:--|
| INV-1 | Owners only | AD-16, AD-17, AD-18 |
| INV-2 | No card data | AD-12, AD-23 |
| INV-3 | Paid means confirmed | AD-10, AD-12, AD-13, AD-20 |
| INV-4 | No overselling | AD-6, AD-9, AD-13 |
| INV-5 | Orders are frozen | AD-8, AD-10 |
| INV-6 | Hidden is not deleted | AD-8, AD-9 |
| INV-7 | Domestic only | AD-7, AD-12 |
| INV-8 | One process, one data file | AD-1, AD-5, AD-15, AD-20, AD-21, AD-22 |
| INV-9 | Customer data stays put | AD-13, AD-19, AD-23 |
| INV-10 | HTTPS only | AD-24 |

**Shared nouns.** Category, Product, Sellable unit, Stock, Basket, Order, Payment, Shipping charge, Confirmation email and Owner keep the PRD's meaning ([Shared nouns and seams](../prd-kettlebird-store/prd-kettlebird-store.md#shared-nouns-and-seams)). This spine gives each one an owning module (see [Design paradigm and boundaries](#design-paradigm-and-boundaries)).

## Coupling radar

Every "Saved for this epic" note in the [epic map](../prd-kettlebird-store/prd-kettlebird-store.md#epic-map) was checked for what crosses epics. Only the shared pattern is settled here.

| Signal (source) | Epics | Why it couples | Settled by |
|:--|:--|:--|:--|
| Teas grouped by kind; teaware shown too (E01 saved, A-7, A-10) | E01, E03, E05 | Categories are data other modules key on; teaware never gets sizes | AD-8 |
| Each size has its own price and stock (E05 saved) | E01–E05 | Where price, stock and size live decides whether sizes add rows or rewrite four epics | AD-8, AD-9 |
| Guest gives name, address, email; gets a confirmation email (E02 saved) | E02, E04 | Where customer data lives and who may see it | AD-12, AD-14, AD-19 |
| Payment and shipping unknown (E02 saved, OQ-2, OQ-3) | E02, E04, E06 | Swapping the provider must not touch orders | AD-12, AD-13, AD-20 |
| Legal pages linked from every shop page and checkout (E02 saved, A-11) | E01, E02 | E01's shop layout needs a footer slot that E02 fills | AD-3, contract index |
| "Only the two of us can get in" (E03 saved) | E02, E03, E04, E06 | Back-office pages from four epics need one guard | AD-16, AD-17, AD-18 |
| Unfillable paid orders show on the desk (E04 saved, A-12) | E02, E04 | E02 writes the states that E04 reads and moves | AD-9, AD-10, AD-13 |
| "Two people must run it"; one process, one file (E06 saved) | All | Any extra process, folder or service breaks the two-file restore | AD-1, AD-5, AD-15, AD-20, AD-22 |
| Photos in the data file (INV-8, A-6) | E01, E03 | Storage and serving must agree | AD-21 |
| Request timing in the store's own log (OKR-3) | E01, E02, E06 | Every request is timed the same way | AD-23 |

## Design paradigm and boundaries

**Paradigm.** A modular monolith: one Node process, server-rendered HTML, one SQLite file. It has three layers, web faces, domain modules and foundation, and dependencies point down only (AD-4). Ports and adapters exist only where the store meets the outside world: payments (AD-12), email (AD-14) and the clock (AD-15). There is no ORM and no repository layer. A domain function takes the database handle and runs its own SQL.

```mermaid
flowchart TB
  subgraph WEB[web faces]
    SH[shop]
    ADM[admin<br/>incl. owner guard]
    SYS[system<br/>health, photos, webhook, dev pages]
    K[kernel<br/>router, forms, html, cookies,<br/>CSRF, headers, client IP, timing]
  end
  subgraph DOMAIN[domain modules]
    CAT[catalog]
    ST[store settings]
    ORD[orders]
    PAY[payments port]
    EM[email port + outbox]
    OWN[owners]
    OPS[ops<br/>job runner, backup, timing]
  end
  subgraph FOUND[foundation]
    DB[db<br/>open, tx, migrate]
    LIB[lib<br/>money, clock, ids, log]
  end
  SH --> K
  ADM --> K
  SYS --> K
  SH --> CAT & ST & ORD
  ADM --> OWN & CAT & ORD & ST & OPS
  SYS --> ORD & CAT & OPS
  ORD --> CAT & PAY & EM & ST
  CAT & ST & ORD & EM & OWN & OPS --> DB
  CAT & ST & ORD & EM & OWN & OPS & PAY --> LIB
  PAY -. adapter .-> P[(Payment provider)]
  EM -. adapter .-> M[(Email sender)]
  DB --> F[(one SQLite file)]
```

Arrows point from the importer to the imported, and nothing points up. `src/app.ts` sits above everything: it wires adapters and registers the jobs (AD-4, AD-15).

**Who owns what.** Each table has exactly one owning module, and only that module reads or writes it with SQL (AD-4). This table gives names only; the columns are each epic's call.

| Module | Owns tables | PRD nouns | First built in |
|:--|:--|:--|:--|
| `catalog` | `categories`, `products`, `sellable_units`, `photos` | Category, Product, Sellable unit, Stock | E01 (E03 edits, E05 sizes) |
| `store` | `store_settings` (one typed row) | Home country, currency, locale, time zone, shipping rule, legal texts | E01 (E02 adds the shipping and legal columns) |
| `orders` | `orders`, `order_lines`, `order_events`, `payment_events` | Order, Payment (the store's record of it) | E02 (E04 moves states) |
| `email` | `email_outbox` | Confirmation email | E02 |
| `owners` | `owners`, `sessions` | Owner | E03 |
| `ops` | `request_timings` (backups are files outside the data file) | — | E01 (timing), E06 (health page) |
| `db` | `schema_migrations` | — | E01 |
| `payments` | None: a port and its adapters | Payment (provider side) | E02 |

The basket has no table (AD-11).

**Trust boundaries.** The shop face is anonymous. The admin face (`/admin`) requires a signed-in owner on every route (AD-17). System routes are anonymous, and each carries its own check: the webhook verifies the provider's signature (AD-13), and `/dev/*` exists only in development and test (AD-20).

**Audit.** `order_events` records every order state change with its actor: an owner, the provider or the system (AD-10). `payment_events` records every verified payment, including those that could not be applied to an order (AD-13). Catalog edits are not audited [A-19].

**Telemetry hooks.**

| Measure | Hook |
|:--|:--|
| OKR-3 | Kernel request timer: one log line per request, plus per-label histograms the owners' health page reads (AD-23) |
| OKR-2 | Started = orders sent to the payment page (they hold a provider ref). Completed = orders the provider confirmed (`paid` or `unfillable`). Read from `orders` and `order_events` (AD-10, AD-13) |
| OKR-6 | `GET /health`, polled by an external check (AD-23) |
| OKR-4 | Timed restore drill (manual, E06); the health page shows the last backup time (AD-22, AD-23) |
| OKR-1, OKR-7 | Order records |
| Counter-metrics | The health page and the order desk show unfillable orders and unapplied payments (AD-13) |

## AI and probabilistic boundaries
<!-- settled out: the store has no LLM, RAG, agent loop or other probabilistic component -->

## Invariants and decisions

Numbers inside a rule (lifetimes, limits, sizes) are starting defaults. The epic that owns them may tune them without changing this spine. The rule around a number may not change.

### AD-1 — Native TypeScript, one process [ADOPTED]
- **Binds:** all
- **Prevents:** a build step, bundler, `tsx`/`ts-node` or second process in one epic but not the others; TypeScript that passes `tsc` but will not run in Node.
- **Rule:**
  - The store is one Node 26 LTS process, started as `node src/main.ts`. Node runs the `.ts` sources directly by type stripping: no compile, no bundle, no `dist/`.
  - Source uses only erasable syntax (`erasableSyntaxOnly`): no `enum`, `namespace`, parameter properties or decorators. Relative imports name the `.ts` file, and type-only imports use `import type` (`verbatimModuleSyntax`).
  - `tsc` (TypeScript 7) only checks the code (`noEmit`).
  - `package.json` sets `"type": "module"`.
- **Why:** The user's constraint and INV-8. Checked on this machine: Node 26.1.0 runs `.ts` with no flags and no warnings, and `tsc` 7.0.2 rejects `enum` under this config.

### AD-2 — Dependency budget: built-ins first, one runtime package
- **Binds:** all
- **Prevents:** each epic pulling in its own framework, ORM, validator, template engine or test library, which leaves the owners an upgrade treadmill and agents three ways to do one thing.
- **Rule:**
  - The only runtime dependency is `nodemailer`, and only the SMTP adapter imports it (AD-14).
  - The only dev dependencies are `typescript`, `@types/node` and `@types/nodemailer`.
  - Everything else comes from Node: `node:http`, `node:sqlite`, `node:crypto`, `node:test`, `node:assert`, global `fetch`, and `Request.formData()` for multipart.
  - Versions are pinned exactly, `package-lock.json` is committed, and installs use `npm ci`.
  - Adding or swapping any package, runtime or dev, changes this spine: amend this AD first. The one removal allowed without an amendment is `@types/nodemailer`, if nodemailer ships its own types.
- **Why:** With no developer, every package is an update someone must judge. Production installs exactly one package (`npm ci --omit=dev`).

### AD-3 — Server-rendered HTML through one web kernel
- **Binds:** all (E01 builds the kernel)
- **Prevents:** per-epic routers, body parsers, cookie code or escaping; XSS from hand-joined strings; pages that need JavaScript to work.
- **Rule:**
  - Every page is HTML rendered on the server and works with JavaScript off. The one exception is photo upload (AD-21).
  - `src/web/kernel/`, built in E01's first story, is the only code that touches `node:http`. It provides:
    - a router: method, path pattern with `:params`, and a timing label (AD-23);
    - request helpers: query, cookies, URL-encoded forms, multipart through `Request.formData()`, the raw body for the webhook, and `clientIp()` (AD-24). Body size limits are in AD-18.
    - response helpers: `html`, `redirect` (303), `notFound`, file;
    - static files from `src/web/static/` at `/static/`, error pages, security headers (AD-24), the unsafe-request check (AD-18) and request timing (AD-23).
  - The `html` tagged template returns a branded `SafeHtml`.
    - It escapes every interpolated value and quotes every attribute value.
    - Nested `SafeHtml`, and arrays of it, pass through unescaped.
    - `raw` is itself a tagged template that accepts only literal markup written in the source, never a string built at runtime.
  - Each face (`shop`, `admin`, `system`) registers its routes through the kernel.
  - Forms post, then redirect (POST → 303 → GET). A GET never changes state, with one exception: the order page's provider-checked confirmation (AD-13).
  - Client script exists only where an AD names it (AD-21).
- **Why:** OKR-3 needs no client framework, and one kernel is the cheapest way to keep escaping and CSRF uniform.

### AD-4 — Modules own their tables; dependencies point down
- **Binds:** all
- **Prevents:** two epics writing one table under different rules; E02 or E04 reading catalog tables with their own SQL and missing E05's unit retirement; import cycles; HTTP concerns inside SQL code.
- **Rule:**
  - Layers run `web/*` → domain modules (`catalog`, `store`, `orders`, `payments`, `email`, `owners`, `ops`) → foundation (`db`, `lib`).
  - Each table has one owning module (see [Who owns what](#design-paradigm-and-boundaries)), and only that module holds SQL that reads or writes it. Other modules call the functions its `index.ts` exports, and may call them inside their own transaction (AD-6).
  - Domain modules never import from `web/`. Cookies, redirects and the owner guard live in `src/web/`; the guard calls `owners.sessionFor(token)`.
  - There are no import cycles.
  - `src/app.ts` is the only composition root. `createApp(deps)` picks adapters from settings, registers routes and jobs, and passes `db`, `clock`, `payments`, `email`, `log` and `settings` in as arguments. There are no module-level singletons.

### AD-5 — One SQLite file, forward-only migrations [ADOPTED]
- **Binds:** all
- **Prevents:** a second store (files on disk, a cache, another database); schema drift between branches; a newer backup opened by older code.
- **Rule:**
  - All store data lives in the one SQLite file at `DATA_FILE`. `src/db/` opens it once at boot with `journal_mode=WAL`, `synchronous=FULL`, `foreign_keys=ON` and `busy_timeout=5000`. Every table is `STRICT`.
  - Schema changes are SQL files named `src/db/migrations/NNNN-<module>-<slug>.sql`. Boot applies them in order, each in its own transaction, and records each one in `schema_migrations`.
  - Migrations are forward-only and never edited once they are on `main`.
  - Boot refuses to start when the file records a migration the code does not know.
  - Before applying pending migrations to a file that holds data, boot takes a backup (AD-22).
  - When two branches claim the same number, the branch merged later renumbers before it merges.
- **Why:** The user's constraint and INV-8. `synchronous=FULL` costs nothing at this traffic and keeps a confirmed payment on disk through a power cut.

### AD-6 — Transactions are synchronous and nest as savepoints
- **Binds:** all (E01 builds `tx`)
- **Prevents:** two requests interleaving inside a stock decrement or a state change; a transaction held open across a network call; a module function that breaks when another module calls it inside a transaction.
- **Rule:**
  - All database access uses `node:sqlite` `DatabaseSync` on the one connection.
  - Multi-statement writes go through `tx(db, fn)`.
    - At the top level it runs `BEGIN IMMEDIATE`, then `fn`, then `COMMIT`, or `ROLLBACK` on a throw.
    - Inside an open transaction (`db.isTransaction`) it uses `SAVEPOINT`, `RELEASE` and `ROLLBACK TO` instead. This lets any exported function use `tx` safely.
    - `fn` is typed so that `tsc` rejects a callback that returns a Promise.
  - Nothing inside a transaction awaits. Calls to the payment provider or the email sender happen before or after it, never inside.
- **Why:** In one process with a synchronous driver, a transaction finishes before any other request's code runs. Together with conditional updates (AD-9, AD-10, AD-13), that is the whole concurrency design for INV-4: no locks and no queue.

### AD-7 — Money is integer minor units
- **Binds:** all
- **Prevents:** float rounding in totals; two epics parsing or formatting prices differently; the currency hard-coded.
- **Rule:**
  - Every amount is an integer count of the currency's minor unit, stored in columns named `*_minor` (`INTEGER NOT NULL CHECK (… >= 0)`). In TypeScript it is a `number`, and the money module checks that it is a safe integer. Sums and products use integers only.
  - The store has one currency, one home country, one locale and one time zone. They are columns of `store_settings`, set by `npm run cli -- init`, and locked once a live-mode order exists [A-20]. Choosing them (OQ-1, A-13) changes no code, and translating the store's interface is one file per face (see Consistency conventions). Boot refuses to serve until `init` has run; the test harness runs it.
  - Checkout checks the address against the home country (INV-7).
  - All parsing of owner input and all display go through `src/lib/money.ts` (`Intl.NumberFormat` with the store's locale).
  - Prices include any tax (A-16). The provider receives the same integers.

### AD-8 — Price, stock and size live on the sellable unit
- **Binds:** E01, E02, E03, E04, E05
- **Prevents:** sizes (E05) forcing a rewrite of the shop, basket, checkout and order desk because something was keyed on the product.
- **Rule:**
  - A product has no price and no stock. It has one or more sellable units, and each unit holds its price, its stock and an optional size label. An empty label means "the product's only unit"; E05 fills it in.
  - Basket lines, order lines, availability and stock changes refer to a unit id, never a product id.
  - From E01 on, every view that shows a price shows the unit's size when it has one, and a product page lists all of the product's units.
  - A product or unit that an order refers to is never deleted. Products hide (INV-6); units retire, and E05 decides how.
  - Categories are a fixed list seeded by an E01 migration with stable slugs (A-7). Each is marked tea or teaware, and only tea gets sizes. Display names come from the face's text file.
- **Why:** The PRD names the unit as the seam. INV-5 freezes the size on every order line, so the size must exist on the unit before E02 writes its first line.

### AD-9 — Stock: soft check at checkout, one hard decrement at confirmation
- **Binds:** E01, E02, E03, E04, E05
- **Prevents:** overselling under concurrency (INV-4); E01 and E02 disagreeing on what "in stock" means; an owner's edit form erasing a sale made while it was open.
- **Rule:**
  - `stock` counts the units on hand and not yet sold, with `CHECK (stock >= 0)`.
  - "In stock" means the product is visible and the unit's `stock > 0`. One catalog function answers this question, and every face uses that function.
  - Starting checkout rejects a basket that asks for more than current stock. Nothing is reserved [A-21].
  - The only decrement happens inside the confirmation gate (AD-13), under one savepoint. For each line it runs `UPDATE … SET stock = stock - :qty WHERE id = :unit AND stock >= :qty`. If any line changes no row, the gate rolls back to the savepoint and the whole order goes to `unfillable` [A-22].
  - Owners change stock through a compare-and-set in the catalog module (E03). The form posts the count it showed, and the store runs `UPDATE … SET stock = :new WHERE id = :unit AND stock = :shown`. If no row changes, the form re-renders with the current count. Stock is written only when the owner changed that field.
  - Nothing else writes `stock`.
- **Why:** Without holds, checkout stays simple at a family shop's traffic. The only race is the few minutes a shopper spends on the payment page, and the shopper who loses it gets a visible unfillable order (a counter-metric), never a negative count.

### AD-10 — One order state machine, one transition function
- **Binds:** E02, E04, E05
- **Prevents:** a code path that sets `state` directly and skips an INV-3 or INV-4 check; E04 inventing states.
- **Rule:**
  - The order states are exactly the PRD's: `awaiting_payment`, `paid`, `shipped`, `abandoned`, `unfillable` and `refunded`, stored as TEXT with a CHECK. The allowed transitions are exactly those in the [PRD's state diagram](../prd-kettlebird-store/prd-kettlebird-store.md#shared-nouns-and-seams).
  - Only `orders.transition()` changes `state`. It runs `UPDATE … WHERE id = ? AND state IN (<allowed sources>)` and returns whether a row moved. It also appends an `order_events` row: from, to, actor (an owner id, `provider` or `system`) and time.
  - Each press of "Pay" creates a new order in `awaiting_payment` [A-23].
    - Its lines are frozen at that moment (INV-5: product name, size label, unit price, quantity), and so are its shipping charge and total.
    - It records the provider mode (test or live), and gets a random public reference rather than its row id.
    - Nothing rewrites its lines later.
- **Why:** OKR-2 reads straight off these tables (see Telemetry hooks).

### AD-11 — The basket lives in a cookie
- **Binds:** E02, E05 (E01's product page leaves room for an add-to-basket button that E02 wires up)
- **Prevents:** a basket table, shopper sessions and their cleanup; prices taken from the browser.
- **Rule:**
  - The basket is the cookie `kb_basket`: HttpOnly, SameSite=Lax, Secure on https, 30 days. It holds unit ids and quantities only.
  - Every read checks it against the catalog. Unknown, retired and hidden units drop out, and quantities are clamped to 1–99.
  - Names, prices and totals always come from the data file, both when a page renders and when checkout starts.
  - Shoppers get no other cookie.
  - The order page clears the basket once its order is `paid`.
- **Why:** PRD assumption A-8 allows the basket to live in the browser. It leaves nothing to purge, back up or race.

### AD-12 — Payment port and adapters
- **Binds:** E02, E04, E06
- **Prevents:** card data reaching the store (INV-2); provider code spread through `orders`; a provider swap that touches orders.
- **Rule:**
  - **Port.** `src/payments/port.ts` defines `PaymentProvider`. Every inbound result is a `VerifiedPayment { providerRef, outcome: 'paid' | 'open' | 'expired' | 'failed', amountMinor, currency, livemode, eventId? }`. The operations are:

    | Operation | Takes | Returns |
    |:--|:--|:--|
    | `startCheckout` | Order ref, frozen lines, total, shopper email | Provider ref, redirect URL, expiry time |
    | `verifyNotification` | Raw body and headers | `VerifiedPayment`, or a rejection |
    | `lookup` | Provider ref | `VerifiedPayment` |
    | `listPaidSince` | A time | `VerifiedPayment[]` |
    | `refund` | Provider ref | — (whether E04 calls it is OQ-9) |

  - **Choosing an adapter.** `src/app.ts` picks `fake` or `stripe` from settings, within AD-20's allow-list.
  - **Stripe adapter** [A-24]:
    - Uses Stripe Checkout's hosted page through `fetch` against the REST API: form-encoded, the API version pinned in the adapter, no SDK.
    - Each session expires after 35 minutes [A-25]; the adapter stores the expiry time that Stripe returns. `client_reference_id` carries the order ref, for people reading the Stripe dashboard only. Only immediate payment methods are allowed [A-26].
    - A declined card leaves the session open for another try, so the adapter never reports `failed`; only `expired` ends a session.
    - The key's prefix tells the store whether it is in test mode. In test mode every shop page, admin page and the health page shows a "TEST MODE — payments are not real" banner.
    - Signature check, following Stripe's manual verification scheme (E02 confirms it against Stripe's docs when wiring the adapter):
      - compute HMAC-SHA256 over `<t>.<raw body>` with the endpoint secret;
      - accept the notification if any `v1` entry matches;
      - ignore entries it does not know;
      - compare lengths before calling `timingSafeEqual`;
      - reject timestamps more than 300 s from now.
  - **Fake adapter.** For development and test only.
    - A local page, `/dev/pay/:ref`, has Pay and Fail buttons. They post a signed notification to the real webhook route.
    - The test harness can also replay, delay or fail notifications.
  - **Checkout start.** The store collects name, address and email in its own form and checks the address against the home country (INV-7). The provider receives the total, the lines, the order ref and the email, but not the address [A-27]. Starting checkout is limited to 10 per client IP per 10 minutes [A-28], because each start creates a provider session and Stripe asks integrators to limit repeated session creation.

### AD-13 — One gate confirms a payment
- **Binds:** E02, E04, E06
- **Prevents:** paid from a browser redirect (INV-3); stock decremented twice when the webhook and the return page both confirm; a cheap payment marking an expensive order paid; a verified payment silently lost.
- **Rule:**
  - **Callers.** `orders.confirmPayment(payment: VerifiedPayment)` is the only way into `paid` or `unfillable`. It is called from three places:
    1. the webhook route `/payments/webhook`, after signature verification;
    2. the order page `GET /order/:ref`, after a server-side `lookup`, never from query parameters. That page makes at most one lookup per order every 10 s, and only while the order is `awaiting_payment` and less than 24 h old.
    3. the reconciliation job (AD-15).
  - **Steps.** In one transaction, in this order:
    1. **Claim the payment.** Insert (`providerRef`, `outcome`) into `payment_events`, which is UNIQUE on that pair. A conflict means the payment was already handled, so stop without changing anything.
    2. **Find the order** by the provider ref stored when its session was created, never by `client_reference_id` or metadata. An order's provider ref is written once and never replaced.
    3. **Gate.** All of these must hold:
       - `outcome` is `paid`;
       - `amountMinor` and `currency` equal the order's frozen total and the store's currency;
       - `livemode` matches the key's mode;
       - the order is `awaiting_payment` or `abandoned`.
    4. **Apply.** Run the stock decrement under a savepoint (AD-9). On success, transition to `paid` and queue the confirmation email (AD-14). On failure, transition to `unfillable`.
  - **Outcomes other than `paid`.** These skip the gate. `expired` moves an `awaiting_payment` order to `abandoned` through `transition()`; `open` and `failed` change nothing.
  - **Unapplied payments.** A succeeded payment that fails step 2 or 3 is kept in `payment_events` as `unapplied`, with its amount and a null order if there is none, and never moves an order. The order desk (E04) and the health page list it for a refund.
  - **What `payment_events` stores.** Provider event id (if any), provider ref, outcome, amount, currency, livemode, applied or unapplied, order id (if any) and time. It never stores the provider's payload, which carries customer data (INV-9).
  - **Webhook route.** It is the only unsafe route exempt from AD-18's origin check. It accepts bodies up to 1 MiB, verifies them before parsing, and answers 2xx only after the transaction commits. A repeat gets 2xx and changes nothing.
  - **Late confirmations.** These follow the PRD: an `abandoned` order becomes `paid` if the stock is there, `unfillable` if not.
  - **After a restore.** The first reconciliation run calls `listPaidSince(<backup time>)`. Any payment the restored file does not know is recorded as unapplied.
- **Why:** Stripe retries undelivered events for up to three days and may deliver one event twice (Stripe's docs). Keying on the payment rather than the event, and never dropping a payment the store cannot apply, keeps INV-3's "one payment, at most one order" true.

```mermaid
sequenceDiagram
  participant B as Shopper browser
  participant S as Store
  participant P as Payment provider
  B->>S: POST /checkout (name, address, email)
  S->>S: soft stock check, then new order in awaiting_payment with lines frozen
  S->>P: startCheckout (ref, lines, total, email)
  P-->>S: provider ref, redirect URL, expiry
  S-->>B: 303 to the provider's page
  B->>P: card details (never to the store)
  P->>S: signed notification (webhook)
  S->>S: verify, then one transaction: claim, gate, decrement, paid or unfillable, email queued
  S-->>P: 2xx
  P-->>B: redirect to /order/:ref
  B->>S: GET /order/:ref
  S->>P: lookup, only if still awaiting_payment
  S-->>B: order status, no personal data
```

### AD-14 — Email port with a transactional outbox
- **Binds:** E02, E04 (OQ-8), E06
- **Prevents:** a confirmation lost while the email sender is down; two emails queued for one order; an email sent for an order whose transaction rolled back.
- **Rule:**
  - The transaction that moves an order to `paid` also inserts its confirmation into `email_outbox`, which is UNIQUE per order and kind. At most one is queued; delivery is at least once.
  - The dispatcher job (AD-15) sends pending rows through `EmailSender` in `src/email/port.ts` and marks them `sent`. A failed send is retried with backoff. After 10 tries [A-29] the row is marked `failed` and shown to the owners.
  - Adapters:
    - `memory` (test): tests assert on it;
    - `dev-outbox` (development): writes each message to a file under `var/outbox/` and logs the path;
    - `smtp` (production): uses `nodemailer` with `SMTP_URL` and `EMAIL_FROM`.
  - Messages are plain text [A-30].

### AD-15 — Background work runs on timers inside the process
- **Binds:** E02, E04, E06 (E01 builds the runner)
- **Prevents:** cron entries, worker processes or queues (INV-8); jobs that run twice or fail silently; tests that wait on real time.
- **Rule:**
  - `src/ops/jobs.ts` is a runner that imports no domain module. `src/app.ts` registers these jobs with it:

    | Job | Runs | Does |
    |:--|:--|:--|
    | Email dispatch | Every 30 s | Sends pending outbox rows |
    | Reconciliation | Every 5 min | For `awaiting_payment` orders past their stored expiry: runs `lookup`, then `expired` → `abandoned` and `paid` → `confirmPayment`. After a restore, runs `listPaidSince` once (AD-13). Ignores orders from the other provider mode |
    | Backup | Daily | AD-22 |
    | Timing flush | Hourly, and on shutdown | AD-23 |
    | Session cleanup | Daily | Deletes expired owner sessions |

  - Each job is idempotent, safe to run right after a restart, and never overlaps itself. It logs failures as error codes, never as adapter messages.
  - All time comes from an injected `Clock`. Tests run jobs directly with a fake clock.

### AD-16 — Exactly two owner accounts, created on the host
- **Binds:** E03, E06
- **Prevents:** a sign-up page, a third account, or a reset by email that gets around INV-1; ad-hoc password storage; sign-in exhausting the machine's memory.
- **Rule:**
  - The `owners` table has a slot column that must be 1 or 2 (CHECK and UNIQUE), so a third row cannot exist.
  - Accounts are created, and passwords reset, only from the CLI on the host: `npm run cli -- owner:set <1|2> <email>`. It asks for a password of at least 12 characters, without echo [A-31], and deletes that slot's sessions in the same transaction.
  - Passwords are hashed with `node:crypto` `scrypt`.
    - Parameters: N=2^17, r=8, p=1, `maxmem` 256 MiB, a 16-byte random salt and a 32-byte key. One hash took about 185 ms here.
    - The result is stored as one self-describing string (`scrypt$N$r$p$salt$hash`), so the cost can be raised later.
    - It is checked with `timingSafeEqual`.
  - Only one scrypt runs at a time, through an in-process semaphore with a short queue; requests beyond the queue get 429.
  - Only the test harness may lower N.
- **Why:** If accounts can only be created on the host, nobody on the internet can race to claim a store that has no owners yet.

### AD-17 — Owner sessions, and one guard over `/admin`
- **Binds:** E02 (its admin pages), E03, E04, E06
- **Prevents:** an admin page that forgets its check (INV-1); an attacker locking the owners out; sign-ins lost on every restart.
- **Rule:**
  - **The guard.** The back office is everything under `/admin`. The admin router in `src/web/admin/` wraps every route in the owner guard when the route is registered; only the exact route `/admin/sign-in` is open. The kernel refuses `/admin` routes registered from any other face, and refuses paths with encoded slashes, backslashes or empty segments. After sign-in, `next` must match `^/admin(/[a-z0-9/-]*)?$`.
  - **Sessions.** Sessions are rows in the data file. The cookie `kb_owner` (HttpOnly, SameSite=Lax, Path=/admin, Secure on https) carries a random 32-byte token, and the row stores only its SHA-256. Signing in issues a new token. A session expires after 7 days idle or 30 days in total [A-32]. Signing out deletes the row, and a "sign out everywhere" action deletes both owners' sessions.
  - **Throttling.** Sign-in attempts are throttled in memory before any hashing.
    - The throttle keys on the (email, client IP) pair with a growing delay, plus a per-IP ceiling [A-32]. It never locks an email out on its own.
    - An unknown email is hashed against a dummy value, so it costs as much as a real one.
  - **Responses.** Admin responses send `Cache-Control: no-store` and `X-Robots-Tag: noindex`. Shop pages never link to `/admin`.

### AD-18 — One rule for unsafe requests (CSRF) and request size
- **Binds:** all
- **Prevents:** cross-site form posts against the basket, checkout or back office; a different token scheme in each epic; one large request crashing the only process.
- **Rule:**
  - The kernel answers 403 to every POST, PUT, PATCH or DELETE unless `Sec-Fetch-Site` is `same-origin` or `none`. When that header is missing, `Origin` must equal `PUBLIC_ORIGIN` instead.
  - Back-office forms also carry a token stored in the owner's session row, and the admin guard checks it.
  - The webhook route (AD-13) is the only exemption, matched exactly.
  - The kernel counts body bytes as they stream in, without trusting `Content-Length`, and answers 413 past the limit:
    - URL-encoded forms: 64 KiB [A-33];
    - the webhook: 1 MiB;
    - multipart: accepted only on the photo route, after the guard and the token pass, up to the AD-21 cap plus overhead.

### AD-19 — Customer data stays in the back office
- **Binds:** E02, E04, E06
- **Prevents:** a shopper's name, address or email leaking through a status page, a URL, a log line or a stored provider payload (INV-9).
- **Rule:**
  - Name, address and email are stored only on the order and its outbox row.
  - They appear only on `/admin` pages and in the confirmation email.
  - The shop's order page, `/order/:ref`, shows the reference, lines, totals and state, nothing more. References are random, so they cannot be guessed.
  - Customer data never appears in URLs, query strings, page titles, logs or `payment_events`. Logs carry the order ref and error codes, never messages from adapters, which can repeat what they were sent.
  - Customer data leaves the store only to the payment provider (the email address) and to the email sender.
  - How long it is kept is OQ-12.

### AD-20 — The settings file holds secrets and machine settings; `APP_ENV` fails closed
- **Binds:** all
- **Prevents:** an owner-edited value stranded in a config file, which breaks INV-8's two-file restore; a secret in the data file and so in every backup; a mistyped setting that boots the store with the fake payment adapter on the internet (INV-3).
- **Rule:**
  - **The settings file.** One settings file in env format, passed as `node --env-file=<path> src/main.ts`, holds only these keys: `APP_ENV`, `HOST`, `PORT`, `PUBLIC_ORIGIN`, `TRUST_PROXY`, `DATA_FILE`, `BACKUP_DIR`, `PAYMENT_PROVIDER`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `EMAIL_TRANSPORT`, `SMTP_URL`, `EMAIL_FROM` and `LOG_LEVEL`.
  - **The data file holds everything else.** That means everything the owners edit and everything that gives the data its meaning: currency, home country, locale, time zone, shipping rule, legal texts, products and photos.
  - **`APP_ENV`.** It is required and must be exactly `development`, `test` or `production`; there is no default.
    - Dev defaults, the `/dev/*` routes, the `fake` payment adapter and the `memory` and `dev-outbox` email adapters exist only when `APP_ENV` is `development` or `test`. This is an allow-list.
    - `npm run dev` sets `development`, and the test harness sets `test`.
    - Secure cookies and the security headers turn on whenever `PUBLIC_ORIGIN` is `https:`, whatever `APP_ENV` says.
  - **Reading settings.** `src/settings.ts` is the only code that reads `process.env`. It checks every key at boot and exits naming each missing or bad one. Boot logs one line with the environment, the payment provider, the key mode and the email transport.
  - **Key and file safety.** A Stripe restricted key, limited to Checkout Sessions, Events and Refunds, is recommended over the full secret key. Boot warns when the settings file, `DATA_FILE` or `BACKUP_DIR` can be read by group or others.
  - **Keeping the key list in sync.** `settings.example.env` lists every key and changes in the same commit as `settings.ts`. An epic that adds a key adds it to both.

### AD-21 — Photos are rows in the data file [ADOPTED]
- **Binds:** E01, E03, E05
- **Prevents:** an uploads folder that the backup misses (INV-8, A-6); an image-processing dependency; slow pages from 8 MB phone photos; GPS data in published photos.
- **Rule:**
  - Photo bytes are BLOBs in `photos`, owned by `catalog`, stored with their type and SHA-256.
  - The back-office upload page always re-encodes the image in the browser before sending it [A-34]. It uses `createImageBitmap`, a canvas and `toBlob`, scales to at most 1600 px wide, and so strips the image's metadata. This is the store's only client script; upload needs JavaScript.
  - The server accepts JPEG, PNG and WebP, up to 2 MB [A-34]. It takes the type only from the file's magic bytes, and rejects JPEGs that still carry EXIF.
  - Photos are served at `/photos/<id>-<hash8>.<ext>` with:
    - `Cache-Control: public, max-age=31536000, immutable`;
    - `X-Content-Type-Options: nosniff`;
    - `Content-Security-Policy: default-src 'none'; sandbox`.
  - Replacing a photo adds a new row, so its URL changes.
  - There are no files on disk and no server-side resizing.

### AD-22 — Backups are consistent one-file copies; a restore takes two files
- **Binds:** E06 (E01 builds `backup()`; boot uses it before migrations)
- **Prevents:**
  - `cp` of the live WAL database, which gives an inconsistent copy;
  - an old `-wal` file replayed onto a restored copy;
  - a restore under a running process;
  - the whole customer list downloadable by anyone who finds an open session.
- **Rule:**
  - **Making a backup.** A backup is one SQLite file written by `node:sqlite` `backup()` (online, async, consistent) and named `kettlebird-<UTC yyyymmddThhmmss>.sqlite`. Backups are taken:
    - daily by the backup job, into `BACKUP_DIR`, keeping the newest 14 [A-35] (the rhythm is OQ-14 and A-17);
    - by boot, before pending migrations;
    - by E06's update steps, before every update (A-17);
    - on demand, with the CLI `backup <path>`, or with the back office's "Download backup". That is a POST that asks for the owner's password again and logs only the owner's slot.
  - **Restoring.** The steps are: stop the store with the supervisor (`systemctl stop`, never `kill`), run `npm run cli -- restore <file>`, then start the store. The `restore` command:
    - refuses to run while the store is running. `main.ts` holds a PID lock file, and restore also tries `BEGIN EXCLUSIVE` on the current file;
    - checks the copy with `PRAGMA integrity_check`;
    - refuses a file whose migrations are newer than the code;
    - moves `DATA_FILE`, `DATA_FILE-wal` and `DATA_FILE-shm` aside together;
    - writes the copy under a temporary name, fsyncs it, and renames it to `DATA_FILE`;
    - empties `sessions` and prints the backup time.

    `migrate` follows the same running-store rule. After a restore, reconciliation lists payments made since the backup (AD-13).
  - **Copies off the machine.** Getting copies off the machine is the host's job (E06, OQ-7, OQ-14). INV-8 allows a copy scheduled by the host. Those copies are encrypted at rest, and kept no longer than OQ-12 allows.

### AD-23 — Health page and request timing
- **Binds:** all (E01 builds the hook; E06 builds the owners' page)
- **Prevents:** OKR-3 and OKR-6 having no source of truth; a different logging style in each epic; personal or card data in logs (INV-2, INV-9).
- **Rule:**
  - `GET /health` answers `200 ok` (plain text) when `SELECT 1` succeeds, and `503` otherwise. It shows no data and needs no sign-in.
  - Every route has a timing label: `shop`, `checkout`, `admin` or `system`. The label defaults to its face. `POST /checkout` and `GET /order/:ref` use `checkout`, because they wait on the payment provider [A-36].
  - The kernel times every request, from arrival to the end of the response. It writes one JSON line to stdout: time, method, route pattern (never the raw path or query), status, milliseconds and label.
  - The kernel also counts durations per label in fixed histogram buckets, with edges at 100, 300 and 800 ms among others. The timing job writes them to `request_timings`.
  - The owners' "Store health" page (E06) shows:
    - the weekly p95 for `shop`;
    - the last backup time;
    - failed emails;
    - unfillable orders;
    - unapplied payments;
    - the key mode.
- **Why:** The owners read OKR-3 weekly and have no log tooling.

### AD-24 — HTTPS at the edge, plain HTTP behind it
- **Binds:** all
- **Prevents:** TLS code in the app; absolute URLs built from a spoofable Host header; insecure cookies in production (INV-10); two epics reading the client IP differently, so that rate limits break or lock everyone out.
- **Rule:**
  - **Behind the proxy.** The app listens on `HOST:PORT` (default `127.0.0.1:3000`) in plain HTTP, behind one TLS-terminating proxy on the same host [A-37]. That proxy also redirects HTTP to HTTPS.
  - **Client IP and Host header.**
    - `clientIp(req)` from the kernel is the only way to read the client's address. It returns the socket address, or, with `TRUST_PROXY=1`, the rightmost `X-Forwarded-For` entry, the one the single trusted proxy added.
    - In production, `TRUST_PROXY=1` is required behind the proxy. `HOST` stays on loopback unless E06 records why the host platform needs otherwise.
    - A request whose Host is not `PUBLIC_ORIGIN`'s host gets 421.
  - **Absolute URLs.** The payment return URL and links in emails come only from `PUBLIC_ORIGIN`.
  - **Security headers.** On https every response carries HSTS, `X-Content-Type-Options: nosniff` and `Referrer-Policy: same-origin`. The kernel owns the whole Content-Security-Policy: `default-src 'self'; img-src 'self' blob:; form-action 'self' <the active payment adapter's checkout origin>; base-uri 'none'; object-src 'none'; frame-ancestors 'none'`.
  - **No inline code.** There are no inline scripts or styles. A test checks the header.
  - **Why `form-action` lists the provider.** Chromium applies `form-action` to the redirect after a form post, so the provider's origin must be listed. E02 confirms this in its test-mode run.

### AD-25 — Tests: node:test, real HTTP, one gate
- **Binds:** all
- **Prevents:** a browser test stack, network calls in tests, or a story finished without proof.
- **Rule:**
  - **The gate.** A story is done only when `npm run check` passes: type-check, then all tests. It needs no browser, no network and no settings file.
  - **Tools.** Tests use `node:test` and `node:assert/strict` only.
  - **Unit tests** sit next to their code: `src/**/<name>.test.ts`.
  - **HTTP-level tests** live in `test/http/eNN-<topic>.test.ts` and call `startTestApp()` from `test/harness.ts`. It boots the real `createApp` on port 0 with:
    - `APP_ENV=test`;
    - a freshly migrated data file in a temp folder, with `init` already run;
    - the `fake` payment adapter and the `memory` email adapter;
    - a controllable clock.

    It returns a `fetch` client that keeps cookies, a form-post helper that sends `Sec-Fetch-Site: same-origin`, and handles on the outbox, the payment fake and the jobs.
  - **Isolation.** Every test gets its own app and its own file, so test files run in parallel.
  - **Invariant proofs.** Each epic proves the invariants it touches with HTTP-level tests (see [Capability map](#capability-map)).

## Consistency conventions

| Concern | Convention |
|:--|:--|
| Files and modules | kebab-case `.ts`; one folder per module, with `index.ts` as its only public entry; named exports only |
| TypeScript names | camelCase values and functions, PascalCase types; string-literal unions instead of `enum` (AD-1) |
| Tables and columns | Plural snake_case tables (`sellable_units`) and snake_case columns; foreign keys `<thing>_id`; money `*_minor`; timestamps `*_at` |
| Ids | `INTEGER PRIMARY KEY` inside the store; the order's public ref is `KB-` plus 8 random Crockford base32 characters; product pages use a unique slug |
| Time | Stored as UTC ISO-8601 text with milliseconds, taken from `Clock`; shown in the store's time zone; domain code never calls `Date.now()` or `new Date()` directly |
| Money | AD-7 |
| URL space | Shop at `/`, with `/basket`, `/checkout`, `/order/:ref` and `/legal/:page` reserved; back office under `/admin` only; system at `/health`, `/photos/…`, `/static/…`, `/payments/webhook`, and `/dev/…` (development and test only); lowercase kebab paths |
| Cookies | `kb_basket` (AD-11) and `kb_owner` (AD-17) only; no third-party scripts, fonts or trackers [A-38] |
| Forms | URL-encoded, multipart only for photo upload; validated on the server; invalid input re-renders the form with messages and status 422; success answers 303 |
| Errors | Domain functions return `{ ok: false, reason }` for expected failures and throw only for bugs; the kernel turns a throw into a 500 page and logs an error id |
| Logging | `src/lib/log.ts` writes JSON lines to stdout at levels `info`, `warn` and `error`; no `console.log` in app code; never personal data, secrets, cookies, request bodies or adapter error messages |
| Config | AD-20; only `src/settings.ts` reads `process.env` |
| Page text | Interface strings, category names included, live in one file per face (`src/web/shop/text.ts`, `src/web/admin/text.ts`), so the store's language (OQ-1) is a one-file change; owner-written text comes from the data file |
| HTML and CSS | Semantic HTML with labelled controls; one stylesheet per face in `src/web/static/`; no inline `style` or `script` (AD-24); every page usable on a phone-width screen |
| Outgoing calls | `fetch` with `AbortSignal.timeout(10_000)` [A-39]; never inside a transaction (AD-6) |
| Migrations, tests | AD-5 names, AD-25 names |

## Stack

| Name | Version | Role | Checked |
|:--|:--|:--|:--|
| Node.js | 26 LTS ("Lithium"); `engines` `>=26.1.0 <27`; production and CI run the newest 26.x (26.14.0, released 2026-11-30); developers move to the newest 26.x when convenient so `node:sqlite` behaves the same everywhere | Runtime, type stripping, `node:sqlite`, `node:test`, `node:crypto`, `fetch` | nodejs.org release index; the dev machine runs 26.1.0, where every check above passed |
| SQLite | 3.53.0, bundled in `node:sqlite` | The data file | `select sqlite_version()` on the dev machine |
| TypeScript | 7.0.2 (`tsc`, check only) | Type-check | npm `latest`; run locally with the AD-1 config |
| @types/node | 26.6.11 | Node types | npm |
| nodemailer | 10.6.2 (no dependencies of its own) | SMTP adapter, the only runtime package | npm |
| @types/nodemailer | 8.0.2 | Types for the SMTP adapter | npm; E02 checks it matches nodemailer 10, or drops it if nodemailer ships its own types (AD-2) |
| npm | 11 (bundled with Node) | Install and scripts; chosen over pnpm because it comes with Node | The dev machine runs 11.13.0 |
| Stripe Checkout | REST API, hosted page; E02 pins the API version (the current one in Stripe's docs is `2026-11-18.endive`) | Payment adapter (AD-12) | docs.stripe.com |
| TLS proxy | Caddy 2, unless the host terminates TLS; E06 pins the version | HTTPS (AD-24) | Not checked [A-37] |

`tsconfig.json`, checked with `tsc` 7.0.2:
- `target`: `esnext`
- `module` and `moduleResolution`: `nodenext`
- `strict`
- `noEmit`
- `allowImportingTsExtensions`
- `erasableSyntaxOnly`
- `verbatimModuleSyntax`
- `noUncheckedIndexedAccess`
- `types`: `["node"]`
- `skipLibCheck`

## Structural seed and operations

### Environments

| Environment | `APP_ENV` | Where | Payment | Email | Data file | Settings file |
|:--|:--|:--|:--|:--|:--|:--|
| development | `development` | Developer or agent machine | `fake` | `dev-outbox` | `var/kettlebird.dev.sqlite` | None (dev defaults) |
| test | `test` | Inside `npm test` | `fake` (harness) | `memory` | Temp file per test | None (the harness passes the settings) |
| rehearsal | `production` | The real host, before go-live (A-4) | `stripe` with test keys (banner on) | `smtp` | Production path | Production file with test keys |
| production | `production` | One host (OQ-7) | `stripe` with live keys | `smtp` | `DATA_FILE` | The owners' settings file |

There is no standing staging server [A-40].

At go-live (E06), the owners:
1. swap in the live keys;
2. delete the rehearsal's test-mode orders with a CLI command, keeping the catalog;
3. check that the health page shows the live key mode.

Reconciliation ignores orders from the other mode (AD-15), and the currency locks only once a live-mode order exists (AD-7).

### Commands

| To | Run |
|:--|:--|
| Install (once per checkout) | `npm ci` |
| Run locally | `npm run dev` → `APP_ENV=development node --watch src/main.ts` (port 3000; for another worktree, `PORT=3001 npm run dev`) |
| Set up a dev store | `npm run cli -- init`, then `npm run cli -- seed:dev` |
| Test everything | `npm test` → `node --test "src/**/*.test.ts" "test/**/*.test.ts"` |
| Test one file | `node --test test/http/e01-shop.test.ts` |
| Type-check | `npm run typecheck` → `tsc -p tsconfig.json` |
| The gate | `npm run check` → type-check, then all tests |
| CLI in dev | `npm run cli -- <command>` → `APP_ENV=development node src/cli.ts <command>`; commands: `init`, `owner:set`, `backup`, `restore`, `migrate`, `seed:dev`, plus any an epic adds |
| CLI in production | `node --env-file=<settings file> src/cli.ts <command>` |
| Install in production | `npm ci --omit=dev` |
| Start in production | `node --env-file=<settings file> src/main.ts`, under the host's supervisor (E06) |

### Operational envelope

- **Process.** One process, kept alive by the host's supervisor [A-41]. On SIGTERM it stops accepting connections, finishes in-flight requests (at most 10 s), flushes timing, stops its jobs and closes the database.
- **Load.** Sized for a family shop: tens of orders a day and a few hundred products [A-42]. One small VM (1 vCPU, 1 GB) is plenty. SQLite in WAL mode has orders of magnitude of headroom, and memory peaks only during the single scrypt hash (AD-16).
- **Latency (OKR-3).** A shop page runs a few indexed synchronous queries and renders a string. Single-digit milliseconds are expected, well inside the ≤ 300 ms Good band. Nothing labelled `shop` waits on the network, and photos are cached as immutable.
- **Recovery (OKR-4).** A restore needs:
  - the backup file and the settings file;
  - Node and the app release;
  - E06's written steps.

  To stay within the ≤ 15 min Good band on a new machine, E06 keeps DNS from being the slowest step, with a low TTL or a fixed address [A-43]. A restore loses whatever came after the last off-machine copy (OQ-14). Payments made in that gap come back as unapplied payments to refund (AD-13).
- **Uptime (OKR-6).** The supervisor restarts the process within seconds. An external check polls `/health` every 5 min (from the PRD). An update is one restart of about a second.
- **Update and rollback.**
  - Update: take a backup, fetch the release, run `npm ci --omit=dev`, and restart.
  - The default is to roll forward. Restoring the pre-update backup is safe only before the shop has taken orders on the new release. After that, a restore needs the unapplied-payments check (AD-13).
- **Cost.** No metered service sits on the `shop` path. The costs are Stripe's per-payment fees (on the owners' account), an email-sending service at confirmation volume, and one small VM. Two caps keep them bounded: email retries stop at 10 (AD-14), and starting checkout is rate-limited (AD-12).
- **Logs.** Stdout goes to the host's journal; E06 sets retention.
- **Pre-ship gates.**
  - Every story: `npm run check`.
  - E02: one end-to-end Stripe test-mode payment on the rehearsal host. It includes a replayed webhook, a return-page confirmation racing the webhook, and the CSP's `form-action` redirect.
  - Go-live (A-4): the rehearsal meets the Passable bands of OKR-3, OKR-4 (a timed restore drill) and OKR-6.

### Directory scaffold

```text
package.json            "type": "module"; scripts dev, test, typecheck, check, cli; exact versions
package-lock.json
tsconfig.json           AD-1 settings, noEmit
settings.example.env    every settings key (AD-20)
docs/run/               owners' written steps: set up, start, back up, restore, update, go live (E06)
src/
  main.ts               boot: settings → db + migrations → createApp → listen → jobs; PID lock
  cli.ts                init, owner:set, backup, restore, migrate, seed:dev
  app.ts                createApp(deps): the only composition root; registers routes and jobs (AD-4)
  settings.ts           the only reader of process.env (AD-20)
  db/                   open, pragmas, tx, migrate; migrations/NNNN-<module>-<slug>.sql
  lib/                  money, clock, ids, log
  catalog/              categories, products, sellable units, photos, availability, stock
  store/                store settings: country, currency, locale, time zone, shipping rule, legal texts
  orders/               checkout, orders, transition(), confirmPayment(), payment_events
  payments/             port.ts, fake.ts, stripe.ts
  email/                port.ts, outbox.ts, memory.ts, dev-outbox.ts, smtp.ts
  owners/               accounts, passwords, sessions
  ops/                  job runner, backup, health, request timing
  web/
    kernel/             server, router, forms, cookies, html, headers, CSRF, client IP, static, errors
    shop/               shop pages, basket, checkout pages, order page, legal pages, layout, text
    admin/              guard and admin router, sign-in, catalog, order desk, store settings, store health, layout, text
    system/             /health, /photos, /payments/webhook, /dev/* (development and test only)
    static/             shop.css, admin.css, admin-photo.js
test/
  harness.ts            startTestApp() (AD-25)
  http/                 e01-*.test.ts … e06-*.test.ts
var/                    git-ignored: dev data file, dev outbox, dev backups
```

### Core entities

```mermaid
erDiagram
  CATEGORIES ||--o{ PRODUCTS : groups
  PRODUCTS ||--|{ SELLABLE_UNITS : "sold as"
  PRODUCTS ||--o{ PHOTOS : shows
  ORDERS ||--|{ ORDER_LINES : "frozen lines"
  ORDER_LINES }o--|| SELLABLE_UNITS : "came from"
  ORDERS ||--o{ ORDER_EVENTS : "state history"
  ORDERS |o--o{ PAYMENT_EVENTS : "applied, or unapplied with no order"
  ORDERS ||--o{ EMAIL_OUTBOX : "emails"
  OWNERS ||--o{ SESSIONS : "signed in as"
  OWNERS |o--o{ ORDER_EVENTS : "acts in"
```

The diagram shows names and relationships only. `store_settings`, `request_timings` and `schema_migrations` are not linked to other tables.

## Contract index

No epic design exists yet. Every row below is planned, and the canonical path is where its owning epic puts it.

| Contract | Status | Owning epic | Canonical path |
|:--|:--|:--|:--|
| Web kernel: router with timing labels, forms, size limits, `html`/`SafeHtml`, cookies, CSRF, headers and CSP, `clientIp` | planned | E01 | `src/web/kernel/index.ts` |
| Database: open, re-entrant `tx`, migrate, migration naming | planned | E01 | `src/db/index.ts` |
| Money, clock, ids, log | planned | E01 | `src/lib/` |
| Settings keys and `APP_ENV` allow-list | planned | E01 (each epic adds its keys) | `src/settings.ts`, `settings.example.env` |
| Catalog: visible products by category, availability, unit lookup, stock compare-and-set and decrement | planned | E01 (E03 and E05 extend) | `src/catalog/index.ts` |
| Store settings: country, currency, locale, time zone, shipping rule, legal texts | planned | E01 (E02 extends) | `src/store/index.ts` |
| Shop layout, with the footer slot for legal links and the test-mode banner | planned | E01 (E02 fills it) | `src/web/shop/layout.ts` |
| Job runner | planned | E01 | `src/ops/jobs.ts` |
| Backup and restore | planned | E01 (`backup()`), E06 (CLI, job, download) | `src/ops/backup.ts`, `src/cli.ts` |
| Test harness | planned | E01 (each epic extends) | `test/harness.ts` |
| Order states, `transition()`, `confirmPayment()`, unapplied payments | planned | E02 (E04 uses) | `src/orders/index.ts` |
| `PaymentProvider` port and `VerifiedPayment` | planned | E02 | `src/payments/port.ts` |
| `EmailSender` port and outbox | planned | E02 | `src/email/port.ts` |
| Owner sessions (`sessionFor`) | planned | E03 | `src/owners/index.ts` |
| Owner guard, admin router, admin layout and navigation | planned | E03 (E02, E04, E06 add pages) | `src/web/admin/` |

## Capability map

The build order follows the PRD's A-9: E01, E03, E02, E04, E06, E05. Every AD that binds `all` (AD-1–AD-7, AD-18, AD-20, AD-23–AD-25) applies to every epic. The column below lists only the epic-specific ADs, taken from each AD's Binds line.

| Epic | Builds | Epic-specific ADs | Proves with HTTP-level tests |
|:--|:--|:--|:--|
| E01 Shop window | <ul><li>Kernel</li><li>db and migrations</li><li>Settings</li><li>lib</li><li>Catalog: read side, in-stock function, dev seed</li><li>Store settings via `init`</li><li>Shop pages and layout</li><li>`/health`</li><li>Photo serving</li><li>Request timing</li><li>Job runner</li><li>`backup()`</li><li>Test harness</li></ul> | AD-8, AD-9, AD-11 (room only), AD-15 (runner), AD-21, AD-22 (`backup()`) | <ul><li>INV-6: a hidden product is not shown</li><li>INV-4: an out-of-stock unit shows as such</li><li>INV-8: the store boots on one file</li><li>`APP_ENV` fails closed</li></ul> |
| E02 Buy online | <ul><li>Basket cookie</li><li>Checkout</li><li>Orders and the state machine</li><li>Confirmation gate and unapplied payments</li><li>Payment port with `fake` and `stripe`</li><li>Email port, outbox and adapters</li><li>Webhook</li><li>Reconciliation job</li><li>Shipping rule and legal texts: store columns plus admin pages</li></ul> | AD-8–AD-15, AD-17, AD-19 | <ul><li>INV-2</li><li>INV-3: the return page alone never pays; webhook, return page and job confirm once; a wrong amount is unapplied</li><li>INV-4: two buyers, one unit</li><li>INV-5</li><li>INV-7</li><li>INV-9</li></ul> |
| E03 Owners' catalog | <ul><li>Owner accounts and CLI</li><li>Sessions</li><li>Guard and admin router</li><li>Admin layout</li><li>Catalog editing with stock compare-and-set</li><li>Photo upload</li></ul> | AD-8, AD-9, AD-16, AD-17, AD-21 | <ul><li>INV-1: every `/admin` route without a session goes to sign-in</li><li>INV-6</li><li>A sale during an open edit form is not erased</li></ul> |
| E04 Order desk | <ul><li>Order list and detail</li><li>Mark shipped</li><li>Unfillable orders and unapplied payments</li><li>Refund handling</li></ul> | AD-8, AD-9, AD-10, AD-12 (refund), AD-13, AD-14, AD-15, AD-17, AD-19 | <ul><li>INV-1</li><li>INV-5</li><li>INV-9</li></ul> |
| E05 Sizes | <ul><li>Size labels</li><li>Units per tea</li><li>Moving existing units (OQ-13)</li><li>The size shown everywhere</li></ul> | AD-8, AD-9, AD-10, AD-11, AD-21 | <ul><li>INV-4 and INV-5 for each size</li></ul> |
| E06 Run and keep | <ul><li>Settings guide</li><li>Backup job, download and CLI restore</li><li>Store health page</li><li>Run, update, restore and go-live steps</li><li>Host and proxy setup</li></ul> | AD-12, AD-13, AD-14, AD-15, AD-16, AD-17, AD-19, AD-22 | <ul><li>INV-8: a restore from two files, with leftover WAL files</li><li>INV-10: checked in the rehearsal</li></ul> |

E02's admin pages use E03's guard, so E02 needs E03. A-9's build order already allows for this, but the PRD's E02 "Needs" line lists only E01, and the product owner should add E03. If OQ-11 moves E02 ahead of E03, E02 sets the shipping rule and legal texts through `init` until the guard exists, and does not build its own sign-in.

## Explicitly deferred decisions

| Deferred | Owner | Revisit when |
|:--|:--|:--|
| Columns, indexes and SQL for each table | Each epic's design or first story | The epic starts |
| Routes inside each face beyond the reserved URL space | Each epic | The epic starts |
| Stripe API version, events subscribed, Checkout options, and the amount field when Adaptive Pricing is on | E02 | Wiring the adapter |
| A provider other than Stripe (OQ-2) | E02 | The owners choose one: a new adapter behind AD-12's port, which stays unchanged |
| How the money goes back: the provider's API, or its dashboard plus "mark refunded" (OQ-9) | E04, with E02 | E04 refinement |
| Holding stock during payment | E02 | The first unfillable order caused by a race, or more than about 50 orders a day |
| Shipping rule shape (OQ-3, A-15) | E02 | The owners settle OQ-3 |
| Legal text storage and editing (OQ-6) | E02 | E02 refinement |
| Address fields and validation (OQ-1, INV-7) | E02 | The home country is chosen |
| HTML email and branding; a shipped email (OQ-8) | E02; E04 | The owners ask |
| A change-password page or a second sign-in factor | E03 | The owners ask, or an attack on sign-in is seen |
| Catalog edit history | E03 | The owners ask "who changed this price?" |
| Size labels, and how existing units move to sizes (OQ-13) | E05 | E05 refinement |
| Host, supervisor, TLS proxy, off-machine copy tool, DNS (OQ-7, OQ-14) | E06 | Before go-live |
| Purging old customer data, including from off-machine copies (OQ-12) | E06, with E04 | Before go-live |
| Log retention | E06 | The host is chosen |
| Visual design (there is no UX spine yet) | E01, or a UX pass | The owners want a designer's look |
| Server-side image resizing | E03 | Owners cannot use the in-browser re-encode |

## Open questions

Numbering continues the PRD's OQ-1..OQ-14.

- **OQ-15 — Unfillable as a whole:** when one line of a paid order cannot be filled, does the whole order become unfillable (this spine's default, A-22) or only that line? Owners, with E02 (next to OQ-9).
- **OQ-16 — Payment methods:** immediate methods only (cards and wallets, this spine's default, A-26), or also delayed bank methods that confirm days later and lengthen the late-confirmation path? Owners, with E02.
- **OQ-17 — Password reset:** is a reset run from the CLI on the host acceptable for two owners with no developer (A-31), or does E03 need a reset that one owner can do for the other? Owners, with E03 and E06.

## Assumptions

These were written with no owner or user present, continuing the PRD's A-1..A-18. Each line is a best guess for the owners or the architect to confirm or change. The `[A-n]` marks in the text point here.

| Id | Where | Assumption |
|:--|:--|:--|
| A-19 | Design paradigm (audit) | Two trusted owners do not need a history of catalog edits; E03 may add one |
| A-20 | AD-7 | Changing the currency or home country after the first live-mode order is a developer's job, not an owner setting |
| A-21 | AD-9 | No stock is held while a shopper pays; the rare race becomes an unfillable order |
| A-22 | AD-9 | A paid order with any line that cannot be filled becomes unfillable as a whole (OQ-15) |
| A-23 | AD-10 | Each press of "Pay" creates a new order; an earlier unpaid one is abandoned when its session expires |
| A-24 | AD-12 | Stripe Checkout (hosted page) is the payment provider until the owners settle OQ-2 |
| A-25 | AD-12 | A checkout session lasts 35 minutes, just above Stripe's 30-minute minimum |
| A-26 | AD-12 | Only immediate payment methods (cards, wallets) are offered (OQ-16) |
| A-27 | AD-12 | The payment provider does not need the shipping address |
| A-28 | AD-12 | Starting checkout is limited to 10 per client IP per 10 minutes |
| A-29 | AD-14 | An email gets 10 delivery attempts before it is marked failed |
| A-30 | AD-14 | Confirmation emails are plain text at first |
| A-31 | AD-16 | Owner passwords have at least 12 characters, and are reset only from the CLI on the host (OQ-17) |
| A-32 | AD-17 | Owner sessions last 7 days idle and 30 days in total; the sign-in throttle uses a growing delay per (email, IP) and a per-IP ceiling |
| A-33 | AD-18 | URL-encoded form bodies are capped at 64 KiB |
| A-34 | AD-21 | Re-encoding in the browser (at most 1600 px wide, 2 MB upload cap) is enough; no server-side image processing |
| A-35 | AD-22 | The daily job keeps the newest 14 backups on the host |
| A-36 | AD-23 | OKR-3 measures only pages the store controls, so routes that wait on the payment provider are labelled `checkout` |
| A-37 | AD-24, Stack | A Caddy reverse proxy on the same host terminates TLS, unless the chosen host does it (OQ-7) |
| A-38 | Consistency conventions | The owners want no third-party scripts, fonts or trackers |
| A-39 | Consistency conventions | Outgoing calls time out after 10 seconds |
| A-40 | Environments | A rehearsal on the real host stands in for a staging server |
| A-41 | Operational envelope | A small Linux VM with systemd (`Restart=always`) runs the process (OQ-7) |
| A-42 | Operational envelope | Load is tens of orders a day and a few hundred products |
| A-43 | Operational envelope | DNS is the slowest step of a restore to a new machine, so E06 keeps a low TTL or a fixed address |
