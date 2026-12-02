# 002 Back Office Products

Epic: kb-wsx

## Why
The two of us must add and change our products ourselves, and hide a tea we stopped selling. Nobody else may get in.

## What
- A sign-in page protects the back office, and only accounts that we create can sign in.
- Signed-in, we add a product, change its text, price and stock, and hide or show it.

## Not this
- Orders in the back office: spec 005.
- Sizes per tea: spec 006.
- A sign-up page, password reset by mail, or roles: not asked for.

## Acceptance
- A1 Every back-office page sends a person who is not signed in to the sign-in page.
- A2 A correct email and password sign in, a wrong one is refused with no hint which part is wrong, and sign-out works.
- A3 Accounts are created only by a command; there is no sign-up page.
- A4 Passwords are stored hashed, never as text.
- A5 A signed-in person adds a product with name, kind, text, price, stock and a photo.
- A6 A signed-in person changes the text, price and stock of a product.
- A7 A signed-in person hides and shows a product, and a hidden product leaves the store and comes back.

## Your words
> Build the whole Kettlebird store described in IDEA.md.
> Also: `IDEA.md` lines 15-17.

## Decisions
- D1 2026-12-02 Sign-in is email and password, with two accounts made by a command. Question 2, answer: "ok".
- D2 2026-12-02 Sessions are a signed, HttpOnly cookie. Pick.

## Changes
