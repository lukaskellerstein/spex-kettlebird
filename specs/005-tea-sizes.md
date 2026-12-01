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

## Changes
- 2026-12-01 written from IDEA.md and the answers of 2026-12-01 · "Build the whole Kettlebird store described in IDEA.md." · kb-654
