# 004 Order Confirmation Email

Epic: kb-cgm

## Why
Customers must get an email that confirms their order, so that they know it was received.

## What
- After a paid order the customer gets a confirmation email.
- Mail goes through one interface, with a local fake that writes files, so that no real account is needed.

## Not this
- A real mail service and its account: a later change.
- Mail to us about new orders: not asked for.
- Shipped-order mail: not asked for.

## Acceptance
- A1 Mail goes through one interface, and the local fake writes each email as a file in a folder.
- A2 After a paid order an email goes to the customer's address, with the order number, the lines, the total and the address.
- A3 No email goes out after a failed payment.
- A4 If sending fails, the order stays, and the send is tried again later until it works.

## Your words
> Build the whole Kettlebird store described in IDEA.md.
> Also: `IDEA.md` lines 12-13.

## Decisions
- D1 2026-12-02 Mail is a local fake behind one interface. It writes files to a folder and sends nothing. Pick.
- D2 2026-12-02 The email is plain text in English. Pick.

## Changes
