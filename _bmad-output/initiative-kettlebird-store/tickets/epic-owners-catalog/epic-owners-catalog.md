---
type: epic
title: Owners' catalog
parent: initiative-kettlebird-store
covers: [R3]
sources:
  - _bmad-output/initiative-kettlebird-store/initiative-kettlebird-store.md
companions: []
after: []
refined: false
risk: high
---

# Owners' catalog

## Description

The two owners sign in to the back office. There they add a product, change its text, price, stock and photo, and hide a product they stopped selling (PRD Epic map, E03). The epic also delivers the owner sign-in, the guard and the admin router that E02, E04 and E06 add their pages to. Inception settles the initiative's OQ-11 (before this epic starts) and OQ-17, and builds on A-7, A-19 and the spine's A-31, A-32 and A-34.

## Outcome

The owners keep the catalog true themselves, with no developer, so the shop always shows what they sell. This moves OKR-5.

## Done when

- An owner adds a tea and it shows in the shop under its kind; once the owner hides it, it is gone from the shop (PRD E03).
- HTTP-level tests prove three things (spine Capability map):
  - INV-1: every `/admin` route without a session goes to sign-in;
  - INV-6: a hidden product stays in the back office;
  - a sale made while an edit form is open is not erased.
- E03 moves OKR-5 by giving the owners the back office (PRD E03). The owners read OKR-5's sample after go-live, through E04's desk.

## Boundaries

- Showing products in the shop belongs to epic-shop-window; the order desk belongs to epic-order-desk; backup download and the store health page belong to epic-run-and-keep.
- Which epic builds the shipping-rule and legal-text pages is not settled; see the Source conflict line in the initiative's Notes.
- Out: editing the category list (A-7), a sign-up page or a third account (INV-1), and catalog edit history (A-19).

## References

- parent — _bmad-output/initiative-kettlebird-store/initiative-kettlebird-store.md, Requirements
- parent — _bmad-output/initiative-kettlebird-store/initiative-kettlebird-store.md, Notes (OQ-11, OQ-17, Source conflict: who builds the shipping-rule page)
- prd — _bmad-output/initiative-kettlebird-store/prd-kettlebird-store/prd-kettlebird-store.md, Epic map (E03 — Owners' catalog)
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, Capability map (E03 Owners' catalog)
