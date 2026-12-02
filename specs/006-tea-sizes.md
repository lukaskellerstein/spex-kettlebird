# 006 Tea sizes

Epic: kb-wcw

## Why
Once the store works, each tea should sell as 50 g, 100 g and 250 g, each with its own price and stock.

## What
- Customers choose a size of a tea; owners set price and stock for each size.
- Teapots and cups stay without sizes.

## Not this
- Other sizes: not asked for.
- Sizes for teapots and cups: IDEA.md says they have none.

## Acceptance
- A1 A tea's page offers each size that has a price, with its own price and stock status.
- A2 The shop page shows a tea as in stock if any offered size is in stock, with its lowest offered price marked as from.
- A3 The basket treats each size as its own line, and basket, order, back office and email show the size.
- A4 Ordering a size uses and reserves that size's stock only.
- A5 An owner sets price and stock for each of the three sizes; a size with no price is not offered.
- A6 Teapots and cups show no size anywhere.

## Your words
> IDEA.md, lines 19-21.

## Decisions
- D1 2026-12-02 Each size has its own price and stock; the data exists since 001 (my pick, ok)
- D2 2026-12-02 The shop page shows the lowest price of a tea as "from" (my pick)
- D3 2026-12-02 "from" names the size of that price, for example "from 95 CZK / 50 g" (001 D11); a tea with one offered size shows it too (build)
- D4 2026-12-02 On a tea's page the first size in stock is chosen; a size out of stock is shown but cannot be chosen (build)
- D5 2026-12-02 A new product needs at least one price; later every size of a tea may be emptied, and the tea then shows no price and out of stock. Teaware keeps a price: hide it to stop selling it (build)
- D6 2026-12-02 A tea in a basket saved before sizes has no size: it shows as no longer sold and is added again. The store was not open to the public yet (build)

## Changes
