---
title: "Kettlebird online store"
template: prd
label: "Initiative PRD"
version: 1.4.0
status: draft
created: "2026-12-01"
updated: "2026-12-01"
sources:
  - ../../../IDEA.md
  - "User constraint (2026-12-01): one small web app in TypeScript on Node, with SQLite — one process and one data file is the least two people must run and back up."
---

# Kettlebird online store

## Table of Contents

- [Problem and users](#problem-and-users) — who orders, who runs it, why the notebook goes
- [OKRs](#okrs) — what go-live must prove, three bands each
- [Scope and non-goals](#scope-and-non-goals) — in now, later, never
- [Invariants](#invariants) — INV-1..INV-10, rules every epic inherits
- [Shared nouns and seams](#shared-nouns-and-seams) — product, sellable unit, basket, order; payment and email providers
- [Journeys](#journeys) — UJ-1..UJ-5, buy, fill, curate, keep, sizes
- [Epic map](#epic-map) — E01..E06, first epic, saved details
- [Deferred decisions and risks](#deferred-decisions-and-risks) — OQ-1..OQ-14, risks to the whole
- [Assumptions](#assumptions) — A-1..A-18, best guesses for the owners to confirm

## Problem and users

**Reader.** The architect, product owner and coding agents who build the store, and the two owners who will run it. It builds on the owners' brief, [IDEA.md](../../../IDEA.md), and on the user's technology constraint (one TypeScript web app on Node, one SQLite file).

**Problem.** Kettlebird is a two-person family business that sells loose-leaf tea and a few teapots and cups. Today customers order by email or phone, and the owners write every order into a notebook. Customers cannot see what is in stock or pay online, and every order costs the owners a round of emails and hand copying. [A-1]

**What this is.** A small online store with two faces: a shop where anyone can browse teas by kind, put them in a basket and pay without an account, and a back office where only the two owners keep the catalog and fill the orders. Later, each tea sells in three sizes.

**Who it serves.**

| Who | Their job |
|:--|:--|
| Shopper (guest, in the home country) | Find a tea, see price and stock, pay, get a confirmation |
| Owner (one of two) | Keep teas, prices and stock true; see new orders; mark them shipped |
| Owner as operator | Start, back up and restore the store with no developer |

**Non-users.** Shoppers outside the home country (shipping is domestic only), wholesale buyers, and any staff beyond the two owners.

**Why the stack matters to the product.** The owners have no developer. One process and one data file is the smallest thing two people can run and back up, so ease of running is a product quality here, graded in [OKRs](#okrs), not an afterthought.

## OKRs

All bands are proposals for the owners to react to. [A-2]

**Objective 1 — Customers order and pay online instead of by email and phone.**

| Id | Key result | Today | Passable | Good | Excellent | How production measures it, and when | Epics |
|:--|:--|:--|:--|:--|:--|:--|:--|
| OKR-1 | **Online share** — orders placed in the store, out of all orders | 0% | 50% | 80% | 95% | Store order count vs. the owners' monthly tally of email/phone orders; read monthly from week 8 after go-live | E01, E02 |
| OKR-2 | **Checkout completion** — paid orders, out of checkouts started (a shopper sent on to the payment page) | n/a | 40% | 60% | 75% | Store records: orders created vs. orders paid; read weekly | E02 |
| OKR-3 | **Fast shop pages** — 95th-percentile server time for shop pages | n/a | ≤ 800 ms | ≤ 300 ms | ≤ 100 ms | Request timing in the store's own log; read weekly | E01, E02 |

**Objective 2 — Two people run the store with no developer.**

| Id | Key result | Today | Passable | Good | Excellent | How production measures it, and when | Epics |
|:--|:--|:--|:--|:--|:--|:--|:--|
| OKR-4 | **Restore time** — from "server lost" to the shop taking orders again, from the last backup | n/a | ≤ 60 min | ≤ 15 min | ≤ 5 min | A timed restore drill by an owner, following the written steps only; once before go-live, then every quarter | E06 |
| OKR-5 | **Order handling time** — owner time at the screen per order: read what to pack and where to send it, then mark it shipped (packing itself excluded) | about one round of emails per order | ≤ 3 min | ≤ 1 min | ≤ 30 s | Owners time a sample of 10 orders each month | E03, E04 |
| OKR-6 | **Uptime** — shop and checkout reachable | n/a | 99.0% | 99.5% | 99.9% | An external check of the health page every 5 min; read monthly | E06 |

**Objective 3 — Sizes raise what each order is worth (after the store works).** [A-3]

| Id | Key result | Today | Passable | Good | Excellent | How production measures it, and when | Epics |
|:--|:--|:--|:--|:--|:--|:--|:--|
| OKR-7 | **Average order value** after sizes, vs. the 8 weeks before sizes | baseline set at E05 start | no drop | +10% | +25% | Store records; read 8 weeks after sizes ship | E05 |

**Counter-metrics.**

- **Unfillable paid orders** — paid orders the owners must refund because stock ran out. Keeps OKR-1 and OKR-2 honest: target 0, any one is reviewed.
- **Owner hours per week on the store** — keeps OKR-1 honest: moving orders online must not add work. Owners' own note, monthly.
- **Order complaints by email** — wrong item, wrong address, no confirmation. Keeps OKR-5 honest: speed must not cost accuracy.

**Go-live gate.** [A-4] The first public release is held until a rehearsal on the real host meets the Passable band of OKR-3, OKR-4 and OKR-6. OKR-1, OKR-2 and OKR-5 can only be read after go-live.

## Scope and non-goals

**In now.**

- Shop: teas grouped by kind (green, black, oolong, herbal) and teaware (teapots, cups); each with photo, short text, price, and in-stock or out-of-stock.
- Basket and guest checkout: name, address, email; domestic addresses only; a shipping charge; online payment; a confirmation email.
- Back office for exactly two owners: add a product, change its text, price, stock and photo, hide it; see new orders; mark an order shipped.
- Running the store: one process, one SQLite data file, a backup that is one copy of that file, written restore steps.
- Sizes (sequenced last, after the store works): each tea in 50 g, 100 g and 250 g, each with its own price and stock; teaware has no sizes.

**Later — not in this initiative.** Each with what would bring it in.

- Shipping by weight — if one flat rate loses money on heavy teapots (see OQ-3).
- Shipped email to the customer — brought in if customers ask "where is my order" by email (see OQ-8).
- Discount codes, gift cards — if the owners run a promotion.
- Customer accounts and order history — if repeat customers ask for it.
- International shipping, other currencies — if the owners decide to ship abroad.
- Owners entering phone and email orders into the back office — if the notebook must go entirely (see OQ-10).

**Never.** This store is not and will not become:

- A marketplace or a shop for other sellers.
- A place that sees or keeps card numbers (see INV-2).
- A system that needs a developer, a second server process, or a separate database server to run.

**First release.** The first release that customers see needs E01, E02, E03, E04 and E06; E05 (sizes) follows once that release runs. Whether a smaller first release is wiser — for example the shop and payment with the catalog seeded by hand — is OQ-11. Nothing is cut here.

## Invariants

Each rule is pass or fail and binds every epic. [A-5]

- **INV-1 — Owners only:** every back-office page and action needs a signed-in owner account; there are exactly the owners' accounts, and the shop never links into the back office.
- **INV-2 — No card data:** card details are entered only at the payment provider; the store never receives, stores or logs them.
- **INV-3 — Paid means confirmed:** an order becomes paid only when the store has checked the payment provider's own confirmation, never on the shopper's browser return alone; one payment makes at most one order.
- **INV-4 — No overselling:** stock never goes below zero; the shop shows a sellable unit as in stock only while its stock is above zero; a paid order the store cannot fill becomes unfillable and is shown to the owners, never dropped.
- **INV-5 — Orders are frozen:** a placed order keeps the product name, size, unit price, quantity and shipping charge it was paid with; later edits to a product never change it.
- **INV-6 — Hidden is not deleted:** a hidden product cannot be seen, added or bought in the shop, but stays in the back office and in every past order.
- **INV-7 — Domestic only:** checkout accepts only addresses in the home country (OQ-1).
- **INV-8 — One process, one data file:** the store runs as one Node process; all store data lives in one SQLite file — photos and every value the owners edit (such as the shipping rule) included. Only secrets and machine settings (keys, passwords, port) live outside it, in one settings file the owners keep a copy of. A restore needs exactly two things: a consistent copy of the data file and that settings file. A TLS proxy or a scheduled backup copy run by the host is not a second store process. [A-6]
- **INV-9 — Customer data stays put:** a shopper's name, address and email are shown only in the back office and sent only to the payment provider and the email sender.
- **INV-10 — HTTPS only:** every shop and back-office page is served over HTTPS in production.

## Shared nouns and seams

**Shared nouns.** Every record lives in the store's SQLite file unless noted.

| Noun | What it is | Major states | Record held by |
|:--|:--|:--|:--|
| **Category** | The kind a product is grouped under: green, black, oolong, herbal, teaware | fixed list [A-7] | Store |
| **Product** | A tea, teapot or cup: name, short text, photo, category | visible, hidden | Store |
| **Sellable unit** | What has a price and a stock count. Before sizes, each product has exactly one. With sizes, a tea has three (50 g, 100 g, 250 g); teaware keeps one | in stock, out of stock | Store |
| **Stock** | Count of a sellable unit on hand | ≥ 0 (INV-4) | Store |
| **Basket** | A shopper's chosen sellable units and quantities, before paying | open, checked out | Store [A-8] |
| **Order** | A shopper's purchase: contact, address, frozen lines (INV-5), shipping charge, total | awaiting payment, paid, shipped; abandoned; unfillable, refunded | Store |
| **Payment** | Money moved for one order | started, succeeded, failed | Payment provider; store keeps its reference and outcome |
| **Shipping charge** | What an order pays for delivery, by a rule the owners set | — | Store (rule set by owners, OQ-3) |
| **Confirmation email** | The message a shopper gets once an order is paid | sent, failed | Email sender; store keeps that it was sent |
| **Owner** | One of the two back-office accounts | active | Store |

```mermaid
erDiagram
    CATEGORY ||--o{ PRODUCT : groups
    PRODUCT ||--|{ SELLABLE_UNIT : "sold as (1, or 3 sizes for tea)"
    BASKET }o--o{ SELLABLE_UNIT : holds
    ORDER ||--|{ ORDER_LINE : "frozen lines"
    ORDER_LINE }o--|| SELLABLE_UNIT : "came from"
    ORDER ||--o| PAYMENT : "paid by"
    ORDER ||--o| CONFIRMATION_EMAIL : triggers
    OWNER |o--o{ ORDER : "marks shipped"
```

The **Sellable unit** is the seam that keeps the shop and checkout from cornering sizes: price and stock live on it from the first epic, so E05 adds units, not a new model.

```mermaid
stateDiagram-v2
    [*] --> AwaitingPayment: checkout (E02)
    AwaitingPayment --> Paid: provider confirms (E02, INV-3)
    AwaitingPayment --> Abandoned: payment fails or times out (E02)
    AwaitingPayment --> Unfillable: provider confirms, stock gone (E02, INV-4)
    Abandoned --> Paid: late confirmation, stock there (E02)
    Abandoned --> Unfillable: late confirmation, stock gone (E02)
    Paid --> Shipped: owner marks shipped (E04)
    Unfillable --> Refunded: owner refunds (E04, OQ-9)
    Shipped --> [*]
    Refunded --> [*]
```

A confirmation from the provider is never ignored: if it arrives after the order was abandoned, the order becomes paid or unfillable. How the money goes back is OQ-9.

**Seams.** Systems outside this work that the store touches.

| System | What crosses | Who owns the other side |
|:--|:--|:--|
| Payment provider, hosted payment page (OQ-2) | Out: order total and lines. In: a signed confirmation that payment succeeded or failed | The provider; the owners hold the account |
| Email sender (OQ-4) | Out: one confirmation email per paid order | The sending service; the owners hold the account |
| Host machine (OQ-7) | Runs the one process; holds the data file and the settings | The owners |
| Off-machine backup place | A copy of the data file | The owners |

```mermaid
flowchart LR
    S[Shopper browser] -->|browse, basket, checkout| K[Kettlebird store<br/>one Node process]
    O[Owner browser] -->|back office| K
    K -->|total, lines| P[Payment provider]
    S -->|card details| P
    P -->|signed confirmation| K
    K -->|confirmation email| E[Email sender] --> S
    K <-->|read, write| D[(SQLite data file)]
    D -->|copy| B[Off-machine backup]
```

## Journeys

**UJ-1 — Shopper buys tea.** A shopper in the home country, on a phone or laptop, wants a tea. Gets a paid order and a confirmation email.

```mermaid
flowchart LR
    A[Browse by kind<br/>E01] --> B[Open a tea: photo,<br/>text, price, stock — E01]
    B --> C[Add to basket<br/>E02]
    C --> D[Give name, address,<br/>email — E02]
    D --> F[Pay at provider<br/>E02]
    F -->|confirmed| G[Order paid,<br/>email sent — E02]
    F -->|failed| C
```

**UJ-2 — Owner fills an order.** An owner opens the back office in the morning. Signs in (E03), sees the new paid orders (E04), packs one, and marks it shipped (E04).

**UJ-3 — Owner keeps the catalog.** An owner gets a new tea. Signs in (E03), adds it with photo, text, price and stock (E03), and sees it in the shop under its kind (E01). Later changes its stock or hides it when they stop selling it (E03).

**UJ-4 — Owner keeps the store alive.** An owner starts the store on its machine, takes a backup copy of the data file, and after a lost machine restores the store from that copy by following written steps (E06).

**UJ-5 — Shopper buys a size.** After sizes ship, a shopper picks 100 g of a tea, sees that size's price and stock, and buys it; the owner sees the size on the order and keeps each size's stock (E05, through E01–E04).

## Epic map

Six epics. The first is E01 because it lays the one-process, one-file skeleton every other epic stands on and shows a working shop soonest. The least sure is E02: the payment provider, the home country and the shipping rule are not chosen (OQ-1..OQ-3). [A-9]

### E01 — Shop window

Shoppers browse the products by kind and see each product's photo, short text, price and stock. Delivers the running skeleton: one Node process, one SQLite file, shop pages. Done when a shopper can find any visible product under its kind and see whether it is in stock. Moves OKR-1, OKR-3. Needs nothing; uses seed products until E03.

Saved for this epic:
- "People see our teas, grouped by kind: green, black, oolong, herbal. Each tea has a photo, a short text and a price, and it shows if we have it in stock."
- Teapots and cups are shown too, under teaware. [A-10]

### E02 — Buy online

Shoppers put products in a basket, check out as guests and pay online, and get a confirmation email. Done when a test payment — the provider's test mode, or a stand-in provider until OQ-2 is settled — makes a paid order, lowers stock and sends one email. Moves OKR-1, OKR-2, OKR-3. Needs products and sellable units from E01, and the owner-set shipping rule from the back office (E03).

Saved for this epic:
- "They do not need an account. They give a name, an address and an email, and they get an email that confirms the order. We ship only inside the country."
- "We do not know how online payment works, or what to charge for shipping."
- The legal pages (OQ-6) are linked from every shop page and at checkout; the owners write the text. [A-11]

### E03 — Owners' catalog

The two owners sign in to the back office and add a product, change its text, price, stock and photo, and hide a product they stopped selling. Done when an owner adds a tea and it shows in the shop, and hides it and it is gone from the shop. Moves OKR-5. Needs products from E01. Gives owner sign-in to E04.

Saved for this epic:
- "We add a tea, change its text, its price and its stock, and we hide a tea that we stopped selling."
- "Only the two of us can get in."

### E04 — Order desk

Owners see new paid orders with what to pack and where to send it, and mark an order shipped. Done when a paid order from E02 appears as new, and once marked shipped leaves the new list. Moves OKR-5. Needs paid orders from E02 and sign-in from E03.

Saved for this epic:
- "We see the new orders, and we mark an order as shipped."
- A paid order that cannot be filled (INV-4) shows here for the owners to refund. [A-12]

### E05 — Sizes

Teas sell in 50 g, 100 g and 250 g, each size with its own price and stock; teaware stays one size. Shop, basket, order and back office all show and handle the size. Done when a shopper buys 250 g of a tea and only that size's stock drops. Moves OKR-7. Needs E01–E04 running.

Saved for this epic:
- "When the store works, we want to sell each tea in three sizes: 50 g, 100 g and 250 g. Each size has its own price and its own stock. Teapots and cups have no sizes."

### E06 — Run and keep

The owners can start, configure, back up, restore and update the store with written steps and no developer. Done when an owner, using only the written steps, restores the store from a backup within OKR-4's Passable band. Moves OKR-4, OKR-6. Needs the store from E01.

Saved for this epic:
- "Whatever you build, two people must be able to run it."
- "One process and one data file is the least that two people must run and back up."

## Deferred decisions and risks

| Id | Decision or question | Settled by | Needed by |
|:--|:--|:--|:--|
| OQ-1 | **Home country** — sets currency, address form, legal pages, tax | Owners | Before go-live; E01 and E02 read country and currency from a setting, so the choice changes no code [A-13] |
| OQ-2 | **Payment provider** — which hosted payment page | Owners, with E02 | Before E02 starts if possible; else E02 builds against a stand-in provider behind the payment seam and the real one is wired in before go-live [A-14] |
| OQ-3 | **Shipping rule** — flat rate, or free above an amount (shipping by weight is Later: it would add a weight to every sellable unit) | Owners, with E02 | Before E02 starts [A-15] |
| OQ-4 | **Email sender** and the from-address | Owners, with E02 | Before go-live |
| OQ-5 | **Tax and receipts** — does each order need an invoice or tax line | Owners and their accountant | Before E02 starts: a tax line changes the order E02 builds [A-16] |
| OQ-6 | **Legal pages** — terms, privacy, returns | Owners | Before go-live |
| OQ-7 | **Host** — where the one process runs, and how it is reached on the web | Owners, with E06 | Before go-live |
| OQ-8 | **Shipped email** — does a customer get one when marked shipped | Owners, with E04 | E04 refinement |
| OQ-9 | **Stock gone at payment** — refund, or hold the order for restock | Owners, with E02 | E02 refinement |
| OQ-10 | **Phone and email orders** — do owners enter them in the back office | Owners, with E04 | E04 refinement |
| OQ-11 | **First release** — E01–E04 + E06, or something smaller | Owners | Before E03 starts |
| OQ-12 | **Keeping customer data** — how long orders keep names and addresses | Owners | Before go-live |
| OQ-13 | **Moving to sizes** — which size a tea's existing price and stock become | Owners, with E05 | E05 refinement |
| OQ-14 | **Backup rhythm** — how often a backup is taken, so how many hours of orders a restore can lose | Owners, with E06 | Before go-live [A-17] |

**Risks to the whole.**

| Risk | What is being done |
|:--|:--|
| Nobody can fix the store when it breaks | Few moving parts (INV-8), written run steps, restore drill (E06, OKR-4) |
| The data file is lost | Off-machine backup copies and a timed restore drill (E06, OKR-4) |
| A payment succeeds but the store never hears of it | Store checks the provider's confirmation (INV-3); owners can compare with the provider's dashboard [A-18] |
| Two shoppers buy the last item at once | INV-4 binds E02 and E05 |
| Confirmation emails land in spam | Choose a real sending service with a verified domain (OQ-4) |

## Assumptions

Written with no owner present. Each line is a best guess for the owners to confirm or change; the `[A-n]` marks in the text point here.

| Id | Where | Assumption |
|:--|:--|:--|
| A-1 | Problem and users | The owners feel this worst — the notebook is the bottleneck, and a lost or misread line is a lost or wrong order. |
| A-2 | OKRs | Every band below; no owner has graded them yet. |
| A-3 | OKRs | The brief asks for sizes but does not say why; order value is the proposed reason. |
| A-4 | OKRs, go-live gate | The first public release waits until a rehearsal on the real host meets the Passable band of OKR-3, OKR-4 and OKR-6. |
| A-5 | Invariants | The owners have not reviewed this list. |
| A-6 | Invariants (INV-8) | Photos are stored inside the SQLite file so the backup stays one file. |
| A-7 | Shared nouns (Category) | Owners do not edit the list of categories. |
| A-8 | Shared nouns (Basket) | The basket is held by the store; the architect may keep it in the browser instead. |
| A-9 | Epic map | Build order E01, E03, E02, E04, E06, E05; E06 is done before the first public release. |
| A-10 | Epic map (E01) | Teapots and cups are shown too, under teaware. |
| A-11 | Epic map (E02) | The legal pages (OQ-6) are linked from every shop page and at checkout; the owners write the text. |
| A-12 | Epic map (E04) | A paid order that cannot be filled (INV-4) shows on the order desk for the owners to refund. |
| A-13 | Deferred decisions (OQ-1) | Country and currency are a setting, so choosing the home country changes no code. |
| A-14 | Deferred decisions (OQ-2) | Until a provider is chosen, E02 builds against a stand-in provider behind the payment seam; the real one is wired in before go-live. |
| A-15 | Deferred decisions and risks (OQ-3) | One flat rate and an optional free-shipping threshold, both set by the owners in the back office |
| A-16 | Deferred decisions and risks (OQ-5) | Prices include any tax; no separate tax line |
| A-17 | Deferred decisions and risks (OQ-14) | At least daily, plus one before every update |
| A-18 | Risks | Owners can compare paid orders with the payment provider's dashboard to catch a confirmation the store missed. |
