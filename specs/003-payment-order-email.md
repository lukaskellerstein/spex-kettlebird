# 003 Payment and email

Epic: kb-1i4

## Why
Customers pay online and get a confirmation, so the orders no longer go into a notebook.

## What
- A payment provider behind one interface. The only one is an offline fake in test mode, with a page to pay or fail.
- A successful payment marks the order paid, once. A failed one releases the stock.
- Each paid order gets one confirmation email, written as a file into a local outbox folder, behind one mail interface.
- An order unpaid for 30 minutes expires and releases its stock; it can no longer be paid.

## Not this
- A real payment provider or account, and refunds: no spec.
- A real mail server: no spec.
- Seeing orders in the back office: 005.

## Acceptance
- A1 Placing an order leads to a fake payment page marked as test mode, which works with no network and no account
- A2 Application code reaches the provider through one interface only, so a real one can replace the fake
- A3 A successful payment marks the order paid once, also when the result is reported twice, and a payment result that did not come from the provider is refused
- A4 A failed payment marks the order failed and returns its stock once
- A5 Each paid order writes exactly one email file into the outbox, with the items, shipping, total and address; no mail server is used
- A6 An order unpaid after 30 minutes expires, returns its stock once and cannot be paid

## Your words
> Build the whole Kettlebird store described in IDEA.md.

IDEA.md lines 11-13 and 25-26.

> Online payment: no real provider and no real account. A fake payment provider in test mode that runs offline, behind one interface, so a real one can replace it later.
>
> Order email: no real mail server. Each email is written as a file into a local outbox folder.

## Decisions
- D1 2026-12-02 Offline fake payment provider in test mode behind one interface (answer: "A fake payment provider in test mode that runs offline, behind one interface")
- D2 2026-12-02 Emails are files in a local outbox folder (answer: "Each email is written as a file into a local outbox folder.")
- D3 2026-12-02 Unpaid orders release their stock after 30 minutes (my pick, ok)
- D4 2026-12-02 The basket is emptied when the order is placed, before payment (build)
- D5 2026-12-02 A payment reported after an order failed or expired changes nothing; a real provider would need a refund here (build)
- D6 2026-12-02 Expired orders are released when the store handles its next request, not by a timer (build)

## Changes
