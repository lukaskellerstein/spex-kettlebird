---
id: 1
type: story
title: "Owners sign in and manage the shop's products"
parent: epic-back-office
covers: [R1, R2, R4, R5, R6]
sources: []
companions: []
after: []
refined: true
hitl: false
risk: medium
---

# Owners sign in and manage the shop's products

## Description

Two owners sign in with an emailed link and manage teas, teapots and cups: add, edit text, price and photo, set stock, hide or show. This story also scaffolds the app, the database and the test setup it needs.

## Requirements

1. **Sign-in by emailed link** (R4)
   **Given** two owner emails are configured
   **When** a configured owner asks for a link and opens it
   **Then** they are signed in to the back office
   **And** a link works once and expires after 15 minutes; asking for a link with any other email gives the same on-screen answer and sends nothing
2. **Back office closed to others** (R4)
   **Given** a visitor who is not signed in, or a session for an email not in the allowlist
   **When** they open any back-office page or call any back-office action
   **Then** they are turned away to the sign-in page, and no product or order data is returned
3. **Add and edit a product** (R1, R5, R6)
   **Given** a signed-in owner
   **When** they add a product with name, kind (green, black, oolong, herbal, or teapot/cup), text, price and a photo and save
   **Then** the product is listed with its photo, and editing text, price or kind shows the change on reopen
   **And** it has one default variant holding the price and stock
4. **Photo limits** (R1)
   **Given** an owner uploading a photo
   **When** the file is not JPEG, PNG or WebP, or is over 2 MB
   **Then** it is refused with a clear message and the product keeps its old photo
5. **Hide and show** (R1)
   **Given** a visible product
   **When** the owner hides it
   **Then** it is marked hidden in the list and stays out of every public read function; showing it reverses this
6. **Stock edits** (R2)
   **Given** a variant with 5 units and 2 held by live reservations
   **When** the owner sets stock to 1
   **Then** the edit is refused, saying 2 are held; setting 3 or more is accepted; a negative number is always refused
7. **Money is exact** (R1)
   **Given** an owner enters a price such as 12.90
   **When** it is saved
   **Then** it is stored as whole minor units and shown as 12.90 in the shop currency

## Boundaries

- Must not change: nothing is public here; no customer-facing page ships in this story.
- Out: orders (next story), sizes beyond one default variant.

## References

- parent — _bmad-output/initiative-kettlebird-store/tickets/epic-back-office/epic-back-office.md, R1, R2, R4, R5, R6
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, AD-1, AD-2, AD-4, AD-5, Consistency conventions, Stack

## Notes

- Decision: 2026-12-02 — owners' emails come from config (OWNER_EMAILS); in dev the sign-in link is logged to the console; the reservation table exists here (empty) so criterion 6 is testable.
- Check beyond criteria (medium risk): run the back office on a fresh database and sign in end to end through the real pages.
