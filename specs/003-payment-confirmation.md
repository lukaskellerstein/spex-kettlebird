# 003 Payment and confirmation

Epic: kb-a05

## Why
Customers pay online and get an email, so they know the order arrived and Kettlebird knows it is paid.

## What
- Payment goes through one interface, with a fake provider in test mode that runs offline.
- A successful payment confirms the order; a failed, cancelled or abandoned one releases the stock.
- A confirmation email is made for each paid order. A local fake mail sender saves it to a folder.

## Not this
- A real payment provider and real payment keys: not built, to be added behind the same interface.
- Real email sending: not built. The store must not open to the public until both are replaced.
- Refunds: not built.

## Acceptance
- A1 After placing an order the customer reaches a fake payment page, clearly marked as test mode, where they can pay, fail or cancel, with no network access outside the store.
- A2 The rest of the store uses payment only through one interface, so another provider can replace the fake without changing order code.
- A3 A successful payment marks the order paid once, also when the result arrives twice, and the customer sees a confirmation with the order number.
- A4 A failed or cancelled payment releases the reserved stock, says so, and keeps the basket.
- A5 An order not paid within 30 minutes expires, its stock is released, and it can no longer be paid.
- A6 Each paid order gets exactly one confirmation email to the customer, with order number, lines, shipping, total and address, saved to a local folder.
- A7 If sending the email fails, the order stays paid and the failure is logged.

## Your words
> IDEA.md, lines 11-14 and 25-26.
>
> "Online payment: no real provider and no real account. A fake payment provider in test mode that runs offline, behind one interface, so a real one can replace it later."

## Decisions
- D1 2026-12-02 Fake payment provider in test mode, offline, behind one interface (answer 6)
- D2 2026-12-02 Email is a local fake that saves each message to a folder (my pick, ok)
- D3 2026-12-02 Stock is released on failure or cancel, or after 30 minutes (my pick, ok)
- D4 2026-12-02 The 30 minutes count from placing the order; an overdue order is closed at the next request that reads stock or orders, or brings a payment result (build)
- D5 2026-12-02 A failed or cancelled order is closed for good; trying again means a new order from the kept basket (build)
- D6 2026-12-02 The basket is emptied when the paid order's page opens in the browser that ordered; for that the browser also keeps the order's secret link (build)
- D7 2026-12-02 If the payment cannot be started, the order is closed and its stock released (build)
- D8 2026-12-02 Emails are .eml files in the mail folder of the data directory, in English, from orders@kettlebird.example (build)
- D9 2026-12-02 A confirmation that fails, or is cut off by a stop of the store, is logged at most and not sent again (build)
- D10 2026-12-02 A payment reported for a closed order leaves it closed and is logged (build)

## Changes
