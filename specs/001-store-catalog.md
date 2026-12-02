# 001 Store Catalog

Epic: kb-qbm

## Why
Customers must see Kettlebird's teas, teapots and cups online, grouped by kind, with price and stock. This is the smallest thing that runs, and two people must be able to start it.

## What
- The app starts with one command and serves the store on a local port.
- Teas are grouped by kind: green, black, oolong, herbal. Teapots and cups are listed in their own groups.
- Each product has a photo, a short text, a price in CZK and a stock count, and it shows if it is in stock.

## Not this
- Basket, checkout and payment: spec 003.
- Adding or editing products in a browser: spec 002.
- Sizes of tea: spec 006.
- Hosting and deployment: not asked for in IDEA.md.

## Acceptance
- A1 The app starts with one documented command and serves pages on a local port.
- A2 A product has a kind (green, black, oolong, herbal, teapot, cup), a name, a photo, a text, a price in CZK and a stock count.
- A3 The catalog page lists the products grouped by kind.
- A4 A product page shows the photo, the text and the price in CZK.
- A5 A product shows "in stock" when its stock is above 0, and "sold out" when it is 0.
- A6 A hidden product is on no list, and its page answers 404.
- A7 One command loads sample data: at least one product of each kind.

## Your words
> Build the whole Kettlebird store described in IDEA.md.
> Also: `IDEA.md` lines 9-13.
> Also: `IDEA.md` lines 3-5.
> Also: `IDEA.md` lines 25-27.

## Decisions
- D1 2026-12-02 Technology: Node.js and TypeScript, server-rendered pages, SQLite in one file. One command starts it, no database server. (pick; "Whatever you build, two people must be able to run it")
- D2 2026-12-02 Money is in CZK, stored as integer hellers (1/100 CZK). CZK is the person's answer to question 1.
- D3 2026-12-02 Prices include VAT, and the shop shows one price. Pick.
- D4 2026-12-02 Photos are files on local disk. Pick.

## Changes
