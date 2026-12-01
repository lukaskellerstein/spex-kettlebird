# Phase 1: Seeded Catalog - Context

**Gathered:** 2026-12-01
**Status:** Ready for planning

<domain>
## Phase Boundary

Phase 1 is the walking skeleton of the store. It delivers four things:

1. `npm start` starts the store with one command, and prints the address, the
   absolute path of the data file and the product count (OPS-01).
2. On the first start, the store creates the one SQLite data file, runs
   migration 001, and loads the seed file once (DATA-01, DATA-02, DATA-03).
3. A plain page at `/` lists every product under five headings, in this order:
   Green, Black, Oolong, Herbal, Teapots and cups. Inside a group, products
   show in the owners' order (CAT-01, CAT-06).
4. Each product shows its name, its price in CZK with VAT and no decimals, and
   the text "In stock" or "Out of stock" (CAT-03, PRICE-01, STOCK-01).

The data model is ready for sizes (009), basket (002) and checkout (003) from
this phase on.

Not in this phase: photos, short texts, weight and price per kg on the page,
empty-group and empty-store states, contact line, phone layout, labels file
(all Phase 2). Backup, restore and the owner README (Phase 3).

</domain>

<decisions>
## Implementation Decisions

### Data in the first migration
- **D-01:** Migration 001 stores every card field now: kind, name, short text,
  photo, tea weight, price, stock. Phase 1 shows only the name, the price and
  the stock. Phase 2 then changes only the view, and needs no migration 002.
  The seed file format is set once, in this phase. — **Reversibility:** costly
  — after real data exists, a change to the 001 shape needs a numbered
  migration and a new seed format.
- **D-02:** The tea weight goes on the offer row (the `variant` row that holds
  price and stock), not on the product row. It is whole grams (`weight_g`, or a
  similar name). It is NULL for teapots and cups. In milestone 009, each size
  of a tea is one more offer row with its own weight, price and stock. —
  **Reversibility:** costly — a move to the product row needs a migration, and
  009 would then need a rewrite, which the data model constraint forbids.
- **D-03:** The price per kg is never stored. Phase 2 computes it from the
  price and the weight at display time, so the two never disagree.
- **D-04:** The data file stores only the final price with VAT included, as
  integer haléře. There is no VAT rate column in 001. If checkout (003) needs
  VAT rates (only if the owners pay VAT), 003 adds them with a migration.

### Seed products
- **D-05:** The seed has 12 products:

  | Group | Products | Out of stock |
  |:--|:--|:--|
  | Green | 3 | 1 |
  | Black | 3 | 0 |
  | Oolong | 2 | 0 |
  | Herbal | 2 | 1 |
  | Teapots and cups | 2 (1 teapot, 1 cup) | 0 |

  The two out-of-stock products sit in two different groups, so Phase 2 can
  check that each one keeps its place.
- **D-06:** Every tea is loose tea, sold in a **100 g pack**. Every tea has
  `weight_g: 100`. There are no 50 g packs in 001. (User's change to the
  proposal, which had 50 g and 100 g packs.) So the price per kg in Phase 2 is
  the pack price × 10. In 009, the 100 g pack becomes one of the three sizes.
- **D-07:** Teas cost about 150 to 650 Kč per 100 g pack. The teapot costs
  about 1 290 Kč and the cup about 390 Kč. At least one price is 1 000 Kč or
  more, so the thousands separator shows (`1 290 Kč`).
- **D-08:** Each product has a stock number (for example `12` or `0`). The page
  shows only "In stock" or "Out of stock", never the number.
- **D-09:** Names and texts: real tea names (for example Sencha, Darjeeling,
  Tie Guan Yin), with short texts in English. One or two herbal products have a
  Czech name with Czech letters, for example `Máta a meduňka`. This checks that
  UTF-8 works from the seed file to the page.
- **D-10:** Seed photos are free-license photos from Unsplash or Pexels. Each
  one is resized to about 150 KB before it goes into the repo. A `CREDITS.md`
  next to the photos lists the source of each photo. If the download fails,
  the fallback is a script-made picture: a colored tile with the product name.
  The photos go into the data file in this phase. The page shows them in
  Phase 2.
- **D-11:** The order of products in the seed file is the order inside each
  group on the page. The loader stores it as a position number 10, 20, 30, and
  so on, so the back office (007) can put a product in between later. The
  order of the groups is fixed: Green, Black, Oolong, Herbal, Teapots and cups.

### A bad seed product
- **D-12:** All or nothing. The loader checks the whole seed file first and
  lists every problem. If there is any problem, it loads nothing, and the
  store stops with a non-zero exit code. The store never starts with only part
  of the seed.
- **D-13:** The checks for each seed product:
  1. The kind is one of `green`, `black`, `oolong`, `herbal`, `teaware`.
  2. The price is a whole number of koruna above 0. `129.9`, `-5`, `0` and
     `"189"` (text) fail.
  3. The stock is a whole number, 0 or more.
  4. The name and the short text are not empty. Slugs are unique.
  5. A tea has `weight_g: 100`. A teapot or a cup has no weight.
  6. If a photo is named, the file exists and is at most 300 KB. A product
     with no photo is allowed (Phase 2 shows a placeholder).

  Each failed check prints the product (slug or position in the file), the
  field, the bad value, and what was expected.
- **D-14:** The seed file gives prices in whole koruna (`"price": 249`). The
  loader turns them into haléře (`24900`). The data file repeats the main rules
  as constraints (kind as a foreign key or CHECK, price `INTEGER CHECK > 0`,
  stock `INTEGER CHECK >= 0`, STRICT tables), so a later bad write fails too.
- **D-15:** Once the data file has products, a start does not read the seed
  file at all. It prints one line, for example
  `Seed not loaded: the data file already has 12 products`. So a broken seed
  file cannot stop a store that already has data.
- **D-16:** `npm run seed:reset` is dev only. It deletes all products and loads
  the seed again. Without `--yes`, it prints what it will delete and stops.

### Start behavior
- **D-17:** The store listens on `127.0.0.1:3000` by default. `HOST` and `PORT`
  change it. `HOST=0.0.0.0 npm start` lets a phone on the same Wi-Fi open the
  store.
- **D-18:** If the port is busy, the store stops with a plain message, for
  example:
  `Port 3000 is in use. Stop the other program, or start with PORT=3001 npm start.`
  It never takes another port without asking.
- **D-19:** The data file is `data/kettlebird.db` in the repo folder, and
  `data/` is gitignored. The path is resolved from the code location
  (`import.meta.url`), not from the current folder, so a start from another
  folder cannot create a second, empty store. `DB_PATH` changes it (tests use
  this with a temp file).
- **D-20:** The start prints these lines (wording may vary a little):

  ```
  Seed loaded: 12 products from seed/catalog.json     (first start only)
  Kettlebird is running at http://127.0.0.1:3000
  Data file: /Users/…/kettlebird/data/kettlebird.db
  Products: 12 (2 out of stock)
  Press Ctrl+C to stop.
  ```

  If the Node version is below 26.1, the store stops before this, with a
  message that names the version it needs.

### Carried forward (decided before this discussion, not asked again)
- Stack: Node 26 type stripping (no build step), `node:sqlite` `DatabaseSync`
  imported only in `src/db/connection.ts`, Hono ~4.13, `hono/html` templates.
- Data: integer haléře, STRICT tables, product and offer (`variant`) rows kept
  apart, stock as an integer quantity, migrations with `PRAGMA user_version`,
  `journal_mode=DELETE` (never WAL), photos as BLOBs in the data file.
- Seed loads only into an empty data file. No `is_visible` column in 001.
- Page labels are English. CZK with VAT, no decimals, formatted with
  `Intl.NumberFormat('cs-CZ', …)` (the output has U+00A0 spaces).

### Claude's Discretion
- How plain the Phase 1 page is. Default: semantic HTML (one heading per
  group, a list of products) with a very small stylesheet. The card layout
  comes in Phase 2.
- The exact 12 products, their texts, prices (inside the ranges in D-07), and
  stock numbers. The exact photos.
- Column names, seed JSON field names, slug format, and how the 5 groups get
  into the `category` table (migration data or seed).
- The exact wording of startup lines and error messages, if it keeps the
  content of D-12 to D-20.
- The seed file format (JSON is the research default: `seed/catalog.json`).

</decisions>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Scope and requirements
- `.planning/ROADMAP.md` § "Phase 1: Seeded Catalog" — goal and the 5 success
  criteria
- `.planning/REQUIREMENTS.md` — OPS-01, DATA-01, DATA-02, DATA-03, CAT-01,
  CAT-03, CAT-06, PRICE-01, STOCK-01 (Phase 1), and the Out of Scope table
- `.planning/PROJECT.md` — constraints (one process, one data file, sizes
  later, CZK) and the Key Decisions table
- `.planning/STATE.md` — accumulated decisions and blockers (the package weight
  blocker is now closed by D-01 and D-02)
- `IDEA.md` — the owners' own description of the whole store

### Stack and architecture
- `.claude/CLAUDE.md` § "Technology Stack" — versions, what to use, what not to
  use (no WAL, no `.tsx`, no `enum`, no `new Database()`)
- `.planning/research/STACK.md` — stack detail and the tsconfig
- `.planning/research/ARCHITECTURE.md` — module layout, schema sketch
  (`category`, `product`, `variant`, `image`), composition root, `tx()`,
  migration runner, seed loader. Note: it says to leave the weight out of 001.
  D-02 overrides that.
- `.planning/research/PITFALLS.md` — float money, silent empty DB, seed
  duplicates, WAL copy loss, busy timeout 0
- `.planning/research/FEATURES.md` — card anatomy, Czech unit price rule,
  anti-features
- `.planning/research/SUMMARY.md` — short version of all four

### Working rules
- `.claude/rules/worktree.md` — parallel worktrees can fight over a port, so
  tests use a temp data file and a free port

Spex note 001 is named as a source in `PROJECT.md`, but it is not in this
checkout. `PROJECT.md` and `REQUIREMENTS.md` already carry its content.

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- None. The repo has no app code yet (greenfield). It holds only `.planning/`,
  `.claude/` and `IDEA.md`.

### Established Patterns
- None yet. This phase sets the patterns that every later phase follows:
  layers (web → service → repository → `db/connection.ts`), `createApp({ db })`
  apart from `main.ts`, numbered migrations, integer money.

### Integration Points
- `src/main.ts` is the composition root: config → open DB → migrate → seed if
  empty → listen.
- `createApp({ db })` lets unit tests use a `:memory:` DB and lets e2e tests
  start the store with `DB_PATH` and `PORT`.
- The machine has Node v26.1.0 and Playwright 1.65.1.

</code_context>

<specifics>
## Specific Ideas

- A seed product could look like this (field names are illustrative):

  ```json
  {
    "kind": "green",
    "slug": "sencha-fukujyu",
    "name": "Sencha Fukujyu",
    "text": "Bright, grassy Japanese green tea with a sweet finish.",
    "photo": "sencha-fukujyu.jpg",
    "weight_g": 100,
    "price": 249,
    "stock": 12
  }
  ```

- The busy-port message names the port and the exact command to use another
  one.
- A test for success criterion 4 feeds the loader `129.9`, `-5` and `"189"` as
  prices, and an unknown kind, and expects a refusal that names each product.

</specifics>

<deferred>
## Deferred Ideas

- VAT rate per product (12 % tea, 21 % teaware): milestone 003, and only if the
  owners pay VAT.
- How the photo placeholder looks, and the card layout: Phase 2 (a
  `/gsd-ui-phase 2` can set it).
- A guard that stops `seed:reset` and restore while the store runs: the restore
  part is Phase 3. For `seed:reset`, the `--yes` flag is enough in 001.

</deferred>

---

*Phase: 01-seeded-catalog*
*Context gathered: 2026-12-01*
