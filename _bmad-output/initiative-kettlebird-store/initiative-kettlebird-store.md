---
type: initiative
title: Kettlebird online store
parent: none
sources:
  - IDEA.md
  - _bmad-output/initiative-kettlebird-store/prd-kettlebird-store/prd-kettlebird-store.md
  - _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md
companions:
  - _bmad-output/initiative-kettlebird-store/prd-kettlebird-store/prd-kettlebird-store.md
  - _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md
after: []
risk: high
---

# Kettlebird online store

## Description

Kettlebird, a two-person family tea business, replaces orders taken by email and phone and written into a notebook with a small online store. Guests browse teas and teaware by kind, pay online and get a confirmation. Only the two owners can use the back office, where they keep the catalog and fill orders. Later, each tea sells in three sizes. The store runs as one Node process on one SQLite file so that two people with no developer can run it and back it up. Built from the owners' brief and John's PRD, with Winston's architecture spine as the build contract. Both documents are headless drafts.

## Outcome

Customers order and pay online instead of by email and phone, and the two owners run the store with no developer (OKR-1..OKR-6); once the store works, sizes raise what each order is worth (OKR-7).

## Requirements

- R1 (E01): Shop window: a shopper browses products grouped by kind (green, black, oolong, herbal, teaware) and sees each visible product's photo, short text, price and stock state. All of this runs on the one-process, one-file skeleton. Met when a shopper finds any visible product under its kind and sees whether it is in stock.
- R2 (E02): Buy online: a shopper puts products in a basket, checks out as a guest with a name, a domestic address and an email, pays at the provider's hosted page, and gets one confirmation email. Met when a test payment (in the provider's test mode or through the stand-in) makes a paid order, lowers stock and sends one email.
- R3 (E03): Owners' catalog: the two owners sign in to the back office, add a product, change its text, price, stock and photo, and hide a product they stopped selling. Met when an owner adds a tea and it shows in the shop, then hides it and it is gone.
- R4 (E04): Order desk: owners see new paid orders with what to pack and where to send it, and mark an order shipped. Met when a paid order appears as new and leaves the new list once it is marked shipped. Unfillable paid orders show there so the owners can refund them (A-12).
- R5 (E05): Sizes: each tea sells in 50 g, 100 g and 250 g, each with its own price and stock, while teaware stays one unit. The shop, basket, order and back office all show the size. Met when a shopper buys 250 g of a tea and only that size's stock drops.
- R6 (E06): Run and keep: the owners start, configure, back up, restore and update the store from written steps, with no developer. Met when an owner, using only the written steps, restores the store from a backup within OKR-4's Passable band.

## Constraints

- C1 (INV-1): Owners only: every back-office page and action needs a signed-in owner, and only the owners' accounts exist. The shop never links into the back office.
- C2 (INV-2): No card data: card details are entered only at the payment provider. The store never receives, stores or logs them.
- C3 (INV-3): Paid means confirmed: an order becomes paid only after the store checks the provider's own confirmation, never on the browser's return alone. One payment makes at most one order.
- C4 (INV-4): No overselling: stock never goes below zero, and a unit shows as in stock only while its stock is above zero. A paid order the store cannot fill becomes unfillable and is shown to the owners.
- C5 (INV-5): Orders are frozen: a placed order keeps the product name, size, unit price, quantity and shipping charge it was paid with.
- C6 (INV-6): Hidden is not deleted: a hidden product cannot be seen, added or bought in the shop, but it stays in the back office and in every past order.
- C7 (INV-7): Domestic only: checkout accepts only addresses in the home country (OQ-1).
- C8 (INV-8): One process, one data file: the store is one Node process. All store data, photos and owner-edited values live in one SQLite file, and only secrets and machine settings live in one settings file. A restore needs exactly those two files.
- C9 (INV-9): Customer data stays put: a shopper's name, address and email are shown only in the back office, and are sent only to the payment provider and the email sender.
- C10 (INV-10): HTTPS only: every shop and back-office page is served over HTTPS in production.
- C11 (PRD sources, user constraint): one small web app in TypeScript on Node, with SQLite. The architecture spine's AD-1..AD-25 and its Consistency conventions bind every epic and story.

## Done when

- Go-live gate (A-4): before the first public release, a rehearsal on the real host meets the Passable band of OKR-3, OKR-4 and OKR-6:
  - OKR-3: p95 server time for shop pages is at most 800 ms;
  - OKR-4: an owner, following only the written steps, restores the store from the last backup in at most 60 minutes;
  - OKR-6: at least 99.0% of the 5-minute external checks of the health page succeed.
- Each invariant INV-1..INV-10 is proven by the HTTP-level tests that the spine's Capability map assigns to its epic, with INV-10 checked in the rehearsal, and `npm run check` passes.
- After go-live, the store's own records, together with the owners' tally of email and phone orders, show these results:
  - OKR-1: an online share of orders of at least 50%, read monthly from week 8;
  - OKR-2: checkout completion of at least 40%, read weekly.

  The owners' monthly sample of 10 orders shows order handling of at most 3 minutes per order (OKR-5).
- Eight weeks after sizes ship, average order value shows no drop against the 8 weeks before them (OKR-7). The baseline is set when E05 starts.
- The owners can see and review every unfillable paid order, the counter-metric whose target is 0.
- Every band above is a proposal until the owners grade it (A-2).

## Boundaries

- Out, later (PRD Scope and non-goals): shipping by weight (OQ-3), a shipped email (OQ-8), discount codes and gift cards, customer accounts and order history, international shipping and other currencies, and owners entering phone and email orders (OQ-10).
- Out, never: a marketplace; seeing or keeping card numbers; anything that needs a developer, a second server process or a separate database server.
- Touch point: payment provider's hosted page (OQ-2). The order total and lines go out, and a signed confirmation comes back. Owner: epic-buy-online; the refund is epic-order-desk's (OQ-9).
- Touch point: email sender (OQ-4). It sends one confirmation email per paid order. Owner: epic-buy-online.
- Touch point: host machine and TLS proxy (OQ-7). They run the one process and hold the data file and the settings file. Owner: epic-run-and-keep.
- Touch point: off-machine backup place (OQ-14). It receives copies of the data file. Owner: epic-run-and-keep.
- Touch point: external uptime check (OKR-6). It polls `/health` every 5 minutes. Owner: epic-run-and-keep; the `/health` endpoint itself is epic-shop-window's.
- Tracer path: a seed tea shows under its kind (E01). An owner signs in and adds a tea (E03). A shopper buys it with a test payment and gets the email (E02). An owner sees the order as new and marks it shipped (E04). In a timed drill, an owner restores the store from a backup (E06). Finally, a shopper buys 250 g of a tea (E05).

## References

- brief — IDEA.md
- prd — _bmad-output/initiative-kettlebird-store/prd-kettlebird-store/prd-kettlebird-store.md, Epic map
- prd — _bmad-output/initiative-kettlebird-store/prd-kettlebird-store/prd-kettlebird-store.md, OKRs
- prd — _bmad-output/initiative-kettlebird-store/prd-kettlebird-store/prd-kettlebird-store.md, Invariants
- prd — _bmad-output/initiative-kettlebird-store/prd-kettlebird-store/prd-kettlebird-store.md, Shared nouns and seams
- prd — _bmad-output/initiative-kettlebird-store/prd-kettlebird-store/prd-kettlebird-store.md, Deferred decisions and risks
- prd — _bmad-output/initiative-kettlebird-store/prd-kettlebird-store/prd-kettlebird-store.md, Assumptions
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, Invariants and decisions (AD-1..AD-25)
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, Capability map
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, Open questions
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, Assumptions

## Notes

- Assumption: A-1: the notebook is the owners' worst pain; a lost or misread line is a lost or wrong order.
- Assumption: A-2: every OKR band is a proposal that no owner has graded.
- Assumption: A-3: higher order value is the proposed reason for sizes; the brief gives none.
- Assumption: A-4: the first public release waits until a rehearsal on the real host meets the Passable band of OKR-3, OKR-4 and OKR-6.
- Assumption: A-5: the owners have not reviewed INV-1..INV-10.
- Assumption: A-6: photos are stored inside the SQLite file, so the backup stays one file.
- Assumption: A-7: owners do not edit the list of categories.
- Assumption: A-8: the basket may live in the browser instead of the store; the spine keeps it in a cookie (AD-11).
- Assumption: A-9: the build order is E01, E03, E02, E04, E06, E05, and E06 is done before the first public release.
- Assumption: A-10: teapots and cups are shown too, under teaware.
- Assumption: A-11: legal pages (OQ-6) are linked from every shop page and at checkout; the owners write the text.
- Assumption: A-12: a paid order that cannot be filled shows on the order desk for the owners to refund.
- Assumption: A-13: country and currency are a setting, so choosing the home country changes no code.
- Assumption: A-14: until a provider is chosen, E02 builds against a stand-in provider behind the payment seam; the real one is wired in before go-live.
- Assumption: A-15: shipping is one flat rate with an optional free-shipping threshold, both set by the owners in the back office.
- Assumption: A-16: prices include any tax; there is no separate tax line.
- Assumption: A-17: a backup is taken at least daily, plus one before every update.
- Assumption: A-18: owners can compare paid orders with the payment provider's dashboard to catch a confirmation the store missed.
- Assumption: A-19..A-43: the spine's architecture guesses (lifetimes, limits, Stripe until OQ-2, Caddy, systemd, load). Each epic's inception names the ones it builds on.
- Open question: OQ-1: Home country. It sets the currency, address form, legal pages, tax and interface language. Owners decide before go-live; E01 and E02 read it from a setting (A-13).
- Open question: OQ-2: Payment provider, meaning which hosted payment page. Owners decide with E02, before E02 starts if possible; until then E02 uses a stand-in until go-live (A-14).
- Open question: OQ-3: Shipping rule: a flat rate, or free above an amount? Owners decide with E02, before E02 starts (A-15).
- Open question: OQ-4: Email sender and the from-address. Owners decide with E02, before go-live.
- Open question: OQ-5: Tax and receipts: does each order need an invoice or a tax line? Owners and their accountant decide before E02 starts (A-16).
- Open question: OQ-6: Legal pages: terms, privacy, returns. Owners decide before go-live.
- Open question: OQ-7: Host: where the one process runs and how it is reached on the web. Owners decide with E06, before go-live.
- Open question: OQ-8: Shipped email: does a customer get one when an order is marked shipped? Owners decide with E04, at E04 refinement.
- Open question: OQ-9: Stock gone at payment: refund, or hold the order for restock? Owners decide with E02, at E02 refinement.
- Open question: OQ-10: Phone and email orders: do owners enter them in the back office? Owners decide with E04, at E04 refinement.
- Open question: OQ-11: First release: E01–E04 plus E06, or something smaller? Owners decide before E03 starts.
- Open question: OQ-12: Keeping customer data: how long do orders keep names and addresses? Owners decide before go-live.
- Open question: OQ-13: Moving to sizes: which size do a tea's existing price and stock become? Owners decide with E05, at E05 refinement.
- Open question: OQ-14: Backup rhythm: how many hours of orders may a restore lose? Owners decide with E06, before go-live (A-17).
- Open question: OQ-15: when one line of a paid order cannot be filled, is the whole order unfillable, or only that line (spine default A-22)? Owners decide with E02.
- Open question: OQ-16: Payment methods: immediate methods only (spine default A-26), or delayed bank methods as well? Owners decide with E02.
- Open question: OQ-17: Password reset: from the CLI on the host only (A-31), or can one owner reset the other's? Owners decide with E03 and E06.
- Open question: (raised at slicing) Readout of OKR-1, OKR-2 and the OKR-7 baseline. The PRD and the spine read these from order records, but the owners have no SQL or log tooling, and AD-23's health page shows none of them. Which epic gives the owners that readout: E04, E06, or a CLI report? Owners decide with John and Winston, at E02 or E04 inception.
- Source conflict: payment failure. In the PRD (Shared nouns and seams, order state diagram), an awaiting-payment order goes to abandoned when "payment fails or times out", and UJ-1 sends a failed payment back to the basket. The spine (AD-12, AD-13) leaves the order awaiting payment on a `failed` outcome, because Stripe reports none and a declined card keeps the session open; it abandons the order only on expiry. To settle at E02 refinement (owners, with John and Winston).
- Source conflict: how OKR-2 counts. Both halves of the ratio differ:
  - numerator: the PRD counts paid orders, while the spine's Telemetry hooks count `paid` or `unfillable` as completed;
  - denominator: the PRD counts orders created, while the spine counts orders that hold a provider ref, and under A-23 each press of "Pay" creates a new order.

  To settle at E02 refinement.
- Source conflict: INV-6 at payment. INV-6 says a hidden product cannot be bought. The AD-13 gate checks stock and amount but not visibility, so a product hidden while a shopper is on the payment page is still bought. To settle at E02 inception.
- Source conflict: INV-9 and backups. INV-9 and AD-19 send customer data only to the payment provider and the email sender. But the PRD's own off-machine backup seam, and AD-22's off-machine copies and "Download backup", carry names, addresses and emails elsewhere. The owners decide whether backups are an accepted exception, together with OQ-12.
- Source conflict: OKR-3 scope. The PRD measures "shop pages" (E01, E02). The spine (AD-23, A-36) labels `POST /checkout` and `GET /order/:ref` as `checkout`, which keeps them out of the shop p95. To settle before E02 starts. E01 is unaffected, because all of its pages are `shop`.
- Source conflict: who builds the shipping-rule page. The PRD's E02 needs "the owner-set shipping rule from the back office (E03)". The spine's Capability map has E02 build the shipping-rule and legal-text admin pages on E03's guard. To settle at E02 or E03 inception. Both sources agree that E02 waits on E03. The spine's remark that the PRD's E02 "Needs" line omits E03 is stale, because PRD 1.4.0 names E03.
- Decision: 2026-12-01, on the requester's instruction (headless): the draft PRD (1.4.0) and the draft spine (1.0.0) are adopted as sources and companions. Both are `status: draft`, and every A-n and OQ-n above stays open until the owners review them.
- Decision: 2026-12-01: the epics are E01–E06, taken verbatim from the PRD's Epic map. `tickets.toml` lists them in the PRD's build order (A-9): E01, E03, E02, E04, E06, E05. Each epic's ticket id equals its E-number.
- Decision: 2026-12-01 (slicing mechanics): E06 waits on E01, E02, E03 and E04, although the PRD's E06 needs only E01.
  - The spine puts E06's store health page and "Download backup" behind E03's guard.
  - That page shows E02's failed emails, unfillable orders and unapplied payments, and post-restore reconciliation is E02's job.
  - E06's rehearsal runs the whole first release, which includes E04.
- Decision: 2026-12-01 (slicing mechanics): two spine assignments are placed so the order works:
  - Purging old customer data (OQ-12) is E06's, with E04, as in the spine's Explicitly deferred decisions.
  - The spine's E02 pre-ship gate, one end-to-end Stripe test-mode payment on the rehearsal host, is checked in E06's rehearsal, because that host comes from E06 and E06 comes after E02.
- Decision: 2026-12-01 (slicing mechanics): E05 waits on E04, for the store running E01–E04, and on E06. The PRD's "First release" says sizes follow once the release runs, and OKR-7 needs 8 weeks of orders before sizes.
- Decision: 2026-12-01: each OKR has an owning epic:
  - OKR-1: E02's order records, plus the owners' tally;
  - OKR-2: E02;
  - OKR-3: E01's timing records, read weekly on E06's health page;
  - OKR-4: E06's restore drill;
  - OKR-5: E03 and E04, timed by the owners;
  - OKR-6: E01's `/health`, polled by E06's external check;
  - OKR-7: E05;
  - unfillable orders: written by E02, shown by E04 and E06.
- Parked: OKR-5, and the counter-metrics "owner hours per week" and "order complaints by email", are measured by the owners by hand, and no epic builds instrumentation for them. OKR-1's denominator, the email and phone orders, is the owners' monthly tally (PRD OKRs). The owners know this from the PRD.
