---
id: 1
type: epic
title: Storefront and checkout
parent: initiative-kettlebird-store
covers: [R1]
sources: [_bmad-output/initiative-kettlebird-store/prd-kettlebird-store/prd-kettlebird-store.md]
companions: [_bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md]
after: [epic-back-office]
refined: true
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

## Requirements

- R1 (parent R1, UJ-1): A customer can browse visible teas, teapots and cups by kind, see each one's photo, text, price and whether it is in stock, and put items in a basket; shown by a visitor filling a basket without signing in.
- R2 (parent R1, UJ-1): A customer can check out as a guest with name, address and email and pay on the provider's hosted page; shown by a test-mode purchase.
- R3 (parent C3, AD-4): Starting checkout holds the basket's stock; payment keeps it, an abandoned or failed payment releases it, and the last unit cannot be sold twice.
- R4 (parent C4, AD-3): An order exists as paid only after the provider's signed confirmation, and one payment makes exactly one order even if the confirmation arrives twice.
- R5 (parent C5): An address outside the home country is refused at checkout and flagged if it still arrives.
- R6 (parent R1, AD-7): After the order is saved the customer gets a confirmation email; a failed send never loses the order and is retried.
- R7 (AD-8): A daily check compares the provider's completed payments with orders, repairs or reports mismatches, releases expired holds and retries unsent emails.
- R8 (OKR-1, OKR-2): Checkout started, paid and expired are logged and each order records its source as web, so both OKRs can be computed.
- R9 (parent C2): No card data is entered, sent to or stored by us.
- R10 (parent C7, initiative decision): Terms, privacy and withdrawal pages are linked from checkout as marked draft text, and prices show VAT included.

## Constraints

- C1 (parent C2): Card details only at the hosted provider.
- C2 (parent C3): Stock never below zero.
- C3 (parent C4): Paid only on verified provider confirmation; one order per payment.
- C4 (parent C5): Home-country addresses only.
- C5 (parent C7): Personal data kept only for fulfilment; never logged.
- C6 (parent C1): Hidden products and order data are never public; the server computes every amount from stored prices and the shipping rule.

## Done when

- A test customer buys a tea in test mode, receives the confirmation email, and the order appears as paid (UJ-1).
- An abandoned or failed payment releases its stock; the last unit cannot be sold twice.
- An address outside the home country is refused.
- Checkout started, paid and expired events are logged so OKR-2 can be computed weekly.

## Notes

- Decision: 2026-12-02 — headless run, picks per the initiative Notes: Stripe Checkout in test mode with a fake provider adapter for dev and tests, flat shipping default 5.00 EUR, 30-minute hold, default country DE.
- Assumption: real Stripe keys and an email vendor are supplied by the owners at first deploy; until then the fake provider and a console mail adapter run the same flow.

## References

- parent — _bmad-output/initiative-kettlebird-store/initiative-kettlebird-store.md, R1, C2-C5
- prd — _bmad-output/initiative-kettlebird-store/prd-kettlebird-store/prd-kettlebird-store.md, E01, UJ-1
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, AD-2, AD-3, AD-4, AD-6, AD-7, AD-8
