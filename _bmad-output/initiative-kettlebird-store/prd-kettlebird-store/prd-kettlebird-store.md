---
title: "Kettlebird online store — Initiative PRD"
template: prd
label: "Initiative PRD"
version: 1.4.0
status: draft
created: "2026-12-02"
updated: "2026-12-02"
sources: [IDEA.md]
---

# Kettlebird online store — Initiative PRD

Written fast: the owners said "your pick" on open decisions, so every pick below is tagged `[ASSUMPTION]` until they confirm it.

## Table of Contents
- [Problem and users](#problem-and-users) · [OKRs](#okrs) · [Scope and non-goals](#scope-and-non-goals) · [Invariants](#invariants) · [Shared nouns and seams](#shared-nouns-and-seams) · [Journeys](#journeys) · [Epic map](#epic-map) · [Deferred decisions and risks](#deferred-decisions-and-risks)

## Problem and users
Reads: builders, architect, Sofia (slicing). Input: IDEA.md at the repo root. New product, no existing code.

Kettlebird is a two-person family tea shop. Orders arrive by email and phone and are copied by hand into a notebook. That costs the owners time, risks lost or wrong orders, and caps sales at what two people can answer. They want a simple online store.

- **Customer** — buys loose-leaf tea, teapots and cups from inside the country, as a guest.
- **Owner** (exactly two people) — keeps the catalogue and stock, sees new orders, marks them shipped. Not technical, no developer.
- **Non-users:** customers outside the country; customers who want accounts.

## OKRs
**Objective:** Orders flow from the website to shipped parcels without the notebook, and the two owners can run it themselves.

| ID | Measure | Today | Passable | Good | Excellent | Measured by / when | Epics |
|---|---|---|---|---|---|---|---|
| **OKR-1 Notebook retired** | Share of orders that arrive through the store (not email/phone) | 0% | 50% | 80% | 95% | Order source count, monthly | E01, E02 |
| **OKR-2 Checkout works** | Started checkouts that end in a paid order | n/a | 50% | 65% | 75% | Orders ÷ checkouts started, weekly | E01 |
| **OKR-3 Owners cope alone** | Owner tasks (add tea, change stock, ship order) done with no developer help | n/a | All tasks possible without code | each under 5 min | each under 2 min | Walk-through by an owner at launch, then on request | E02, E03 |

All bands are `[ASSUMPTION: my proposal; owners to react]`.
**Counter-metrics:** unpaid or duplicate orders (keeps OKR-2 honest: target zero); orders needing a correction after payment (keeps OKR-1 honest).

## Scope and non-goals
- **In now:** catalogue by kind (green, black, oolong, herbal, plus teapots and cups); basket; guest checkout; online card payment; confirmation email; domestic shipping; owner sign-in for two people; tea add/edit/hide; stock edit; order list; mark shipped.
- **Later:** sizes 50/100/250 g (E03 — enters once E01 and E02 run in production); shipping-cost refinement (when real parcel costs are known).
- **Never:** customer accounts; international shipping; marketplace or multi-seller features.
- **Release size:** E01 + E02 is a complete first release. E03 can wait. `[ASSUMPTION]`

## Invariants
- **INV-1 — Owners only:** only the two owner accounts reach the back office; the public never sees hidden teas or order data.
- **INV-2 — No card data:** card details are entered at a hosted payment provider, never stored or handled by us.
- **INV-3 — No oversell:** stock never goes below zero; an out-of-stock item cannot be bought.
- **INV-4 — Paid before counted:** an order exists as "paid" only after the provider confirms payment; each payment makes exactly one order.
- **INV-5 — Domestic only:** an order's address must be in the home country.
- **INV-6 — Two-person operation:** it runs without a developer; hosting, backups and updates are managed or need no routine work. Floor: OKR-3 Passable.
- **INV-7 — Personal data:** customer name, address, email are kept only for fulfilling the order and legal needs. `[ASSUMPTION: exact retention and legal duties to confirm, OQ-5]`

## Shared nouns and seams
| Noun | What it is | States | Held in |
|---|---|---|---|
| **Product** | A tea, teapot or cup: text, photo, price, kind | visible / hidden | Store database |
| **Kind** | Grouping: green, black, oolong, herbal, teapot, cup | — | Store database |
| **Stock** | Units available per product (per size once E03) | in stock / out | Store database |
| **Basket** | A guest's chosen items before payment | open / converted / expired | Browser + server |
| **Order** | A paid purchase with address and email | paid → shipped | Store database |
| **Owner** | One of two back-office users | active | Store database / sign-in |
| **Size** *(E03)* | 50 g / 100 g / 250 g option of a tea with its own price and stock | — | Store database |

**Seams:** (1) **Payment provider** (hosted checkout, webhook confirming payment); we own the order side, provider owns card handling. (2) **Email service** sends the order confirmation; we own the content, the service delivers. (3) **Hosting** — managed platform runs everything. Winston picks the technology; the PRD only requires INV-6.

```mermaid
flowchart LR
  C[Customer] --> S[Store]
  S -->|pay| P[Payment provider]
  P -->|confirmed| S
  S -->|confirmation| M[Email service]
  O[Owner] --> B[Back office] --> S
```

## Journeys
- **UJ-1 — Anna buys tea** (customer): arrives → browses by kind → sees stock → adds to basket → enters name, address, email → pays → gets confirmation email. *Carried by E01.*
- **UJ-2 — Owner updates the shop** (owner): signs in → adds or edits a tea, price, stock → hides a retired tea. *E02.*
- **UJ-3 — Owner ships an order** (owner): signs in → sees new orders → packs → marks shipped. *E02.*
- **UJ-4 — Anna picks a size** (customer): opens a tea → chooses 50/100/250 g → sees that size's price and stock → buys. *E03.*

## Epic map
First epic: **E01**, because nothing else has value until a customer can pay. E02 follows right behind (without it the owners cannot load teas); E01 needs tea data, so the tea-management slice of E02 may be built first. Least sure: E01's payment, since the owners know nothing about it.

### E01 — Storefront and checkout
Customers browse teas by kind, see stock, fill a basket, and pay as guests; a confirmation email follows. Check: a test customer buys a tea, receives the email, and the order appears as paid. Moves OKR-1, OKR-2. Needs product data from E02.
Saved for this epic: Photo, short text, price per tea; stock shown; ships only inside the country; no account.

### E02 — Back office
Two owners sign in, add/edit/hide teas, edit stock, list new orders and mark them shipped. Check: an owner does UJ-2 and UJ-3 without help. Moves OKR-1, OKR-3. Stand-alone; E01 reads its data.
Saved for this epic: Only the two of us can get in.

### E03 — Sizes (later)
Each tea is sold in 50 g, 100 g and 250 g with its own price and stock; teapots and cups have none. Check: UJ-4 works end to end and basket/order/stock track per size. Moves OKR-3. Needs E01 and E02 live. Kept thin until inception; designing E01/E02 data so a size can be added without rework is an architecture concern.
Saved for this epic: Three sizes exactly; teapots and cups unsized.

## Deferred decisions and risks
| ID | Decision / question | Owner · needed by |
|---|---|---|
| OQ-1 | **Shipping price:** `[ASSUMPTION: flat rate, free above a basket value]`; owners set the amounts | Owners · before E01 checkout |
| OQ-2 | **Payment methods:** `[ASSUMPTION: cards via hosted provider]`; add bank transfer? Provider choice and fees | Owners + Winston · before E01 |
| OQ-3 | **Stock rule:** `[ASSUMPTION: reduce at payment; out-of-stock blocks purchase]` | Owners · E01 |
| OQ-4 | **Hosting and tech:** managed, low-maintenance; running cost the owners accept | Winston · architecture |
| OQ-5 | **Legal:** VAT/tax display, terms, privacy and withdrawal rules for distance selling | Owners · before launch |
| OQ-6 | **Owner sign-in method** (password, magic link) and recovery if one owner is locked out | Epic inception E02 |
| OQ-7 | **Photos:** who supplies them, size limits | Owners · E02 |

**Risks:** payment integration is new to the owners — mitigation: hosted provider with a test mode, E01 first. Owners can't operate it — mitigation: INV-6 and an owner walk-through at launch. Paid-but-failed-order mismatches — mitigation: INV-4, a payment-confirmation webhook, and a daily check of provider payments against orders.
