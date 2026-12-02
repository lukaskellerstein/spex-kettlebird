# 005 Back Office Orders

Epic: kb-4ca

## Why
We must see the new orders and mark an order as shipped, instead of reading a notebook.

## What
- A list of orders, new ones first, behind the sign-in.
- An order page with all its data.
- A button that marks an order as shipped.

## Not this
- Cancel, refund and edit of an order: not asked for.
- A mail on shipping: not asked for.
- Print of address labels: not asked for.

## Acceptance
- A1 A signed-in person sees a list of orders, newest first, with number, date, name, total and status.
- A2 A signed-in person sees one order with its lines, address, email and total.
- A3 A signed-in person marks an order as shipped; the status and the date change, and a second click changes nothing.
- A4 The list can be filtered to new orders or shipped orders.
- A5 The orders pages are locked like all the back office.

## Your words
> Build the whole Kettlebird store described in IDEA.md.
> Also: `IDEA.md` lines 15-17.

## Decisions
- D1 2026-12-02 Statuses are only new and shipped. Pick.

## Changes
