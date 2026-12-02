---
id: 2
type: epic
title: Back office
parent: initiative-kettlebird-store
covers: [R2]
sources: [_bmad-output/initiative-kettlebird-store/prd-kettlebird-store/prd-kettlebird-store.md]
companions: [_bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md]
after: []
refined: true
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

## Requirements

- R1 (parent R2, UJ-2): An owner can sign in with an emailed link, add a tea with kind, photo, text and price, edit them, and hide or show a tea; shown by an owner doing UJ-2 unaided.
- R2 (parent R2, UJ-2): An owner can set a product's stock; the number cannot go below the units currently held for checkouts; shown by a refused edit.
- R3 (parent R2, UJ-3): An owner can list new orders, open one to see what to pack and where to send it, and mark it shipped; shown by an owner doing UJ-3 unaided.
- R4 (parent C1): Only the two configured owner emails can reach any back-office page or action; everyone else is turned away.
- R5 (AD-2): Every product has at least one sellable variant carrying price and stock, so sizes later add rows, not columns.
- R6 (parent R2): Teapots and cups are managed like teas, with one default variant and no kinds beyond their own.

## Constraints

- C1 (parent C1): Only the two owner accounts reach the back office; hidden teas and order data stay private.
- C2 (parent C3): Stock never goes below zero.
- C3 (parent C6): Runs without a developer; owners need no code or terminal for any routine task.
- C4 (parent C7): Order name, address and email are shown only to signed-in owners and never written to logs.

## Done when

- An owner adds a tea, edits its price and stock, and hides a retired tea unaided (UJ-2).
- An owner sees new orders, packs one and marks it shipped unaided (UJ-3).
- Only the two configured owner emails can reach any back-office route.
- Product data is shaped so a size can be added later by adding rows, not columns (AD-2).

## Notes

- Decision: 2026-12-02 — headless run, picks per the initiative Notes: magic-link sign-in with a two-email allowlist; photos JPEG/PNG/WebP up to 2 MB; the orders table is created here and written by the storefront epic.
- Assumption: the first story also scaffolds the app (Next.js, Postgres through an embedded dev database, tests); versions re-verified at scaffold per the spine.

## References

- parent — _bmad-output/initiative-kettlebird-store/initiative-kettlebird-store.md, R2, C1, C6
- prd — _bmad-output/initiative-kettlebird-store/prd-kettlebird-store/prd-kettlebird-store.md, E02, UJ-2, UJ-3
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, AD-2, AD-4, AD-5
