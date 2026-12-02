# 002 Basket and checkout

Epic: kb-s6d

## Why
Customers should order on their own, without an account, so that nobody writes orders into a notebook.

## What
- Customers put products in a basket, see the total with shipping, give name, address and email, and place an order.
- Placing an order saves it and reserves its stock.
- The order data is complete from the start: number, customer details, lines (product, name, size, unit price, quantity), shipping charge, total, times, and status (awaiting payment, paid, payment failed or expired, shipped).
- Draft privacy, terms and withdrawal pages exist and the terms are accepted at checkout.

## Not this
- Paying and the confirmation email: 003.
- Customer accounts: not built, IDEA.md says customers need none.
- Shipping outside Czechia: not built, the store ships only inside the country.
- Final legal texts: the owners have them written or checked.

## Acceptance
- A1 A customer can add a product that is in stock to the basket, change its quantity and remove it, and the basket survives a page reload.
- A2 A quantity above the stock, an out-of-stock product or a hidden product cannot be ordered, also when the API is called directly.
- A3 The basket and checkout show each line, a flat shipping charge of 99 CZK per order and the total, all computed from the server's prices.
- A4 Checkout needs a name, a street, a city, a Czech postcode (5 digits) and a valid email, with no account and no country choice.
- A5 Draft privacy, terms and withdrawal pages, adapted to Czech law and marked as drafts, are linked from every shop page.
- A6 An order cannot be placed without accepting the terms.
- A7 Placing an order saves it as awaiting payment, with the prices of that moment, and reduces the stock; two orders can never take the same last item.
- A8 The only browser storage and cookies are those the basket and sign-in need; there is no tracking.

## Your words
> IDEA.md, lines 11-14 and 25-26.
>
> "Country: Czechia. Currency: Czech koruna, CZK. Language of the store: your pick."
>
> "Shipping: one flat charge of 99 CZK per order."

## Decisions
- D1 2026-12-02 Flat shipping of 99 CZK per order, kept in a settings value (answer 5)
- D2 2026-12-02 Ships only inside Czechia (answer 4)
- D3 2026-12-02 Placeholder legal pages and a checkbox at checkout; the owners must have the text checked before opening (my pick, ok)
- D4 2026-12-02 Only the cookies and browser storage the basket and sign-in need (my pick, ok)
- D5 2026-12-02 Stock is counted in packs or pieces and reserved when payment starts (my pick, ok)

## Changes
