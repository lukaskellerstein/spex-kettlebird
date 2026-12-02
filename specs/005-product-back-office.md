# 005 Product back office

Epic: kb-68a

## Why
The owners add teas, change text, price and stock, and hide what they stopped selling, without a developer.

## What
- A signed-in owner adds products with a photo, edits them, sets price and stock, and hides or shows them.

## Not this
- Price and stock for each tea size: 006.
- Deleting products: not built, hide them instead.
- New kinds of product: not asked for.

## Acceptance
- A1 An owner can add a product with name, kind, text, photo, price and stock, and it appears in the shop.
- A2 An owner can change a product's name, text and photo.
- A3 An owner can change price and stock (for a tea, those of the 100 g variant); invalid values are refused and past orders keep their prices.
- A4 A photo must be a JPEG, PNG or WebP of at most 5 MB.
- A5 A hidden product is not listed, has no product page and cannot be ordered, and an owner can show it again.

## Your words
> IDEA.md, lines 16-17.

## Decisions
- D1 2026-12-02 The back office is our own few plain pages, not a generic admin (my pick, ok)
- D2 2026-12-02 A new tea gets all three size variants; 50 g and 250 g start with no price and no stock until 006 (my pick, follows the data-first pick)
- D3 2026-12-02 Photos are JPEG, PNG or WebP up to 5 MB, kept with the data (my pick)

## Changes
