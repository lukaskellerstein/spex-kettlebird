---
id: 2
type: story
title: "Customers pay as guests and the order appears"
parent: epic-storefront-checkout
covers: [R2, R3, R4, R5, R9]
sources: []
companions: []
after: [1]
refined: true
hitl: false
risk: high
---

# Customers pay as guests and the order appears

## Description

A customer gives name, address and email, is sent to the provider's hosted payment page, and a paid order appears only after the provider confirms payment. Stock is held at checkout start and released if payment does not complete. Provider access sits behind an adapter with a fake used in dev and tests.

## Requirements

1. **Guest checkout starts** (R2, R9)
   **Given** a basket with in-stock items
   **When** the customer enters name, address and email and continues
   **Then** stock for every line is held for 30 minutes and they are sent to the hosted page with the amount computed by the server (items plus shipping)
   **And** no card field exists on our pages and nothing card-related is stored
2. **Paid order from confirmation only** (R4)
   **Given** a started checkout
   **When** the provider's signed confirmation arrives
   **Then** one paid order exists with source web, its lines and address, the hold becomes a sale and stock drops by the quantities
   **And** the success page only shows what is stored and never creates an order
3. **No duplicates** (R4)
   **Given** an order already created for a payment
   **When** the same confirmation arrives again
   **Then** no second order exists and stock is not reduced twice
4. **Forged confirmation** (R4)
   **Given** a confirmation with a bad signature
   **When** it is posted
   **Then** it is rejected and nothing changes
5. **Last unit** (R3)
   **Given** one unit left
   **When** two customers start checkout at the same moment
   **Then** exactly one succeeds and the other is told it is no longer available
6. **Abandoned or expired payment** (R3)
   **Given** a started checkout
   **When** the customer cancels or the 30 minutes pass without payment
   **Then** the hold is released and the stock is available again
7. **Domestic only** (R5)
   **Given** an address in another country
   **When** the customer submits it
   **Then** it is refused with a reason; a confirmation whose address is abroad is not made an order but flagged for the owners
8. **Shipping rule** (R2)
   **Given** the configured flat rate and optional free-above value
   **When** a total is computed
   **Then** shipping is added or waived by the rule and any client-supplied amount is ignored

## Boundaries

- Must not change: owner screens; payment never depends on the browser redirect.
- Out: confirmation email and the daily check (next story), sizes.

## References

- parent — _bmad-output/initiative-kettlebird-store/tickets/epic-storefront-checkout/epic-storefront-checkout.md, R2-R5, R9
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, AD-3, AD-4, AD-6

## Notes

- Check beyond criteria (high risk): run the full flow against the fake provider through the real pages, including a replayed and a forged confirmation; with real Stripe test keys the owners confirm once at deploy.
- Decision: 2026-12-02 — real Stripe keys are not available headless; the Stripe adapter is written to the documented API and covered by signature-verification tests, the fake adapter proves the flow.
