# 001 Store catalogue

Epic: kb-6ql

## Why
Customers need to see what Kettlebird sells, what it costs and whether it is in stock, without phoning or writing.

## What
- A React web UI shows the products grouped by kind: green, black, oolong, herbal and teaware.
- Each product has a page with its photo, text, price and stock status.
- The product data is complete from the start: name, kind, text, photo, hidden flag, and variants. A tea has the variants 50 g, 100 g and 250 g, a teapot or cup has one with no size. Each variant has its own price (may be empty: not offered) and stock.
- Until 006, the shop offers only the 100 g variant of a tea.
- The whole store builds and runs in Docker, and its data survives a restart.

## Not this
- Basket and checkout: 002.
- Adding and editing products: 005.
- Choosing a size: 006.
- Kubernetes files: 007.
- Hosting and putting the store online: the owners do it later (see 007).

## Acceptance
- A1 The shop page shows every product that is not hidden, grouped by kind (green, black, oolong, herbal, teaware).
- A2 Each listed product shows its photo, name, short text, price in CZK and whether it is in stock.
- A3 A product page shows the photo, text, price and stock status; an unknown or hidden product shows a not-found page.
- A4 Every tea has variants 50 g, 100 g and 250 g, each with its own price and stock; teaware has one variant with no size; the shop uses the 100 g variant of a tea.
- A5 A fresh start has made-up sample products of every kind, with placeholder photos, and a second start does not duplicate or overwrite them.
- A6 One documented command builds and starts the store in Docker, with the web UI and the API served by one container.
- A7 The database and photos are still there after the container is removed and started again.

## Your words
> "Build the whole Kettlebird store described in IDEA.md."
> IDEA.md, lines 1-11 and 23-25.
>
> "Technology: a React web UI, an API in Python with FastAPI, and SQLite. It runs in Docker, and it is ready to deploy to Kubernetes. Do not deploy it and do not start a cluster: the owners deploy it later."
>
> "Country: Czechia. Currency: Czech koruna, CZK. Language of the store: your pick."

## Decisions
- D1 2026-12-02 Stack: React web UI, API in Python with FastAPI, SQLite, Docker, ready for Kubernetes (answer 1, answer 2C)
- D2 2026-12-02 Tools: uv, pytest, mypy, ruff for Python; TypeScript, Vite, npm, Vitest, tsc, ESLint for React (my pick, ok)
- D3 2026-12-02 One container serves both the built web UI and the API (my pick, ok)
- D4 2026-12-02 Czechia, prices in CZK (answer 4); whole crowns, VAT included, no tax breakdown or invoices (my pick, ok)
- D5 2026-12-02 The store and back office are in English, as IDEA.md is (my pick, ok)
- D6 2026-12-02 Teapots and cups are sold too, as the group teaware (my pick, ok)
- D7 2026-12-02 The data holds all three tea sizes from the start; until 006 only 100 g is sold (my pick, ok)
- D8 2026-12-02 Sample products are made up, with placeholder photos (my pick, ok)
- D9 2026-12-02 A product has one short text, shown in full in the list and on its page
- D10 2026-12-02 A price is at least 1 CZK; a product whose shop variant has no price is still listed, with no price, as out of stock
- D11 2026-12-02 A tea's price names its size, for example "170 CZK / 100 g"
- D12 2026-12-02 A product page is at /products/<number>
- D13 2026-12-02 Products are sorted by name within their kind; a kind with nothing to show is left out
- D14 2026-12-02 Samples are added only when the database is created, so an emptied store stays empty
- D15 2026-12-02 Docker Compose publishes the store to this computer only, on port 8000 (KETTLEBIRD_PORT changes it); the data is in a volume at /data

## Changes
