# 003 Basket and Checkout

Epic: kb-1vz

## Why
Customers must put teas in a basket and pay online without an account, so that we stop writing orders in a notebook.

## What
- A basket that works without an account.
- A checkout with name, address and email, shipping inside Czechia only, and a payment step.
- An order is saved when the payment works, and the stock goes down.

## Not this
- The confirmation email: spec 004.
- Seeing and shipping orders: spec 005.
- Customer accounts and order history: not asked for ("They do not need an account").
- Shipping outside the country: "We ship only inside the country".
- A real payment provider: the payment is a local fake behind one interface.
- Privacy and terms pages, and consumer-rights texts: law. They need a person who knows the law before going live.

## Acceptance
- A1 A customer adds a product to a basket, changes its quantity and removes it, with no account.
- A2 A customer cannot put more in the basket than the stock, and cannot add a sold-out product.
- A3 Checkout asks for name, address and email, and refuses empty fields and an invalid email.
- A4 Checkout accepts only an address in Czechia.
- A5 The order total is the sum of the lines plus a flat shipping fee of 99 CZK, prices include VAT, and the customer sees it before paying.
- A6 Payment goes through one interface; the local fake can succeed and fail; no real account or key is used.
- A7 After a successful payment an order is saved with its lines, the prices at that time, the address, the email and the status new, and the stock goes down.
- A8 After a failed payment no paid order exists, the stock is unchanged and the basket stays.
- A9 The order-done page shows the order number.
- A10 Two orders at the same time cannot take the same last item: stock never goes below 0.

## Your words
> Build the whole Kettlebird store described in IDEA.md.
> Also: `IDEA.md` lines 9-13.
> Also: `IDEA.md` lines 25-27.

## Decisions
- D1 2026-12-02 Currency CZK (the person's answer). Country Czechia only, flat shipping 99 CZK, prices include VAT: picks for the rest of question 1.
- D2 2026-12-02 Country, shipping fee and VAT are settings in one config file, not in code. Pick.
- D3 2026-12-02 Payment is a local fake behind one interface, with no real account. Pick.
- D4 2026-12-02 The basket is bound to a session cookie, and the app keeps only what an order needs. Pick.

## Changes
