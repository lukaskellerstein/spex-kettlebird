---
id: 1
type: story
title: "Owners sell each tea in three sizes"
parent: epic-sizes
covers: [R2, R3]
sources: []
companions: []
after: [epic-back-office]
refined: true
hitl: false
risk: medium
---

# Owners sell each tea in three sizes

## Description

Owners give each tea up to three sizes (50 g, 100 g, 250 g), each with its own price and stock. Existing teas keep working: the current default variant becomes the 100 g size.

## Requirements

1. **Migrate existing teas** (R3)
   **Given** teas with one default variant and past orders
   **When** the change is applied
   **Then** each tea's variant is its 100 g size with price and stock kept, and past orders still display
2. **Manage sizes** (R2)
   **Given** a tea
   **When** the owner adds a 50 g or 250 g size with its own price and stock
   **Then** each size shows its own values and editing one leaves the others unchanged
3. **Stock rule per size** (R3)
   **Given** a size with live holds
   **When** the owner sets its stock below the held units or below zero
   **Then** the edit is refused
4. **Teapots and cups** (R2)
   **Given** a teapot or cup
   **When** the owner edits it
   **Then** no size choice is offered and its single variant works as before
5. **Hide a size** (R2)
   **Given** a size the owner stops selling
   **When** they hide it
   **Then** it leaves public reads while the other sizes stay

## Boundaries

- Must not change: checkout and orders of unsized items.
- Out: other sizes than 50, 100, 250 g.

## References

- parent — _bmad-output/initiative-kettlebird-store/tickets/epic-sizes/epic-sizes.md, R2, R3
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, AD-2
