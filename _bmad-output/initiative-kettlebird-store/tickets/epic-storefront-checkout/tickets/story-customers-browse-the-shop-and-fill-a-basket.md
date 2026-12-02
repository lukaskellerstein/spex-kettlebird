---
id: 1
type: story
title: "Customers browse the shop and fill a basket"
parent: epic-storefront-checkout
covers: [R1, R10]
sources: []
companions: []
after: [epic-back-office]
refined: true
hitl: false
risk: low
---

# Customers browse the shop and fill a basket

## Description

A visitor browses visible products grouped by kind, sees photo, text, price and stock, and keeps a basket with no account. The basket and the shop pages are the customer-facing half of UJ-1 up to payment.

## Requirements

1. **Browse by kind** (R1)
   **Given** visible and hidden products of several kinds
   **When** a visitor opens the home page and a kind page
   **Then** they see only visible products of that kind, each with photo, name, price and in-stock or out-of-stock
2. **Hidden stays hidden** (R1)
   **Given** a hidden product
   **When** a visitor opens its page address directly
   **Then** they get not-found, never its data
3. **Product page** (R1)
   **Given** a visible product
   **When** a visitor opens it
   **Then** they see photo, text, price including VAT, and stock state; out-of-stock offers no add button
4. **Basket** (R1)
   **Given** a visitor with no account
   **When** they add products, change a quantity or remove one
   **Then** the basket lists lines and a total from stored prices, and it survives a page reload
   **And** a quantity above available stock is refused with the available number
5. **Legal footer** (R10)
   **Given** any shop page
   **When** it renders
   **Then** links to draft terms, privacy and withdrawal pages are present, each page marked as draft for owner review

## Boundaries

- Must not change: back-office behavior from the back-office epic; no payment yet.
- Out: sizes, search, accounts.

## References

- parent — _bmad-output/initiative-kettlebird-store/tickets/epic-storefront-checkout/epic-storefront-checkout.md, R1, R10
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, AD-2, AD-4
- design — none exists; layout is the builder's plain, readable choice (offered Sally, declined headless on 2026-12-02)
