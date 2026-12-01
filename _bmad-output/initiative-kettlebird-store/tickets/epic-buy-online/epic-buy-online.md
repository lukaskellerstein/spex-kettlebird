---
type: epic
title: Buy online
parent: initiative-kettlebird-store
covers: [R2]
sources:
  - _bmad-output/initiative-kettlebird-store/initiative-kettlebird-store.md
companions: []
after: []
refined: false
risk: high
---

# Buy online

## Description

Shoppers put products in a basket, check out as guests, pay online and get a confirmation email (PRD Epic map, E02). Of all the epics, this one is the least settled. Inception settles or carries forward the initiative's questions OQ-2, OQ-3, OQ-4, OQ-5, OQ-9, OQ-15 and OQ-16. It also settles three Source conflicts from the initiative's Notes: payment failure, the OKR-2 numerator and OKR-3 scope. It builds on A-8, A-11, A-13 to A-16 and the spine's A-21 to A-30.

## Outcome

Customers order and pay online instead of by email and phone. This moves OKR-1, OKR-2 and OKR-3.

## Done when

- A test payment makes a paid order, lowers stock and sends one email (PRD E02). The payment goes through the provider's test mode, or through the stand-in provider until OQ-2 is settled.
- HTTP-level tests prove the invariants the spine's Capability map assigns to E02:
  - INV-2;
  - INV-3: the return page alone never pays; the webhook, the return page and the job confirm a payment once; a wrong amount is unapplied;
  - INV-4: two buyers, one unit;
  - INV-5, INV-7 and INV-9.
- Checkout completion (OKR-2) can be read weekly from the store's order records. After go-live it meets the Passable band of 40% or more.

## Boundaries

- The shop listing and the product page belong to epic-shop-window; sign-in and the admin guard to epic-owners-catalog; the order desk and refunds to epic-order-desk.
- The spine's E02 pre-ship gate, a Stripe test-mode payment on the rehearsal host, is checked in epic-run-and-keep's rehearsal, because that host comes from E06 (initiative Decision).
- Handoffs:
  - this epic fills epic-shop-window's legal-link footer and banner slots;
  - it writes the failed emails, unfillable orders and unapplied payments that epic-order-desk and epic-run-and-keep show.
- Out: shipping by weight, discount codes and gift cards, customer accounts, and international shipping (initiative Boundaries).

## References

- parent — _bmad-output/initiative-kettlebird-store/initiative-kettlebird-store.md, Requirements
- parent — _bmad-output/initiative-kettlebird-store/initiative-kettlebird-store.md, Notes (OQ-2..OQ-5, OQ-9, OQ-15, OQ-16; Source conflicts)
- prd — _bmad-output/initiative-kettlebird-store/prd-kettlebird-store/prd-kettlebird-store.md, Epic map (E02 — Buy online)
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, Capability map (E02 Buy online)
