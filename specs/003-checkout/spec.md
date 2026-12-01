---
depends_on: [002-basket]
source: ["IDEA.md#what-we-want", "IDEA.md#what-we-do-not-know"]
---
# 003 Checkout

> A note: /spex:plan writes the full spec when the turn of this spec comes. Until then it holds the boundary and what you gave, nothing more.

## Why

- Today the owners copy names and addresses from emails and calls into a notebook.
- A customer must give what the shop needs to ship, with no account.
- The payment (004) and the back office orders (008) need a saved order.

## What

- A visitor gives a name, an address and an email, and makes no account.
- The store takes only an address inside Czechia.
- The order is saved, with its teas, the shipping charge and the total.

## Not this

- No payment: 004. No confirmation email: 005.
- No shipping outside Czechia.
- No back office view of the orders: 008.

## From your idea

- They do not need an account ← IDEA.md#L11-L12
- They give a name, an address and an email ← IDEA.md#L12
- We ship only inside the country ← IDEA.md#L13
- We do not know ... what to charge for shipping ← IDEA.md#L25-L26

## Open questions

- 🟥 big · What does shipping cost? You do not know. Pick: one flat charge for each order, set in one place, because it is the simplest rule for two people to run. The amount: you settle it.
- 🟧 medium · Which country? Settles: answered in 001, Czechia, in koruna (001 D13, you); the address check takes only a Czech address, and the shipping charge and the total are whole CZK, shown as 189 CZK (001 D16) ← 001-store-catalog plan
- 🟨 small · Which fields make the address? Pick: street, city and postal code, with the country fixed.
- 🟨 small · Is the email address checked? Pick: only its form, because the confirmation (005) shows if it arrives.
- 🟧 medium · How do the orders get into a data file that exists? Pick: a step keyed on PRAGMA user_version (a new file has 1), because 001 opens an existing file as it is and never seeds it again (001 D6, 001 tasks.yaml D3); the same step seeds a file left at user_version 0, which fixes the deferred finding 001-1/F2 (a first seed that throws leaves an empty file that is never seeded) ← 001-store-catalog review
- 🟨 small · What does the checkout do with a basket line that shows "Out of stock", or that the basket lowered to the stock of now (002 D4)? Pick: it refuses with a short message and sends the visitor back to the basket, as the 007 pick for a hidden tea does (007 line 39) ← 002-basket
- 🟨 small · The checkout form reads its body with readForm (src/server.ts:50), which reads a streamed body over 1024 bytes to its end before the 413 (the deferred finding 002-1/F1). Pick: stop reading at 1024 bytes, because the checkout form reuses it ← 002-basket review
