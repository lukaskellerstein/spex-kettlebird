---
id: 1
type: epic
title: Storefront and checkout
parent: initiative-kettlebird-store
covers: [R1]
sources: []
companions: []
after: [epic-back-office]
refined: false
risk: high
---

# Storefront and checkout

## Description

Customers browse teas by kind, see what is in stock, fill a basket and pay as guests; a confirmation email follows. Payment is new to the owners, so this is the riskiest epic.

## Outcome

A customer buys tea online without an account and the order appears as paid; success is OKR-2 Good (65% of started checkouts paid) and a share of OKR-1.

## Boundaries

- Out: customer accounts, international shipping, owner screens (back-office epic), sizes (sizes epic).
- Touch point: payment provider — hosted checkout and confirmation webhook; owner: this epic.
- Touch point: email service — order confirmation; owner: this epic.
- Touch point: product and stock data — read here, edited in epic-back-office.
- Must not change: card data never touches our servers (C2); an order exists as paid only after provider confirmation (C4).

## Done when

- A test customer buys a tea in test mode, receives the confirmation email, and the order appears as paid (UJ-1).
- An abandoned or failed payment releases its stock; the last unit cannot be sold twice.
- An address outside the home country is refused.
- Checkout started, paid and expired events are logged so OKR-2 can be computed weekly.

## References

- parent — _bmad-output/initiative-kettlebird-store/initiative-kettlebird-store.md, R1, C2-C5
- prd — _bmad-output/initiative-kettlebird-store/prd-kettlebird-store/prd-kettlebird-store.md, E01, UJ-1
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, AD-2, AD-3, AD-4, AD-6, AD-7, AD-8
