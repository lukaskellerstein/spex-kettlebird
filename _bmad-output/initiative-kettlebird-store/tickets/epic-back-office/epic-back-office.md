---
id: 2
type: epic
title: Back office
parent: initiative-kettlebird-store
covers: [R2]
sources: []
companions: []
after: []
refined: false
risk: medium
---

# Back office

## Description

Two owners run the shop from a private back office: they sign in, manage teas and stock, and handle new orders through to shipped. It also holds the product and stock data the storefront reads, so it is built first.

## Outcome

Two non-technical owners add, change and hide teas, edit stock, and ship orders without a developer; success is OKR-3 Good (each task under 5 minutes) and a share of OKR-1.

## Boundaries

- Out: customer accounts or sessions, checkout and payment (storefront epic), sizes (sizes epic).
- Touch point: orders — read and mark shipped here; created only by the storefront epic's payment confirmation; owner: epic-storefront-checkout.
- Must not change: only the two configured owners can sign in (C1).

## Done when

- An owner adds a tea, edits its price and stock, and hides a retired tea unaided (UJ-2).
- An owner sees new orders, packs one and marks it shipped unaided (UJ-3).
- Only the two configured owner emails can reach any back-office route.
- Product data is shaped so a size can be added later by adding rows, not columns (AD-2).

## References

- parent — _bmad-output/initiative-kettlebird-store/initiative-kettlebird-store.md, R2, C1, C6
- prd — _bmad-output/initiative-kettlebird-store/prd-kettlebird-store/prd-kettlebird-store.md, E02, UJ-2, UJ-3
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, AD-2, AD-4, AD-5
