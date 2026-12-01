# Proposal

## Why

Kettlebird sells loose-leaf tea, and a few teapots and cups. Today a customer
cannot see what is for sale, or if it is in stock, without an email or a call,
and every order goes into a notebook (IDEA.md L3-L5). This change builds the
first page of the online store, and the small app that every later change
(basket, checkout, payment, back office, sizes) builds on.

## What Changes

- New: a public catalog page. A visitor sees every product, grouped in this
  order: Green tea, Black tea, Oolong tea, Herbal tea, Teapots and cups.
- New: each product shows a photo, a name, a short text, a price in Czech
  crowns, and if it is in stock. A product with no stock stays on the page, marked "Out of stock".
- New: the app. One small web app in TypeScript on Node, with SQLite. It is
  one process and one data file. The two owners start it with one command and
  back it up with one command. There is no developer on the team, so the app
  needs nothing installed except Node to run.
- New: a seed file in the repo with sample products and sample photos. The
  app loads it into an empty data file on the first start.
- New: a short guide for the owners: start, stop, back up, restore, reset.

Not in this change:

- No basket, checkout or payment (002, 003, 004). No sizes (009).
- No back office: nobody can change products in the app yet (006, 007).
- No hosting, no domain, no go-live. This is a test project. The store runs on
  the developer machine (decided 2026-12-01).

Decisions taken from the open questions in the request:

- Technology: TypeScript on Node, with SQLite, because one process and one
  data file is the least that two people must run and back up.
- Teapots and cups show in the store, in their own group after the four tea
  kinds, because Kettlebird sells them (L3-L4) and they have no sizes (L21).
- A product with no stock stays on the page, marked "Out of stock".
- The first products come from a seed file in the repo.
- Country and currency: Czechia, and the Czech crown (CZK), decided by the
  owners on 2026-12-01. Prices show in whole crowns in the Czech format, for
  example "189 Kč". The checkout (003) ships only inside Czechia.
- The page text stays in English. A later change can add Czech.

## Capabilities

### New Capabilities

- `store-catalog`: what a visitor sees on the public catalog page. The
  product groups and their order, what each product shows, how stock and
  price show, and how the page behaves on a phone.
- `app-runtime`: how the store app starts and keeps its data. One start
  command, one data file that holds all store data (photos too), the first
  start from the seed file, and a backup that is safe while the store runs.

### Modified Capabilities

None. There are no specs yet.

## Impact

- The repo has no app code today. This change adds `package.json`,
  `tsconfig.json`, `bin/`, `src/`, `public/`, `seed/`, `tests/`,
  `playwright.config.ts` and `README.md`.
- Runtime dependencies: none. The app uses only what Node 26 has built in
  (`node:http`, `node:sqlite`, and TypeScript type stripping).
- Dev dependencies: `typescript`, `@types/node`, `@playwright/test`.
- New local files that git must ignore: `data/` (the data file) and
  `backups/`.
- Later changes build on the data model: 002 to 004 read products and prices,
  006 and 007 change products and photos, and 009 moves price and stock to
  sizes.
