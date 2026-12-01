# 001 Tea catalog

Epic: kb-dwx

## Why
Today people order by email or by phone, and Kettlebird writes every order into a
notebook. The first step to an online store is a page where people see the teas, with
photo, text, price and stock. It is also the smallest thing that runs: one process and
one data file, which two people can run and back up.

## What
- One small web app in TypeScript on Node. One command starts it. All data lives in one
  SQLite file, the photos too.
- The store page shows the products for sale, grouped by kind: green, black, oolong,
  herbal, and teapots and cups.
- Each product shows its photo, a short text, its price in CZK, and if it is in stock.
- A hidden product does not show.
- A seed command fills an empty data file with sample products and photos.
- Every page is in Czech.

## Not this
- Basket, checkout and payment: 002.
- Signing in, and adding or changing products: 003.
- Sizes: 005.
- A page for one product: not in the words. The store page shows all that IDEA.md asks.
- Hosting the store on the internet: no spec has it (left out, see 004).

## Acceptance
- A1 `npm start` starts the store from the repo with no build step, and `/` answers 200.
- A2 All data lives in one SQLite file. Its path is one setting. A new file gets its tables
  on the first start.
- A3 The store page groups products under green, black, oolong, herbal, and teapots and
  cups, in this order. A kind with no product to show does not show.
- A4 Each product shows its photo, name, short text, and price in whole koruny, for
  example "1 290 Kč".
- A5 A product with stock 0 shows "Vyprodáno". A product with stock shows "Skladem".
- A6 A hidden product does not show on the store page, and its photo URL answers 404.
- A7 Photos are kept in the data file and served from it with the right content type.
- A8 The seed command fills an empty data file with sample products in every kind, with
  photos. It refuses to run on a data file that already has products.
- A9 `npm test` runs every test offline.

## Your words
> Build the whole Kettlebird store described in IDEA.md.
> Technology: one small web app in TypeScript on Node, with SQLite, because one process and one data file is the least that two people must run and back up.

> 3.2: Country: Czechia. Currency: Czech koruna, CZK. Language of the store: your pick.

- IDEA.md lines 1–5: who Kettlebird is, what it sells, why it wants a store.
- IDEA.md lines 9–11, up to "in stock.": teas by kind, photo, short text, price, stock.
- IDEA.md lines 25–27: no developer, two people must be able to run it.

## Decisions
- D1 2026-12-01 Stack: HTML pages made on the server, no front-end build. Node 26 runs the
  TypeScript files directly. SQLite through `node:sqlite`, tests with `node --test`. Few
  packages, so there is little to update.
- D2 2026-12-01 Photos live inside the data file, so a backup stays one file.
- D3 2026-12-01 Teapots and cups are a fifth group, after the four tea kinds.
- D4 2026-12-01 Currency is CZK, fixed (answer 3.2). Prices are whole koruny, kept as
  integers. Prices include all tax. The store adds no tax line.
- D5 2026-12-01 Language: Czech, on every page and in every mail (answer 3.2: "your
  pick"). The customers are in Czechia, and Czech consumer law asks for Czech. The back
  office is in Czech too, so the app has one language. All texts sit in one file.
- D6 2026-12-01 Settings: `KETTLEBIRD_DATA` is the path of the data file, by default
  `data/kettlebird.sqlite` in the repo. `PORT` is the HTTP port, by default 3000. The
  schema grows in numbered steps, counted in SQLite's `user_version`, so a running store
  keeps its data when the app gets new tables (005 needs this).
- D7 2026-12-01 Type check: `npm run typecheck` runs `tsc` with no output files. TypeScript
  and `@types/node` are the only packages, and only for development. Node runs the app
  without them.
- D8 2026-12-01 Products: names in one kind sort in Czech order ("ch" after "h"). A photo
  is JPEG, PNG, WebP or SVG. A product can be kept without a photo. Kind, price and stock
  are checked in the code and again by the data file.
- D9 2026-12-01 Store page: the group names are "Zelené čaje", "Černé čaje", "Oolongy",
  "Bylinné čaje", "Konvice a šálky". The spaces in a price are non-breaking, so "1 290 Kč"
  never breaks over two lines. Photos are at `/photos/<id>`, and a browser may keep them
  for 5 minutes. An SVG photo runs no script.
- D10 2026-12-01 Seed: `npm run seed` adds 14 sample products, 2 or 3 in each kind. One of
  them is sold out, so the page shows both stock labels. The photos are drawings (SVG) in
  `seed/photos/`, one for each kind. Tea prices are for 100 g, so they fit 005 D1. A data
  file with any product, hidden ones too, is refused, and the command ends with code 1.

## Changes
- 2026-12-01 written from IDEA.md and the answers of 2026-12-01 · "Build the whole Kettlebird store described in IDEA.md." · kb-dwx
