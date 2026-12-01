# Roadmap: Kettlebird

## Overview

Milestone 001, "Store catalog", replaces the owners' notebook with the first page of the store: a catalog where a visitor sees every tea, teapot and cup, with its price in Czech koruna and whether it is in stock. The roadmap is cut as a vertical MVP, so every phase ends with something the owners can open and see. Phase 1 is the walking skeleton: one command starts the store, the one SQLite data file is created with the data model that later milestones (basket, checkout, sizes) build on, the seed loads once, and a plain page lists every product in its group. Phase 2 grows that page into the full catalog that note 001 describes. Phase 3 lets the two owners run the store on their own: back it up while it runs, restore it safely, and follow a short README.

## Phases

**Phase Numbering:**
- Integer phases (1, 2, 3): Planned milestone work
- Decimal phases (2.1, 2.2): Urgent insertions (marked with INSERTED)

Decimal phases appear between their surrounding integers in numeric order.

- [ ] **Phase 1: Seeded Catalog** - One command starts the store; a plain page lists every seed product by group, with name, CZK price and stock
- [ ] **Phase 2: Complete Catalog Page** - Photos, texts, tea weight and price per kg, a way to order, phone and no-JavaScript ready, labels in one file
- [ ] **Phase 3: Safe Backup and Restore** - One-command backup while the store runs, a restore that refuses to run while it runs, and an owner README

## Phase Details

### Phase 1: Seeded Catalog
**Goal**: The owner starts the store with one command, and a visitor opens a plain catalog page that lists every seed product in its group, in the owners' order, with its name, CZK price and stock state, all read from one SQLite data file whose data model is already ready for sizes, basket and checkout
**Mode:** mvp
**Depends on**: Nothing (first phase)
**Requirements**: OPS-01, DATA-01, DATA-02, DATA-03, CAT-01, CAT-03, CAT-06, PRICE-01, STOCK-01
**Success Criteria** (what must be TRUE):
  1. Owner runs one command in a fresh clone, and the terminal shows the store address, the absolute path of the data file and the product count; that address shows the seed's sample teas, teapots and cups, at least one of them out of stock
  2. Visitor sees the products under five headings in the order Green, Black, Oolong, Herbal, Teapots and cups, and within each group in the order the owners set, the same on every reload
  3. Each product shows its name, its price in Czech koruna with VAT and no decimals (for example `1 290 Kč`), and the text "In stock" or "Out of stock"
  4. Restarting the store any number of times never adds, changes or removes a product; a seed product with an unknown kind or a wrong price (such as `129.9`, a negative number or text) is refused at load with a message that names it, and the page always shows as many products as the data file holds
  5. All store data lives in one file with no side files beside it, and that file is ready for sizes (milestone 009) without a rewrite: each product's price (whole haléře) and stock (a quantity) sit on a separate offer row, and the schema has a version number so later changes run as numbered migrations at start
**Plans**: 4 plans

Plans:
**Wave 1**
- [ ] 01-01-PLAN.md — Walking skeleton: package check, then `npm start` creates the data file, loads the seed once and serves the grouped catalog page (wave 1)

**Wave 2** *(blocked on Wave 1 completion)*
- [ ] 01-02-PLAN.md — Seed safety: D-13 checker, all-or-nothing load with photo BLOBs, restarts never change products, dev-only `seed:reset` (wave 2)
- [ ] 01-03-PLAN.md — Start safety: strict PORT, Node guard, busy port, LAN lines, Ctrl+C, integrity check, one-file data proof, Playwright e2e (wave 2)

**Wave 3** *(blocked on Wave 2 completion)*
- [ ] 01-04-PLAN.md — Seed photos: 12 free-license photos (or tiles) with CREDITS.md, stored as BLOBs on first start (wave 3)
**UI hint**: yes

### Phase 2: Complete Catalog Page
**Goal**: Visitors see the full catalog page that note 001 describes: complete product cards with photo, short text and, for teas, package weight and price per kg; out-of-stock products complete in their place; a way to order today; and a page that works on a phone, on a desktop and without JavaScript, with every English label in one file
**Mode:** mvp
**Depends on**: Phase 1
**Requirements**: CAT-02, CAT-04, CAT-05, PRICE-02, PRICE-03, STOCK-02, PAGE-01, PAGE-02, PAGE-03, PAGE-04, PAGE-05
**Success Criteria** (what must be TRUE):
  1. Every card shows the product's photo with alt text and its short text of 1 to 3 lines; a product whose photo is missing still shows, with a placeholder where the photo goes
  2. Each tea shows its package weight (for example `50 g`) and, under its price, its price per kg (for example `3 780 Kč/kg`); teapots and cups show neither
  3. An out-of-stock product keeps its photo, name, text and price in its normal place in the group, marked "Out of stock"; a group with no products shows no heading, and a store with no products shows "No products yet" instead of an error
  4. The page shows the shop's email and phone as the way to order today, and a visitor can read and use it at 360 px wide on a phone and on a desktop, with JavaScript on or off
  5. Every label on the page is English and comes from one labels file, so changing a word in that file changes it on the page with no other edit
**Plans**: TBD
**UI hint**: yes

### Phase 3: Safe Backup and Restore
**Goal**: The two owners run the store on their own: they back it up with one command while it runs, restore a backup with one command that will not run while the store is running, and follow a short README to start, stop, back up and restore
**Mode:** mvp
**Depends on**: Phase 2
**Requirements**: OPS-02, OPS-03, OPS-04
**Success Criteria** (what must be TRUE):
  1. Owner runs one backup command while the store is running and gets exactly one new backup file; visitors keep getting the catalog during the backup
  2. Owner stops the store, runs one restore command with a backup file, starts the store again, and sees exactly the products that the backup holds
  3. Owner who runs the restore command while the store is running gets a plain message that the store must be stopped first, and the live data file stays untouched
  4. Owner with no developer follows only the README to start, stop, back up and restore the store, from a fresh clone through a full restore drill
**Plans**: TBD
**UI hint**: no

## Progress

**Execution Order:**
Phases execute in numeric order: 1 → 2 → 3

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 1. Seeded Catalog | 0/4 | Not started | - |
| 2. Complete Catalog Page | 0/TBD | Not started | - |
| 3. Safe Backup and Restore | 0/TBD | Not started | - |
