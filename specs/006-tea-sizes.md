# 006 Tea sizes

Epic: kb-g8j

## Why
Once the store works, the owners want to sell each tea in three sizes.

## What
- A customer picks 50 g, 100 g or 250 g of a tea, each with its own price and stock.
- Basket, order, confirmation email and back office order show the size.
- Owners set price and stock for each size.

## Not this
- Sizes for teapots and cups: they have none.
- Other sizes: no spec.

## Acceptance
- A1 A tea page offers each priced size with its own price and stock status; a sold-out size cannot be ordered
- A2 Teapots and cups show no size choice
- A3 Basket, order, email and back office order show the size, and stock is counted per size
- A4 An owner can set price and stock for each of the three sizes of a tea

## Your words
> Build the whole Kettlebird store described in IDEA.md.

IDEA.md lines 19-21.

> Sizes: 50 g, 100 g and 250 g, each with its own price and stock; teapots and cups have no sizes.

## Decisions
- D1 2026-12-02 50 g, 100 g and 250 g with own price and stock; none for teapots and cups (answer: "teapots and cups have no sizes.")
- D2 2026-12-02 The size data already exists from spec 001; this spec adds screens and rules (my pick, ok)
- D3 2026-12-02 The front page shows the lowest price of a tea as "from"; its page starts on the first size in stock (build)

## Changes
