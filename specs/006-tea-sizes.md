# 006 Tea Sizes

Epic: kb-as2

## Why
When the store works, we want to sell each tea in three sizes, each with its own price and stock.

## What
- Each tea has the sizes 50 g, 100 g and 250 g, each with its own price and stock.
- Teapots and cups have no sizes.
- Basket, checkout, orders and the email use the size.

## Not this
- Other sizes or a way to change the sizes: not asked for.
- Sizes for teapots and cups: "Teapots and cups have no sizes".

## Acceptance
- A1 Each tea has three sizes (50 g, 100 g, 250 g), each with its own price and its own stock, and teapots and cups have none.
- A2 The teas that exist before this spec move to the new data with no loss of data.
- A3 The product page of a tea shows the size choice with price and stock for each size, and a sold-out size cannot be added to the basket.
- A4 A basket line holds its size.
- A5 In the back office a signed-in person changes price and stock for each size.
- A6 Checkout and payment use the price of the size, and the stock of the chosen size goes down.
- A7 The order, the order page in the back office and the email show the size.

## Your words
> Build the whole Kettlebird store described in IDEA.md.
> Also: `IDEA.md` lines 19-21.

## Decisions
- D1 2026-12-02 Build it now, last, as written in IDEA.md ("When the store works"). Question 3, answer: "ok".
- D2 2026-12-02 Existing teas get the 100 g size with their old price and stock; 50 g and 250 g start at the same price per gram and stock 0. Pick.

## Changes
