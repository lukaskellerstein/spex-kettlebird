---
id: 1
type: story
title: "Shoppers find every product under its kind and see if it is in stock"
parent: epic-shop-window
covers: [R1, R3, R4, R5, R7, R12]
after: []
refined: true
hitl: false
risk: medium
---

# Shoppers find every product under its kind and see if it is in stock

## Description

A shopper opens the shop and sees every visible product grouped by kind, each with its in-stock state. The page is served by the one Node process from the one SQLite file. This proves E01's riskiest path first: the store runs as native TypeScript, it creates and migrates its own data file, and it applies the in-stock and hidden rules. The story lays the skeleton the next stories extend:

- `package.json` and the native-TypeScript setup;
- the web kernel's first parts: `html` and `SafeHtml`, the not-found and error responses;
- the re-entrant transaction;
- migrations, the development seed, and the `npm run check` gate.

This is story 1's part of R12.

## Requirements

1. **The gate runs from a fresh checkout** (R5)
   **Given** a fresh checkout on Node 26
   **When** `npm ci` runs, and then `npm run check` runs with no network, no browser and no settings file
   **Then** the type-check passes and every test passes
   **And** the scripts `npm run dev`, `npm test`, `npm run typecheck`, `npm run check` and `npm run cli` do what the spine's Commands table says
   **And** `package.json` is set up as follows, with `package-lock.json` committed:
   - it declares `"type": "module"` and Node `>=26.1.0 <27`;
   - it has no runtime dependency;
   - its only dev dependencies are `typescript` 7.0.2 and `@types/node` 26.6.11, pinned exactly.

2. **Native TypeScript, no build step** (R5)
   **Given** the checkout after `npm ci`
   **When** the store starts with `npm run dev`
   **Then** Node runs the `.ts` sources directly: there is no compile step, no `dist/` folder and no type-stripping warning
   **And** `npm run typecheck` fails on any `enum`, `namespace` or parameter property a reviewer adds, because the tsconfig has the settings in the spine's Stack section

3. **One process creates and migrates one data file** (R5)
   **Given** no data file exists at the development path, which sits under `var/`, a folder git ignores
   **When** `npm run dev` starts
   **Then** one Node process creates the data file, applies every migration in order, records each migration in the file, and listens on `127.0.0.1` at `PORT` (3000 when `PORT` is unset; `PORT=3001 npm run dev` uses 3001)
   **And** before any seed runs, the file already holds the five kinds, each marked tea or teaware, because a migration put them there
   **And** every table is STRICT, and the file's journal mode is WAL
   **And** no other store file appears beside the data file, apart from SQLite's own `-wal` and `-shm` files

4. **A restart applies nothing twice** (R5)
   **Given** a store that has already migrated and holds seed products
   **When** it restarts
   **Then** no migration runs again and every product is still there

5. **Writes are all or nothing, even when nested** (R12)
   **Given** a write that runs in a transaction and calls another write in its own nested transaction
   **When** the inner write throws, and the outer write catches the error and goes on
   **Then** only the inner write's rows are rolled back, and the outer write's rows are kept
   **And** when a top-level write throws, none of its rows remain
   **And** `npm run typecheck` rejects a transaction callback that returns a Promise

6. **`APP_ENV` fails closed** (R5)
   **Given** `APP_ENV` is missing, empty, or anything other than exactly `development`, `test` or `production` (for example `prod` or `Production`)
   **When** the store starts
   **Then** it exits with a non-zero code, its log names `APP_ENV`, and it listens on no port

7. **The settings example stays in step** (R5)
   **Given** the settings keys the store reads at this point
   **When** a test compares them with `settings.example.env`
   **Then** every key the store reads is listed there, and no other key is

8. **Every visible product under its kind** (R1, R7)
   **Given** a development store filled with `npm run cli -- seed:dev`
   **When** a shopper opens `/`
   **Then** the page shows the five kinds in this order: green, black, oolong, herbal and teaware
   **And** each visible seed product's name appears under its own kind, and under no other

9. **In stock or out of stock** (R3)
   **Given** a visible product whose only unit has stock 0, and another whose unit has stock 3
   **When** a shopper opens `/`
   **Then** the first is marked out of stock and the second in stock
   **And** after a test sets the first unit's stock to 1, the next page load marks it in stock

10. **Hidden products stay hidden** (R4)
    **Given** a hidden seed product
    **When** a shopper opens `/`
    **Then** its name appears nowhere in the response
    **And** the product is still in the data file

11. **The seed fills every kind** (R7)
    **Given** an empty development store
    **When** `npm run cli -- seed:dev` runs
    **Then** every kind holds at least one visible product, at least one unit has stock 0, and at least one product is hidden
    **And** running it a second time adds no duplicates
    **And** under `APP_ENV=production` it refuses and changes nothing

12. **An empty kind does not break the page** (R1)
    **Given** a kind with no visible products
    **When** a shopper opens `/`
    **Then** the page answers 200 and shows the other kinds' products as usual

13. **Product text is shown, never run** (R1, R12)
    **Given** a product named `<script>alert(1)</script> & "Tea"`
    **When** a shopper opens `/`
    **Then** the name shows as that literal text, and the page holds no script element

14. **Unknown pages and failures** (R5, R12)
    **Given** the running store
    **When** a shopper opens a path that no route serves
    **Then** the store answers 404 with a not-found page in the shop layout
    **And** when a route that a test registers throws, the store answers 500 with an error page that shows an error id and no stack trace, and the log carries the same id

## Boundaries

- Product pages, photos, shown prices, `init` and the store settings come in story 2. This story's listing shows names and stock state only.
- These come in story 3: request timing records, `/health`, refusing a newer data file and the copy taken before migrations, security headers, the unsafe-request check, body limits, and the remaining request helpers.
- The shop layout leaves a footer slot for legal links and a slot for the test-mode banner. Both stay empty until E02 fills them.

## References

- parent — _bmad-output/initiative-kettlebird-store/tickets/epic-shop-window/epic-shop-window.md, Requirements
- prd — _bmad-output/initiative-kettlebird-store/prd-kettlebird-store/prd-kettlebird-store.md, Epic map (E01 — Shop window)
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md (AD-1, AD-2, AD-3, AD-4, AD-5, AD-6, AD-8, AD-9, AD-20, AD-25)
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, Consistency conventions
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, Stack
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, Structural seed and operations

## Notes

- Assumption: one shop page lists all five kinds in the PRD's order (green, black, oolong, herbal, teaware), with each kind's visible products by name, A to Z. Per-kind pages can come when the catalog outgrows one page (A-42).
- Assumption: `seed:dev` refuses to run under `APP_ENV=production`, and adds no duplicates when run twice.
- Assumption: the risk is medium. Every later story and epic builds on this skeleton, and the gate and the migrator are hard to change once other epics' migrations exist.
- Decision: 2026-12-01 (slicing): this story is above the 500-line guide, at roughly 700–850 changed lines without tests, because it carries the skeleton (see the epic's Notes). From the kernel it builds only what the listing uses: the server, the router with timing labels, `html` and `SafeHtml`, the html and not-found responses, and the error pages.
