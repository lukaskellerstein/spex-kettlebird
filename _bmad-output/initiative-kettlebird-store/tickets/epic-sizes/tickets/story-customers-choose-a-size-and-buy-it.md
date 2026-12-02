---
id: 2
type: story
title: "Customers choose a size and buy it"
parent: epic-sizes
covers: [R1, R3]
sources: []
companions: []
after: [1, epic-storefront-checkout]
refined: true
hitl: false
risk: medium
---

# Customers choose a size and buy it

## Description

A customer picks 50 g, 100 g or 250 g on a tea page, sees that size's price and stock, and buys it. Basket, hold, order line and stock all follow the chosen size.

## Requirements

1. **Pick a size** (R1)
   **Given** a tea with several visible sizes
   **When** a customer opens it and chooses a size
   **Then** the price and in-stock state shown are that size's
2. **Basket per size** (R3)
   **Given** the same tea in two sizes
   **When** both are added
   **Then** the basket holds two separate lines with their own prices
3. **Buy a size** (R1, R3)
   **Given** a 250 g size with stock 3
   **When** a customer buys one
   **Then** the order line names 250 g, only that size's stock drops, and the other sizes are untouched
4. **Last unit per size** (R3)
   **Given** one unit left of one size
   **When** two customers start checkout for it together
   **Then** exactly one succeeds
5. **Unsized items** (R1)
   **Given** a teapot
   **When** a customer opens and buys it
   **Then** no size choice appears and it works as before

## Boundaries

- Must not change: confirmation email and daily check keep working with size-named lines.

## References

- parent — _bmad-output/initiative-kettlebird-store/tickets/epic-sizes/epic-sizes.md, R1, R3
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, AD-2, AD-4
