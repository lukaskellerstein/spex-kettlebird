---
id: 2
type: story
title: "Shoppers open a product and see its photo, text, prices and stock"
parent: epic-shop-window
covers: [R2, R3, R4, R6, R12]
after: [1]
refined: true
hitl: false
risk: medium
---

# Shoppers open a product and see its photo, text, prices and stock

## Description

From the listing, a shopper opens any visible product and sees its photo, its short text, and each unit's price in the store's currency with its in-stock state. Hidden and unknown products answer not found. Before the store serves, the operator sets the currency, home country, locale and time zone once with `init`. Choosing other values (OQ-1) needs no code change. This completes UJ-1's first two steps and the shopper part of E01's Done when. Its part of R12 is the kernel's file responses and static files.

## Requirements

1. **The store waits for its settings** (R6)
   **Given** a store whose settings have never been made, whether its data file is new or already migrated
   **When** the store starts
   **Then** it creates and migrates the data file as needed, then exits with a non-zero code and listens on no port
   **And** its log tells the operator to run `npm run cli -- init`

2. **`init` records the four settings** (R6)
   **Given** an empty data path, or a migrated store
   **When** an operator runs `npm run cli -- init` with a currency, a home country, a locale and a time zone
   **Then** `init` creates and migrates the data file if needed, records the four settings in it, and the store serves the shop on its next start
   **And** `init` refuses an unknown currency code, country code, locale or time zone, names the bad value, and records nothing
   **And** before any order exists, running `init` again with other values makes the shop show the new currency

3. **Prices in the store's currency and locale** (R2, R6)
   **Given** a unit priced at 1250 minor units
   **When** one store is set up with the euro and a German locale, and another with the Japanese yen and a Japanese locale (test values only; OQ-1 is open)
   **Then** the first store's product page shows the price exactly as `Intl.NumberFormat` formats 12.50 euro for that locale, and the second store's page shows 1,250 yen as that locale formats it
   **And** no code changes between the two stores

4. **The product page** (R2)
   **Given** a development store set up with `init` and `seed:dev`
   **When** a shopper follows a visible product's link from the listing
   **Then** its page shows the product's name, its photo, its short text, and each of its units with a price and an in-stock state
   **And** every visible seed product has a photo

5. **Every unit, with its size label when it has one** (R2)
   **Given** a visible product with two units, one with no size label and one labelled "100 g" (the test writes them; sizes belong to E05)
   **When** a shopper opens its page
   **Then** both units show, each with its own price and stock state, and the labelled one shows "100 g" next to its price

6. **The listing and the product page agree** (R3)
   **Given** every seed product (each has one unit)
   **When** the listing is compared with each product's page
   **Then** each unit's in-stock state is the same in both places, and a unit with stock 0 reads out of stock in both

7. **Hidden and unknown products answer not found** (R4)
   **Given** a hidden seed product, and a slug that no product has
   **When** a shopper opens either product's page by its URL
   **Then** both answer 404 with the shop's not-found page
   **And** the hidden product's name appears nowhere in the response

8. **Photos are served from the data file** (R2, R12)
   **Given** a seed product's photo
   **When** the browser loads it from `/photos/<id>-<hash8>.<ext>`
   **Then** the bytes come from the data file, with the type taken from the image itself, and these headers:
   - `Cache-Control: public, max-age=31536000, immutable`;
   - `X-Content-Type-Options: nosniff`;
   - `Content-Security-Policy: default-src 'none'; sandbox`.

   **And** a wrong hash or an unknown id answers 404
   **And** no photo exists as a file on disk

9. **One stylesheet, no inline code** (R2, R12)
   **Given** any shop page
   **When** it is fetched
   **Then** it links the shop stylesheet served under `/static/`
   **And** it carries no inline `style` attribute, `<style>` element or `<script>` element

10. **Readable on a phone** (R2)
    **Given** a browser's phone-width view (360 px)
    **When** the reviewer opens the listing and a product page
    **Then** both read without sideways scrolling, and the photo fits the screen

## Boundaries

- The listing from story 1 keeps its kinds, its order and its stock marks; it gains only a link to each product's page.
- From this story on, a store with no settings fails closed. Story 1's start on an empty path now ends at the `init` message, so its tests run `init` first, through the test harness (AD-7, AD-25).
- The add-to-basket button belongs to E02. The product page leaves room for it, but shows none.
- Photo upload, the in-browser re-encode and the EXIF check on upload belong to E03. Seed photos are written straight to the data file.
- Locking the currency once a live-mode order exists belongs to E02 (AD-7).

## References

- parent — _bmad-output/initiative-kettlebird-store/tickets/epic-shop-window/epic-shop-window.md, Requirements
- prd — _bmad-output/initiative-kettlebird-store/prd-kettlebird-store/prd-kettlebird-store.md, Journeys (UJ-1)
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md (AD-3, AD-7, AD-8, AD-9, AD-11, AD-21)
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, Consistency conventions

## Notes

- Assumption: the dev seed's photos are small generated images with no EXIF data.
- Assumption: photos are served by id and hash whatever the product's visibility. Whether a hidden product's photo should answer 404 is an open question in the epic's Notes, settled at E03 inception.
- Manual check: criterion 10 needs a person with a browser, and AD-25's gate runs none. The reviewer does it at review; it is not part of `npm run check`.
- Assumption: a product shows its newest photo, since a replaced photo is a new row (AD-21). A product with no photo shows no image rather than a broken one. Whether a photo is required is E03's call.
- Assumption: running `init` again before any live-mode order replaces the four settings, because AD-7 locks them only once such an order exists.
- Assumption: the product page's URL carries the product's unique slug (spine Consistency conventions, Ids). The exact path is the builder's call: lowercase and kebab-case, and outside the reserved shop paths.
- Assumption: the risk is medium. A wrongly formatted price misleads every shopper, and it is the amount E02 will charge.
- From story 1.1 (2026-12-01): the shop layout links no stylesheet yet (static files are this story's); the product short text needs a new migration (0003+, products has no text column); seed:dev skips a product whose slug exists, so it must also fill text and photos on rows story 1.1 seeded; the listing sorts names with COLLATE NOCASE, which folds ASCII only, so sort with Intl.Collator once the store locale exists; kernel html throws on a value inside a tag unless it is a whole attribute value (after =) or inside quotes, so write href="/product/${slug}" or href=${url}.
