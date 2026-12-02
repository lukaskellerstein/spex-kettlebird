# 002 Basket and checkout

Epic: kb-b2b

## Why
Customers should order without writing an email or phoning, and without an account.

## What
- A basket where a customer adds, changes and removes items; no account.
- Checkout asks for name, email and a Czech address (street, city, 5-digit postcode).
- The total is the items plus one flat 99 CZK shipping charge, computed by the server.
- Placing an order saves it as awaiting payment, with the prices at that moment, and reserves the stock.
- Draft privacy, terms and returns pages, clearly marked as not checked.

## Not this
- Paying and the confirmation email: 003.
- Releasing stock of unpaid orders: 003.
- Customer accounts and shipping abroad: no spec.
- Choosing a size: 006.

## Acceptance
- A1 A customer can add, change and remove basket items without an account, and the basket survives a page reload
- A2 A sold-out or hidden product cannot be ordered, and no order takes more than the stock
- A3 Checkout requires name, a valid email, street, city and a 5-digit postcode; the address is in Czechia only
- A4 The total is the item prices plus 99 CZK once per order, computed by the server from its own prices
- A5 A placed order is saved as awaiting payment with its lines and prices, and stock goes down by the ordered amounts
- A6 Privacy, terms and returns pages are linked from the store and marked as unchecked drafts

## Your words
> Build the whole Kettlebird store described in IDEA.md.

IDEA.md lines 11-13.

> Country: Czechia. Currency: Czech koruna, CZK.
>
> Shipping: one flat charge of 99 CZK per order.

## Decisions
- D1 2026-12-02 One flat 99 CZK shipping charge per order, with no free-shipping threshold (answer: "Shipping: one flat charge of 99 CZK per order.")
- D2 2026-12-02 Czech addresses only, with a 5-digit postcode (my pick, ok)
- D3 2026-12-02 Stock is reserved when the order is placed (my pick, ok)
- D4 2026-12-02 Draft legal pages, marked unchecked; someone qualified must review them before real sales (my pick, ok)
- D5 2026-12-02 The basket is kept in the browser; one line holds at most 99 pieces (build)

## Changes
