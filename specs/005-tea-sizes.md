# 005 Tea sizes

Epic: kb-654

## Why
When the store works, Kettlebird wants to sell each tea in three sizes: 50 g, 100 g and
250 g. Each size has its own price and its own stock. Teapots and cups have no sizes.

## What
- Every tea (green, black, oolong, herbal) has the sizes 50 g, 100 g and 250 g, each with
  its own price and stock.
- Teapots and cups keep one price and one stock.
- Store, basket, checkout, order, mail and back office all show the size.
- A running store moves to sizes with no lost data.

## Not this
- Other sizes, or sizes for teapots and cups: not in the words.

## Acceptance
- A1 Each tea has the sizes 50 g, 100 g and 250 g, each with its own price and stock.
  Teapots and cups have no sizes and keep one price and one stock.
- A2 On upgrade, the old price and stock of each tea become its 100 g size. The 50 g and
  250 g sizes get no price and stock 0. No product, photo or order is lost.
- A3 The store shows each size of a tea that has a price, with "Skladem" or "Vyprodáno".
  A size with no price does not show. A tea with no priced size does not show.
- A4 The visitor picks a size to put in the basket. Basket, checkout, the order, the mail
  and the back office order page show the size of each line.
- A5 Stock is checked, and goes down, for each size on its own. The basket never holds
  more of a size than its stock.
- A6 In the back office, an owner sets the price and stock of each size of a tea. A teapot
  or cup keeps one price and one stock field.
- A7 Orders made before the upgrade still show the same lines and totals.

## Your words
- IDEA.md lines 19–21: sizes 50 g, 100 g and 250 g, each with its own price and stock.
  Teapots and cups have no sizes.

## Decisions
- D1 2026-12-01 The old price and stock of a tea become its 100 g size. The 50 g and 250 g
  sizes stay out of the store until they get a price (answer 3: ok).
- D2 2026-12-01 This spec comes last, because IDEA.md says "When the store works".
- D3 2026-12-01 Each size of a tea is one row in its own table, with a price (or none) and a
  stock. A teapot or cup keeps its one price and stock in the product row. A tea's own price
  and stock in the product row stay in the file after the upgrade, but no page reads them.
- D4 2026-12-01 The sample teas of `npm run seed` get one price and stock, for 100 g, as in
  D1. Their 50 g and 250 g sizes have no price until an owner sets one.
- D5 2026-12-01 A tea card in the store lists its priced sizes, one row each, with its own
  "Do košíku" button: the visitor picks a size by its button. The basket has a "Velikost"
  column. A tea line in a basket from before the upgrade becomes its 100 g size.
- D6 2026-12-01 Until the back office has a field for each size, one price and stock that it
  saves for a tea go to the 100 g size, as in D1.
- D7 2026-12-01 Mail and back office show a tea line as "Sencha, 50 g". An order line from
  before the upgrade keeps no size and shows as before. If such an order is paid after the
  upgrade, its tea lines take stock from the 100 g size (D1).
- D8 2026-12-01 The product form has no script, so it shows both groups: a price and stock
  for each size (teas), and one price and stock (teapots and cups). The kind picks the group
  that is saved. An empty size price means "no price"; an empty size stock means 0. This
  ends D6 for the form.

## Changes
- 2026-12-01 written from IDEA.md and the answers of 2026-12-01 · "Build the whole Kettlebird store described in IDEA.md." · kb-654
