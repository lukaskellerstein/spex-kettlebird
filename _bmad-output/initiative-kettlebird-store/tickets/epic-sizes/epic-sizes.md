---
type: epic
title: Sizes
parent: initiative-kettlebird-store
covers: [R5]
sources:
  - _bmad-output/initiative-kettlebird-store/initiative-kettlebird-store.md
companions: []
after: []
refined: false
risk: medium
---

# Sizes

## Description

Teas sell in 50 g, 100 g and 250 g, each size with its own price and stock, while teaware stays one size (PRD Epic map, E05). The shop, basket, order and back office all show and handle the size. Sizes come only after the first release runs. Inception settles the initiative's OQ-13 and builds on A-3.

## Outcome

Shoppers can buy a tea in the size they want, which raises what each order is worth. This moves OKR-7.

## Done when

- A shopper buys 250 g of a tea, and only that size's stock drops (PRD E05).
- HTTP-level tests prove INV-4 and INV-5 for each size (spine Capability map).
- Eight weeks after sizes ship, average order value shows no drop against the 8 weeks before them (OKR-7, Passable). The baseline is set when this epic starts.

## Boundaries

- The sellable-unit seam is built by epic-shop-window, so this epic adds units rather than a new model.
- Out: sizes for teaware.

## References

- parent — _bmad-output/initiative-kettlebird-store/initiative-kettlebird-store.md, Requirements
- parent — _bmad-output/initiative-kettlebird-store/initiative-kettlebird-store.md, Notes (OQ-13)
- prd — _bmad-output/initiative-kettlebird-store/prd-kettlebird-store/prd-kettlebird-store.md, Epic map (E05 — Sizes)
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, Capability map (E05 Sizes)
