# 001 Store catalog — design

Date: 2026-12-01. Status: approved by the owners on 2026-12-01.

## Why

Kettlebird is a small family business: two people. They sell loose-leaf tea,
and a few teapots and cups. Today a customer cannot see what is for sale, or
if it is in stock, without an email or a call. Every order goes by email or
phone into a notebook.

This spec is the first page of the store. It is also the app that every
later spec builds on: the basket (002), the checkout (003), the payment
(004), the back office (006, 007) and the sizes (009).

Sources:

- `IDEA.md` lines 1–11 and 25–27.
- The 001 note. It is the short spec stub that the owners gave on
  2026-12-01: why, what, not this, and five open questions with picks. Its
  content is in this design. The note is not a file in the repo.
- The design conversation on 2026-12-01. See "Decisions" below.

## Who it is for

- **Customers in Czechia.** They open one page and see what Kettlebird
  sells. The page talks to them in Czech.
- **The two owners.** They have no developer. They must be able to start
  the store, stop it, and back up its data with a few plain commands. They
  run it on the developer machine, a Mac. There is no Windows or Linux
  machine to support.

## Decisions

Decided by the owners:

| What | Decision | Where |
|:--|:--|:--|
| Technology | TypeScript on Node, with SQLite | the 001 note |
| No hosting, no go-live, in the whole project | The store runs on the developer machine. It is a test project. | the 001 note (list question 1=B) |
| Country and currency | Czechia, CZK | conversation, 2026-12-01 |
| Language of the page | Czech only | conversation, 2026-12-01 |
| Teapots and cups | Shown, in their own group after the four tea kinds | the 001 note's pick, confirmed |
| Out of stock | The item stays on the page, marked | the 001 note's pick, confirmed |
| Sample data | A seed file in the repo | the 001 note's pick, confirmed |
| The page | The sketch and rules in "The page" | conversation, 2026-12-01 |
| How to build it | Way B: Node + Hono + `node:sqlite` | conversation, 2026-12-01 |

Calls the designer made (the owners can still change them):

- Each tea sells in one pack with one weight until 009.
- Prices are stored in haléře.
- The owners' photos are owners' data. They live in `data/` and the backup
  copies them.
- The page has no contact details and no "how to order" text. The note does
  not list them, and the basket comes in 002.
- Later specs (002–010) add tables, pages and outgoing email. None of them
  hosts the store. So 001 does not plan for a server on the internet.

## Goals

1. A visitor sees every item on one page, in five groups, in this order:

   | Kind (code) | Heading on the page | Menu label |
   |:--|:--|:--|
   | `green` | Zelené čaje | Zelené |
   | `black` | Černé čaje | Černé |
   | `oolong` | Oolongy | Oolongy |
   | `herbal` | Bylinné čaje | Bylinné |
   | `teaware` | Konvice a šálky | Konvice a šálky |

2. Each item shows a photo, a name, a short text, a price in CZK, and if it
   is in stock.
3. Each tea shows its pack weight before the price: `100 g · 220 Kč`.
   Teapots and cups show only the price: `1 290 Kč`.
4. The two owners run the store with `npm start`, stop it with `Ctrl+C`, and
   back it up with `npm run backup`. A README tells them how, in plain words.
5. The code is a clean base for 002 to 010: the database can change its
   shape later without loss of the owners' data.

## Non-goals

- No basket, checkout or payment. They come in 002, 003 and 004.
- No sizes. Until 009, each tea sells in one pack with one weight.
- No back office. Nobody can add, change or hide an item from the page.
  That comes in 006 and 007.
- No hosting, no domain, no go-live. The store runs on the developer machine.
  It is a test project.
- No customer accounts, no page for each item, no search, no filter.
- No English version of the page.

## Anti-goals

These make the work a failure, even if the page looks right:

- **Anything that needs a developer to run it day to day.** No build step,
  no native module to compile, no extra service (Docker, Postgres, Redis).
- **A store that hides what is out of stock.** An item that is out of stock
  stays in its place on the page, marked.
- **Text from the data that reaches the page without HTML escaping.** In 007
  the owners type the texts. A `<` in a name must show as `<`.
- **Tests that touch the owners' data.** Tests use their own temporary
  database, and their own port.

## Constraints

- **Runtime:** Node 26 (this Mac has 26.1.0). Node runs `.ts` files directly
  by type stripping, and has SQLite built in as `node:sqlite` (SQLite
  3.53.0). Set `"engines": { "node": ">=26" }` in `package.json`.
- **Only erasable TypeScript.** Node removes the types and changes nothing
  else. So: no `enum`, no `namespace`, no parameter properties, no JSX.
  Relative imports end in `.ts`. Turn on `erasableSyntaxOnly`,
  `allowImportingTsExtensions`, `verbatimModuleSyntax`, `strict` and
  `noEmit` in `tsconfig.json`.
- **Runtime packages:** `hono` (4.13.x) and `@hono/node-server` (2.1.x).
  Nothing else.
- **Dev packages:** `typescript` (7.0.x), `@types/node`, `@playwright/test`
  (1.65.x).
- **Language:** the words that customers see are Czech, and the page has
  `<html lang="cs">`. Code, comments, tests and the README are in English.
- **Currency:** CZK. See "Prices" below.
- **Network:** the server listens on `127.0.0.1` by default, so other
  machines on the Wi-Fi cannot reach it. Port `3000` by default. Both can
  change through environment variables.
- **No client-side JavaScript.** The page is plain HTML and CSS from the
  server.

## Approaches

The owners chose TypeScript on Node with SQLite before this design. Inside
that, we looked at three ways:

| Way | Gives | Costs |
|:--|:--|:--|
| A — plain Node: `node:http`, `node:sqlite`, template strings | No runtime packages | Hand-made routing and escaping now; hand-made forms, cookies and login in 002–007 |
| **B — Node + Hono + `node:sqlite`** (chosen) | 2 small packages, no build step, escaped HTML templates, routing, forms, cookies and basic auth ready for later specs | One library to learn and to update |
| C — Next.js or Astro + `better-sqlite3` | Rich UI tools | Hundreds of packages, a build step, a native module to compile |

**Picked: B**, by the owners on 2026-12-01. A is fine for one page, but
002–007 need forms, sessions and a login, and hand-made HTML escaping is a
common cause of security holes. C solves problems this store does not have,
and adds things that can break for two people with no developer. Hono has
no dependencies of its own, and its `html` template escapes text by default.

## The page

One page at `GET /`. On a phone, the items sit in one column:

```
KETTLEBIRD                    Sypané čaje, konvice a šálky
Zelené · Černé · Oolongy · Bylinné · Konvice a šálky

ZELENÉ ČAJE
[foto]  Sencha Kagoshima                   100 g · 220 Kč
        Svěží a travnatá, z jihu Japonska.        Skladem
[foto]  Gyokuro  (photo dimmed)             50 g · 390 Kč
        Sladká, stíněná před sklizní.        Není skladem
ČERNÉ ČAJE …   OOLONGY …   BYLINNÉ ČAJE …
KONVICE A ŠÁLKY
[foto]  Litinová konvice 0,8 l                   1 290 Kč
```

On a wide screen, the items in a group sit in a grid of cards.

Rules:

- **Header:** the name `Kettlebird` and the line `Sypané čaje, konvice a
  šálky`.
- **Menu:** one link for each group that has items. A link jumps to its
  group on the same page (an anchor, for example `#zelene`).
- **Groups:** in the order of the table in Goals. A group with no items
  does not show, and its menu link does not show.
- **Order inside a group:** by name, A to Z, in Czech order. Use
  `Intl.Collator('cs')`. Czech order is not byte order: `ch` comes after
  `h`, and `č` comes after `c`.
- **An item:** photo, name, short text, the price line, and the stock label.
  The photo has the item name as its `alt` text.
- **Stock label:** `Skladem` when the stock is more than 0. `Není skladem`
  when the stock is 0, and the photo is dimmed. The page never shows the
  count.
- **No items at all:** the page shows `Zatím tu nic není.` (nothing here
  yet).
- **Unknown address:** any other path gives a 404 page in Czech, with a link
  back to the store.
- **Look:** calm and warm, like a small tea shop. A light background, dark
  text, one green accent, the system font. One small CSS file.

## Prices

- Store each price as a whole number of haléře (1 Kč = 100 haléřů) in
  `price_halere`. The payment services that 004 will use count in haléře.
- Show the price with `Intl.NumberFormat('cs-CZ', { style: 'currency',
  currency: 'CZK', trailingZeroDisplay: 'stripIfInteger' })`. Without
  `trailingZeroDisplay`, `Intl` shows `220,00 Kč`. Checked in Node 26.1.0:
  - A whole number of crowns shows no decimals: `220 Kč`, `1 290 Kč`.
  - Any other price shows two decimals: `219,50 Kč`.
  - The space before `Kč` and the thousands separator are non-breaking
    spaces, as `Intl` gives them. A price never breaks over two lines.
- One function does all price formatting, so 002–004 use the same one.

## Data

Everything that belongs to the owners lives in one folder, `data/`. It is in
`.gitignore`, so a code update never touches it:

```
data/
  kettlebird.db      the database
  photos/            one photo for each item
  backups/           made by npm run backup
```

An environment variable can change the place of `data/`, and the tests use
that.

Table `products`:

| Column | Type | Rule |
|:--|:--|:--|
| `id` | INTEGER | primary key |
| `slug` | TEXT | not null, unique, `a-z0-9-` only. Stable key, photo name and anchor id |
| `kind` | TEXT | not null, one of `green`, `black`, `oolong`, `herbal`, `teaware` |
| `name` | TEXT | not null, Czech |
| `description` | TEXT | not null, Czech, 1 or 2 short sentences |
| `price_halere` | INTEGER | not null, more than 0 |
| `pack_grams` | INTEGER | not null and more than 0 for a tea; null for `teaware` |
| `stock` | INTEGER | not null, 0 or more, default 0 |

Put the rules in the table as `CHECK` constraints, so that bad data cannot
get in, also not from 006 and 007 later.

**Schema changes.** Keep the schema version in `PRAGMA user_version`. Keep an
ordered list of migrations in code. On start, run every migration whose
number is higher than `user_version`, each one in a transaction, and then
set `user_version`. 001 has migration 1: create `products`. Later specs add
migrations; they never edit an old one.

## Sample data

- A seed file in the repo, `seed/products.json`, holds the sample items.
- The seed loads **only when the data file did not exist** before the start.
  So when the owners later delete all items (006), the samples do not come
  back.
- About 12 items: 2 or 3 in each of the 5 groups. Real tea names, Czech
  texts, believable CZK prices.
- At least 2 items are out of stock, in different groups.
- At least 1 item costs 1 000 Kč or more, so the page shows the thousands
  separator.
- Every item has a photo.

## Photos

- Each item has one photo at `data/photos/<slug>.jpg`. The page links it
  as `/photos/<slug>.jpg`, and the server serves it from `data/photos/`.
- The sample photos are simple drawings that the builder makes: a leaf in a
  color for each tea kind, the outline of a teapot or a cup. Square, about
  600 × 600 px, JPEG, less than 50 KB each. They are committed in
  `seed/photos/`.
- When the seed loads (a new data file), the app copies each drawing from
  `seed/photos/` to `data/photos/`. It never overwrites a file that is
  already there.
- **The owners can swap in a real photo:** save a JPEG with the same name in
  `data/photos/`, over the drawing. No code change, no restart. The README
  says how.
- Photos are owners' data, like the database. The backup copies them.

## Running it

| Command | What it does |
|:--|:--|
| `npm install` | First time only. Gets the packages. Needs the internet. |
| `npm start` | Runs `node src/server.ts`. Opens the database, runs migrations, loads the seed and its photos if the file is new, and serves `http://localhost:3000`. |
| `Ctrl+C` | Stops the store. It closes the database first. |
| `npm run backup` | Makes the folder `data/backups/kettlebird-YYYY-MM-DD-HHMM/` with `kettlebird.db` and `photos/` in it. The database copy uses the `node:sqlite` `backup()` call, so it is safe while the store runs. |

The README, for the two owners, on macOS:

- these four commands, and what they see when each one works
- how to put back a backup: stop the store, copy `kettlebird.db` and
  `photos/` from the backup folder into `data/`, start the store
- a warning that `data/backups/` is on the same disk: copy backups to
  another place (a USB stick or a cloud folder)
- how to swap a photo
- which Node version they need, and how to check it: `node --version`

## Tests

`npm test` runs all checks: the type check (`tsc --noEmit`), the unit tests
(`node:test`), and the page tests (Playwright, Chromium).

Unit tests:

- Price format: `22000` → `220 Kč`, `129000` → `1 290 Kč`, `21950` →
  `219,50 Kč`, with non-breaking spaces.
- Grouping: the 5 groups in order, Czech name order inside a group, an empty
  group left out.
- Migrations: a new database ends at the latest `user_version`. A second run
  changes nothing.
- Seed: it loads into a new file. It does not load when the file already
  exists, also when the table is empty.
- Seed photos: they are copied into an empty `data/photos/`. A photo that
  is already there is not overwritten.
- Every item in `seed/products.json` has a drawing in `seed/photos/`.
- The `CHECK` rules refuse bad rows: a tea without `pack_grams`, a negative
  stock, an unknown kind.
- Backup: the database copy opens and holds the same rows, and the photos
  folder holds the same files.

Page tests (Playwright, against a server on its own port with a temporary
database):

- The headings show in the order of the Goals table.
- A tea in stock shows its photo, name, text, `100 g · 220 Kč` and
  `Skladem`.
- A tea out of stock shows `Není skladem`.
- A teapot shows a price without a weight.
- A menu link jumps to its group.
- An item named `<b>Test</b>` shows those characters as text.
- An unknown path gives a 404 page in Czech.
- Every photo on the page loads (no broken image).

## Left to the builder

- The file layout. A suggestion: `src/server.ts` (start), `src/app.ts` (the
  Hono app, so tests can build it with any database), `src/db.ts`
  (open and migrations), `src/catalog.ts` (query, group and sort),
  `src/money.ts` (price format), `src/views/` (HTML), `src/backup.ts`.
- The names of the environment variables for the port, the host and the
  `data/` folder.
- The extra lines in `.gitignore`: at least `data/`, `test-results/` and
  `playwright-report/`.
- The exact seed items, texts and prices, inside the rules above.
- The drawings, the CSS, and the colors, inside the look above.
- SQLite settings such as the journal mode.
