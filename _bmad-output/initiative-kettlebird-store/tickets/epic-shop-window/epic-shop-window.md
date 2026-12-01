---
type: epic
title: Shop window
parent: initiative-kettlebird-store
covers: [R1]
sources:
  - _bmad-output/initiative-kettlebird-store/initiative-kettlebird-store.md
  - _bmad-output/initiative-kettlebird-store/prd-kettlebird-store/prd-kettlebird-store.md
  - _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md
companions:
  - _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md
after: []
refined: true
risk: medium
---

# Shop window

## Description

Shoppers browse the products by kind and see each product's photo, short text, price and stock (PRD Epic map, E01). The epic also delivers the running skeleton that every other epic stands on: one Node process, one SQLite file, the one web kernel, migrations, request timing, `/health`, `backup()` and the `npm run check` gate. Until E03, the products come from a development seed.

## Outcome

A shopper can find any tea or teaware the owners sell, see what it costs and whether it is in stock, and get the page fast. This moves OKR-3 now and OKR-1 once E02 takes orders.

## Requirements

- R1 (parent R1; PRD Epic map E01; A-10): Browse by kind: a shopper sees every visible product grouped under its kind: green, black, oolong, herbal, and teaware for teapots and cups. Met when each visible product's name shows under its own kind in the shop.
- R2 (parent R1; PRD Journeys UJ-1): Product page: a shopper opens a visible product from its kind and sees its photo, its short text, and each of its sellable units with price and in-stock state. Met when a seeded product's page shows all of them.
- R3 (parent R1; parent C4): In-stock state: a unit shows as in stock only while its product is visible and its stock is above zero, and the listing and the product page always agree. Met when a unit with stock 0 reads out of stock in both places.
- R4 (parent R1; parent C6): Hidden products: a hidden product cannot be seen in the shop. It is absent from the listing, and its page answers not found. Met when a hidden seed product appears nowhere a shopper can reach.
- R5 (parent R1; PRD Epic map E01, running skeleton; parent C8): One process, one file: the store runs as one Node process on one SQLite data file, which it creates and migrates on boot. It refuses to start when `APP_ENV` is missing or unknown. Met when a start on an empty path creates and migrates the file, and a bad `APP_ENV` is refused.
- R6 (parent R1; OQ-1, A-13): Store settings: an operator sets the store's currency, home country, locale and time zone once. The shop shows prices in that currency and locale, and will not serve until the settings are made. Other values need no code change. Met when two different currencies display correctly from the same code.
- R7 (parent R1; PRD Epic map E01, seed products until E03): Dev seed: a development store can be filled with seed products in every kind, including an out-of-stock unit and a hidden product. Met when the seeded development shop shows them as R1, R3 and R4 say.
- R8 (parent R1; parent C8; spine AD-5, AD-20, AD-22): Safe upgrades: the store protects the data file in three ways:
  - before applying new migrations to a data file that already holds data, it writes one consistent backup copy;
  - it refuses a file that records a migration the code does not know;
  - it warns when the data file or the backup folder can be read by group or others.

  Met when the copy appears and opens cleanly, the newer file is refused, and the warning shows.
- R9 (OKR-3 instrumentation): Page speed: every request is timed and logged by route pattern and label, and duration counts per label are kept in the data file, so the p95 of shop requests can be read. Met when the p95 read from the records for the seeded shop is within the Good band (300 ms or less).
- R10 (OKR-6 instrumentation): Health: `GET /health` answers ok while the data file answers, and 503 when it does not. It shows no data and needs no sign-in. Met when both answers are seen.
- R11 (parent R1; parent C10; spine AD-18, AD-24): Safe answers: on an https origin, every response carries the security headers and the CSP. The store answers 421 to a foreign Host, 403 to a cross-site unsafe request, and 413 to a body past its limit. Met when each answer is seen.
- R12 (parent R1; spine Contract index, Web kernel and Database; AD-3, AD-6): Contracts complete: the one web kernel offers every request and response helper that AD-3 lists, and the database offers the re-entrant transaction that AD-6 describes. E02 and E03 then add routes and SQL rather than plumbing. Met when each helper and the nested transaction work in tests.

## Constraints

- C1 (parent C4, INV-4; AD-9): one catalog function decides "in stock" for every view. Nothing in E01 writes stock, apart from the development seed.
- C2 (parent C6, INV-6; AD-8): products and units are never deleted; hiding a product keeps it in the data file.
- C3 (parent C8, INV-8; AD-1, AD-5, AD-21): the store is one process, started as `node src/main.ts` with no build step. Every table is STRICT in the one data file. Photos are rows in that file, never files on disk.
- C4 (parent C10, INV-10; AD-20, AD-24): the app speaks plain HTTP behind the TLS proxy. Security headers and Secure flags switch on whenever `PUBLIC_ORIGIN` is https.
- C5 (parent C11): every E01 story is bound by three sets of rules: the spine's ADs that bind all stories (AD-1..AD-7, AD-18, AD-20, AD-23..AD-25); E01's own ADs (AD-8, AD-9, AD-11 for room only, AD-15 for the runner, AD-21, and AD-22 for `backup()`); and the Consistency conventions. E01 installs only `typescript` and `@types/node` (AD-2); `nodemailer` arrives with E02.

## Done when

- On a development store set up with `init` and `seed:dev`, a shopper finds every visible seed product under its kind and opens it. The shopper sees its photo, its short text, and each unit's price in the store's currency with its in-stock state. A hidden product appears nowhere, and its page answers not found (PRD E01).
- From a fresh checkout, `npm ci` and then `npm run check` pass with no browser, no network and no settings file. HTTP-level tests prove the following (spine Capability map):
  - INV-4: an out-of-stock unit shows as such;
  - INV-6: a hidden product is not shown;
  - INV-8: the store boots on one file;
  - `APP_ENV` fails closed.
- OKR-3: the store's own timing records give the p95 server time of shop requests, and on the seeded store it is within the Good band of 300 ms or less.
- OKR-6 hook: `GET /health` answers `200 ok` while the data file answers, and `503` when it does not.
- The kernel offers every helper that AD-3 lists, and the database offers AD-6's re-entrant transaction, so E03 starts without adding parsing, cookie, client-IP or transaction code.
- OKR-1 cannot be read until E02 creates orders.

## Boundaries

- The basket, checkout, order page, legal pages and test-mode banner belong to epic-buy-online. E01's shop layout leaves the footer slot for legal links and the banner slot empty, and the product page leaves room for the add-to-basket button (AD-11).
- Adding, editing and hiding products and uploading photos belong to epic-owners-catalog. E01 only reads the catalog, which `seed:dev` fills in development.
- Owner sign-in, the admin router and its path rules (AD-17) belong to epic-owners-catalog.
- Size labels belong to epic-sizes. E01 shows a unit's label when it has one, and seeds none.
- These belong to epic-run-and-keep: the owners' store health page, the backup job, Download backup, `restore`, the `migrate` command and the PID lock. E01 builds only `backup()` and the boot-time copy taken before migrations.
- Out: client script in the shop; third-party scripts, fonts or trackers (AD-3, A-38).

## References

- parent — _bmad-output/initiative-kettlebird-store/initiative-kettlebird-store.md, Requirements
- prd — _bmad-output/initiative-kettlebird-store/prd-kettlebird-store/prd-kettlebird-store.md, Epic map (E01 — Shop window)
- prd — _bmad-output/initiative-kettlebird-store/prd-kettlebird-store/prd-kettlebird-store.md, Journeys (UJ-1)
- prd — _bmad-output/initiative-kettlebird-store/prd-kettlebird-store/prd-kettlebird-store.md, Invariants
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, Invariants and decisions (AD-1..AD-25)
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, Consistency conventions
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, Stack
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, Structural seed and operations
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, Contract index
- architecture — _bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md, Capability map (E01 Shop window)

## Notes

- Assumption: interface text is English until OQ-1 settles the home country and its language. Because each face keeps its text in one file, the switch is a one-file change.
- Assumption: the epic's risk is medium. It is the skeleton every later epic stands on, so a wrong kernel, migration or in-stock rule spreads to all of them.
- Assumption: story 2 serves photos by id and hash whatever the product's visibility, until the open question below on hidden photos is settled.
- Open question: (owners, with Winston, at E03 inception) Should `/photos/…` answer 404 for a hidden product (INV-6), given that E03's back office shows the same photos? This blocks nothing in E01.
- Source conflict: who writes stock. The spine's Contract index puts "stock compare-and-set and decrement" in E01's catalog contract. AD-9 and the Capability map give E01 only the read side and the in-stock function: the compare-and-set comes with E03's edit form, and the decrement sits inside E02's confirmation gate. E01 follows AD-9 and the Capability map, so the conflict blocks nothing here. Winston should align the Contract index.
- Open question: (Sally, owners) Visual design and shop copy. No ux-system or ux-epic exists, so E01 ships plain, semantic, phone-width pages with the builder's layout and words. A UX pass may restyle them later. This blocks nothing in E01.
- Decision: 2026-12-01 (headless inception): no prd-epic. The PRD's E01 entry and saved notes, INV-4, INV-6, INV-8 and the spine settle how the shop window works for shoppers, its rules and its OKR-3 check. What remains open is presentation only.
- Decision: 2026-12-01 (headless inception): no arch-epic. The spine's AD-1..AD-25, Contract index and Capability map fix E01's contracts. Columns, indexes and shop routes beyond the reserved URL space are E01's own call (spine, Explicitly deferred decisions).
- Decision: 2026-12-01 (headless, on the requester's instruction to skip specialist follow-ups unless one blocks E01): no ux-epic before slicing. The gap is the Open question above.
- Decision: 2026-12-01 (slicing): there are three chunky stories in one code lane (kernel, db, settings, shop face), built in the order 1, 2, 3. Each story waits on the one before, because it extends code that story creates.
  - Story 1 carries the skeleton together with the first visible slice, as the requester asked. It is the largest, at roughly 700–850 changed lines without tests, above the 500-line guide. To trim it, the refusal of a newer data file moved to story 3, next to the copy taken before migrations.
  - Stories 2 and 3 are each about 500 lines.
  - R12 is shared across the three stories:
    - story 1 builds `html` and `SafeHtml`, the not-found and error responses, and the re-entrant transaction;
    - story 2 builds file responses and static files;
    - story 3 builds the request helpers, redirect and client IP.
- Decision: 2026-12-01 (headless): for the stock-writer Source conflict, E01 builds no stock writer apart from the dev seed, following AD-9 and the Capability map. Correcting the Contract index row is Winston's job.
- Decision: 2026-12-01 (headless; mechanics): a store with no settings fails closed. Boot creates and migrates the file, then exits non-zero and names `init`. `init` itself creates and migrates an empty path, and the test harness runs it.
- Decision: 2026-12-01 (slicing): AD-3 says the kernel is "built in E01's first story". Story 1 creates the kernel with the parts the listing uses, and stories 2 and 3 add the rest of AD-3's list. The kernel contract is therefore whole when E01 closes, before E03 starts. The reason is the requester's one-session story size. No AD rule changes; Winston may still prefer the literal reading.
- Decision: 2026-12-01 (headless): stories 1–3 are marked refined on the requester's instruction to run inception and write Refined Stories. No owner has reviewed them, and they rest on the draft PRD and the draft spine.
