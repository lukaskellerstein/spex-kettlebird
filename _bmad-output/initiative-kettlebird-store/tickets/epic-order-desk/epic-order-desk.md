---
type: epic
title: Order desk
parent: initiative-kettlebird-store
covers: [R4]
sources:
  - _bmad-output/initiative-kettlebird-store/initiative-kettlebird-store.md
companions: []
after: []
refined: false
risk: medium
---

# Order desk

## Description

Owners see new paid orders with what to pack and where to send it, and they mark an order shipped (PRD Epic map, E04). Unfillable paid orders and unapplied payments also show here, so the owners can refund them. Inception settles or carries forward the initiative's OQ-8, OQ-9 (how money goes back), OQ-10 and OQ-12, and builds on A-12.

## Outcome

An owner reads what to pack and where to send it, then marks the order shipped, in minutes instead of a round of emails. This moves OKR-5.

## Done when

- A paid order from E02 appears as new, and once it is marked shipped it leaves the new list (PRD E04).
- HTTP-level tests prove INV-1, INV-5 and INV-9 on the desk (spine Capability map).
- After go-live, the owners' monthly sample of 10 orders shows order handling of at most 3 minutes per order (OKR-5, Passable).

## Boundaries

- Creating orders and confirming payments belong to epic-buy-online; sign-in to epic-owners-catalog.
- Out: owners entering phone and email orders unless OQ-10 brings it in; a shipped email unless OQ-8 brings it in.

## References

- parent — _bmad-output/initiative-kettlebird-store/initiative-kettlebird-store.md, Requirements
- parent — _bmad-output/initiative-kettlebird-store/initiative-kettlebird-store.md, Notes (OQ-8, OQ-9, OQ-10, OQ-12)
- prd — _bmad-output/initiative-kettlebird-store/prd-kettlebird-store/prd-kettlebird-store.md, Epic map (E04 — Order desk)
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, Capability map (E04 Order desk)
