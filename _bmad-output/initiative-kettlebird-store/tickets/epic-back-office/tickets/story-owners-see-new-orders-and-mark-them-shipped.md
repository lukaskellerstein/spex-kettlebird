---
id: 2
type: story
title: "Owners see new orders and mark them shipped"
parent: epic-back-office
covers: [R3, R4]
sources: []
companions: []
after: [1]
refined: true
hitl: false
risk: low
---

# Owners see new orders and mark them shipped

## Description

A signed-in owner lists new orders, opens one to see what to pack and where to send it, and marks it shipped. This story creates the orders data the storefront will later write into.

## Requirements

1. **New orders list** (R3)
   **Given** paid orders exist
   **When** an owner opens Orders
   **Then** they see new orders first with number, date, customer name and total, and can switch to shipped orders
2. **Order detail** (R3)
   **Given** an order
   **When** the owner opens it
   **Then** they see each line (product, quantity, price), the shipping address, the email and the total
3. **Mark shipped** (R3)
   **Given** a new order
   **When** the owner marks it shipped
   **Then** it leaves the new list and shows as shipped with the date; marking it again changes nothing
4. **Orders closed to others** (R4)
   **Given** a visitor or a non-owner session
   **When** they request any order page or action
   **Then** they are turned away and no order data is returned
5. **No personal data in logs** (C4)
   **Given** the app handles order pages
   **When** logs are written
   **Then** they carry the order id only, never name, address or email

## Boundaries

- Must not change: orders are only read and marked shipped here; creating an order is the storefront epic's webhook path.
- Out: shipping notice email, order editing or cancelling.

## References

- parent — _bmad-output/initiative-kettlebird-store/tickets/epic-back-office/epic-back-office.md, R3, R4
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, AD-3, AD-5
