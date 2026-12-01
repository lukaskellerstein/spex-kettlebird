---
type: epic
title: Run and keep
parent: initiative-kettlebird-store
covers: [R6]
sources:
  - _bmad-output/initiative-kettlebird-store/initiative-kettlebird-store.md
companions: []
after: []
refined: false
risk: high
---

# Run and keep

## Description

The owners can start, configure, back up, restore and update the store with written steps and no developer (PRD Epic map, E06). The epic holds the backup job, Download backup, the CLI restore, the owners' store health page, and the host and proxy setup. It must be done before the first public release (A-9). Inception settles or carries forward the initiative's OQ-7, OQ-12, OQ-14 and OQ-17, and builds on A-4, A-17 and the spine's A-35, A-37 and A-40 to A-43.

## Outcome

Two people with no developer keep the store running and can bring it back after a lost machine. This moves OKR-4 and OKR-6.

## Done when

- Using only the written steps, an owner restores the store from a backup within OKR-4's Passable band of at most 60 minutes (PRD E06).
- HTTP-level tests prove INV-8: a restore from two files works even with leftover WAL files. INV-10 is checked in the rehearsal (spine Capability map).
- The rehearsal on the real host runs the whole first release and meets the go-live gate: the Passable band of OKR-3, OKR-4 and OKR-6 (A-4). It includes the spine's E02 pre-ship gate: one end-to-end Stripe test-mode payment, with a replayed webhook, a return-page confirmation racing the webhook, and the CSP's `form-action` redirect.
- An external check polls `/health` every 5 minutes, so uptime (OKR-6) can be read monthly.

## Boundaries

- `/health` itself, request timing and `backup()` belong to epic-shop-window; E06 reads and schedules them.
- Handoffs:
  - the failed emails, unfillable orders, unapplied payments and post-restore reconciliation come from epic-buy-online;
  - the guard and the admin router come from epic-owners-catalog;
  - purging old customer data (OQ-12) is this epic's, with epic-order-desk.
- Out: a standing staging server (A-40), and a second process or database server (initiative Boundaries).

## References

- parent — _bmad-output/initiative-kettlebird-store/initiative-kettlebird-store.md, Requirements
- parent — _bmad-output/initiative-kettlebird-store/initiative-kettlebird-store.md, Notes (OQ-7, OQ-12, OQ-14, OQ-17)
- prd — _bmad-output/initiative-kettlebird-store/prd-kettlebird-store/prd-kettlebird-store.md, Epic map (E06 — Run and keep)
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, Capability map (E06 Run and keep)
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, Structural seed and operations
