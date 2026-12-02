---
type: initiative
title: Kettlebird online store
parent: none
sources: [IDEA.md, _bmad-output/initiative-kettlebird-store/prd-kettlebird-store/prd-kettlebird-store.md]
companions: [_bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md]
risk: medium
---

# Kettlebird online store

## Description

Kettlebird, a two-person family tea shop, takes orders by email and phone and copies them into a notebook. When this is done, customers buy tea, teapots and cups online as guests, and the two owners run the catalogue, stock and shipping themselves. Inputs: the owners' idea note and the Initiative PRD (draft); the architecture spine is the design companion.

## Outcome

Customers order and pay online, and two non-technical owners fulfil those orders without the notebook or a developer; success is 80% of orders arriving through the store (OKR-1 Good).

## Requirements

- R1 (E01, UJ-1): A customer can browse teas by kind, see stock, fill a basket and pay as a guest, then get a confirmation email; shown by a test purchase ending as a paid order plus email.
- R2 (E02, UJ-2, UJ-3): Two owners can sign in, add/edit/hide teas, edit stock, list new orders and mark them shipped; shown by an owner doing UJ-2 and UJ-3 unaided.
- R3 (E03, UJ-4): Later, each tea sells in 50/100/250 g with own price and stock, teapots and cups unsized; shown by UJ-4 end to end, with basket/order/stock tracked per size. Starts only once R1 and R2 run in production.

## Constraints

- C1 (INV-1): Only the two owner accounts reach the back office; the public never sees hidden teas or order data.
- C2 (INV-2): Card details are entered only at a hosted payment provider, never stored or handled by us.
- C3 (INV-3): Stock never goes below zero; an out-of-stock item cannot be bought.
- C4 (INV-4): An order is paid only after the provider confirms payment; each payment makes exactly one order.
- C5 (INV-5): An order's address must be in the home country.
- C6 (INV-6): Runs without a developer; hosting, backups and updates are managed. Floor: OKR-3 Passable.
- C7 (INV-7): Name, address and email are kept only for fulfilment and legal needs.

## Done when

- Store-order share reaches Passable 50% and trends to Good 80% (OKR-1), counted monthly from order source.
- Started checkouts ending in a paid order reach Passable 50% and trend to Good 65% (OKR-2), measured weekly.
- An owner completes add tea, change stock and ship order with no code and no developer, each under 5 minutes (OKR-3 Good), shown by a launch walk-through.
- A test purchase in test mode yields a paid order, a confirmation email and reduced stock; an abandoned payment releases its stock.
- Counter-metrics hold: zero unpaid or duplicate orders; orders needing correction after payment are tracked.

## Boundaries

- Out: customer accounts, international shipping, marketplace or multi-seller features, shipping-cost refinement (later, when real parcel costs are known).
- Touch point: payment provider — hosted checkout and confirmation webhook; owner: E01.
- Touch point: email service — order confirmation; owner: E01.
- Tracer path: owner adds a tea (E02) → customer buys it as guest (E01) → owner sees the order and marks it shipped (E02).

## References

- prd — _bmad-output/initiative-kettlebird-store/prd-kettlebird-store/prd-kettlebird-store.md, OKRs, Invariants, Epic map
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, AD-1..AD-9, Capability map
- source — IDEA.md

## Notes

- Assumption: OKR bands are the PRD author's proposal; the owners have not reacted.
- Assumption: R1 and R2 are a complete first release; R3 can wait.
- Decision: 2026-12-02 — three epics adopted from the PRD map (back office, storefront and checkout, sizes). Build order is back office first, because the storefront reads its product data; the PRD map listed the storefront first. Sofia's pick, accepted by the user.
- Decision: 2026-12-02 — headless run: the user asked for every open question to be answered with the best option and nothing asked. The decisions below are picks, not owner confirmations; the owners may overrule them.
- Decision: 2026-12-02 — build vs buy: build the custom modular monolith in the architecture spine (arch OQ-A).
- Decision: 2026-12-02 — shipping: one flat domestic rate set by owners in config (default 5.00), free above an owner-set basket value (default off) (PRD OQ-1).
- Decision: 2026-12-02 — payment: cards only through Stripe Checkout hosted page, test mode until launch; a fake provider serves local dev and tests; no bank transfer (PRD OQ-2).
- Decision: 2026-12-02 — stock: reserve at checkout start, commit at payment, per AD-4 (PRD OQ-3); hold time is the provider's minimum session expiry, 30 minutes (arch OQ-D).
- Decision: 2026-12-02 — running cost: near-zero fixed cost, pay-per-use only; managed host and managed Postgres on low tiers, vendor pair confirmed at first deploy (PRD OQ-4, arch OQ-B).
- Decision: 2026-12-02 — legal: prices shown VAT-inclusive; terms, privacy and withdrawal pages ship as marked draft text the owners must review before launch; this is not legal advice (PRD OQ-5, arch OQ-C).
- Decision: 2026-12-02 — owner sign-in: emailed magic link to an allowlist of two owner emails; either owner can always sign in; the allowlist is a hosting config edit (PRD OQ-6).
- Decision: 2026-12-02 — photos: owners upload JPEG, PNG or WebP up to 2 MB (PRD OQ-7).
- Decision: 2026-12-02 — OKR-1 baseline: owners keep counting notebook orders by hand each month; the store marks its orders as source web.
- Decision: 2026-12-02 — country and currency are not in IDEA.md: both configurable, default country DE and currency EUR.
- Decision: 2026-12-02 — sizes (R3) is built now, before production: the user's headless instruction was to build all of IDEA.md, which overrides the gate that R3 starts once R1 and R2 run in production. The change is additive, so the gate costs nothing to skip.
