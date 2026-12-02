---
id: 3
type: epic
title: Sizes
parent: initiative-kettlebird-store
covers: [R3]
sources: [_bmad-output/initiative-kettlebird-store/prd-kettlebird-store/prd-kettlebird-store.md]
companions: [_bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md]
after: [epic-storefront-checkout, epic-back-office]
refined: true
risk: low
---

# Sizes

## Description

Later work, taken up once the storefront and back office run in production. Each tea is sold in 50 g, 100 g and 250 g with its own price and stock; teapots and cups have no sizes.

## Outcome

Customers pick a size and see that size's price and stock; owners manage each size; the PRD ties this to OKR-3.

## Boundaries

- Out: any size set other than 50/100/250 g, sizes for teapots and cups.
- Touch point: basket, order lines and stock — extended here, owned by epic-storefront-checkout and epic-back-office.
- Must not change: stock never below zero per size (C3).

## Requirements

- R1 (parent R3, UJ-4): A customer opens a tea, chooses 50 g, 100 g or 250 g, sees that size's price and stock, and buys it; shown by UJ-4 end to end.
- R2 (parent R3): Owners set price and stock separately for each size of a tea, and teapots and cups keep their single default variant.
- R3 (parent R3, AD-2): Basket, reservation, order line and stock track each size separately; existing teas and orders stay valid.

## Constraints

- C1 (parent C3): Stock never below zero, per size.
- C2 (parent C4): One payment still makes exactly one order.

## Done when

- A customer opens a tea, chooses a size, sees its price and stock, and buys it (UJ-4).
- Basket, order and stock track per size.

## Notes

- Decision: 2026-12-02 — headless run: each existing tea's current default variant becomes its 100 g size; owners then add 50 g and 250 g.
- Decision: 2026-12-02 — built right after the first two epics are built, not after they run in production, per the user's instruction to build all of IDEA.md (see the initiative Notes).

## References

- parent — _bmad-output/initiative-kettlebird-store/initiative-kettlebird-store.md, R3
- prd — _bmad-output/initiative-kettlebird-store/prd-kettlebird-store/prd-kettlebird-store.md, E03, UJ-4
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, AD-2
