# 001 Catalogue

Epic: kb-o69

## Why
Customers need to see what Kettlebird sells, grouped by kind, with price and stock, instead of asking by email or phone.

## What
- A React web UI and a FastAPI API with SQLite start in Docker with one command.
- The data holds products of five kinds (green, black, oolong, herbal, teaware). A tea has the sizes 50 g, 100 g and 250 g, each with its own price and stock. A teapot or cup has one entry with no size. A product has a name, short text, photo and a hidden flag.
- A size with no price is not sold. Money is stored as whole hellers.
- Sample products, with prices for every tea size, are loaded into an empty database.
- The front page lists visible products by kind. A product page shows photo, text, price in CZK and whether it is in stock.
- Until spec 006, each tea is offered as its 100 g size only.

## Not this
- Basket and ordering: 002.
- Editing products: 004.
- Choosing a size: 006.
- Kubernetes files: 005.

## Acceptance
- A1 One documented command starts the store in Docker, and the front page and API answer on the developer machine
- A2 One documented command runs the tests, type checks and lint for backend and frontend, and all pass
- A3 Products, sizes, prices, stock and hidden flag are stored as described under What, and data survives a container restart
- A4 An empty database gets sample teas of all four kinds and some teaware; a restart adds no duplicates
- A5 The front page groups visible products by kind and leaves out hidden ones
- A6 A product page shows photo, short text, price in CZK and in stock or out of stock; a hidden product is not found

## Your words
> Build the whole Kettlebird store described in IDEA.md.

IDEA.md lines 3-4 and 9-11.

> Technology: a React web UI, an API in Python with FastAPI, and SQLite. It runs in Docker, and it is ready to deploy to Kubernetes.
>
> Country: Czechia. Currency: Czech koruna, CZK. Language of the store: your pick.

## Decisions
- D1 2026-12-02 Stack: React web UI, Python FastAPI API, SQLite, run in Docker, ready for Kubernetes (answer: "Technology: a React web UI, an API in Python with FastAPI, and SQLite.")
- D2 2026-12-02 Frontend tools: TypeScript, Vite, npm, Vitest, ESLint (my pick, ok)
- D3 2026-12-02 Backend tools: uv, pytest, mypy, ruff (my pick, ok)
- D4 2026-12-02 One container image: FastAPI serves the API and the built React pages (my pick, ok)
- D5 2026-12-02 Czechia and CZK; prices include VAT, with no VAT breakdown or invoices (answer: "Country: Czechia. Currency: Czech koruna, CZK.") (VAT: my pick, ok)
- D6 2026-12-02 The store is in English; no Czech version (my pick, left to me: "Language of the store: your pick.")
- D7 2026-12-02 Teapots and cups are sold in the store as the kind teaware (my pick, ok)
- D8 2026-12-02 Before sizes, each tea sells as one 100 g pack (my pick, ok)
- D9 2026-12-02 Sample products, prices and placeholder photos are made up, for the owners to replace (my pick, ok)
- D10 2026-12-02 The container listens on the developer machine only, port 8000 unless KETTLEBIRD_PORT says another (build)
- D11 2026-12-02 The checks run on the developer machine with uv and Node.js, by ./check.sh (build)

## Changes
