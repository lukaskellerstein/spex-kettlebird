---
id: 3
type: epic
title: Sizes
parent: initiative-kettlebird-store
covers: [R3]
sources: []
companions: []
after: [epic-storefront-checkout, epic-back-office]
refined: false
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

## Done when

- A customer opens a tea, chooses a size, sees its price and stock, and buys it (UJ-4).
- Basket, order and stock track per size.

## References

- parent — _bmad-output/initiative-kettlebird-store/initiative-kettlebird-store.md, R3
- prd — _bmad-output/initiative-kettlebird-store/prd-kettlebird-store/prd-kettlebird-store.md, E03, UJ-4
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, AD-2
