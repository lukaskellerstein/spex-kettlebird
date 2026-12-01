# Architecture Research

**Domain:** Small online store catalog. A family loose-leaf tea shop (Kettlebird). One TypeScript web app on Node, one process, one SQLite file, runs on the developer machine.
**Researched:** 2026-12-01
**Confidence:** MEDIUM-HIGH overall. The patterns are standard e-commerce and SQLite practice. The runtime facts were checked by running them on this machine (Node 26.1.0, SQLite 3.53.0). The GSD seam rates the web sources LOW, so every claim that comes only from a web source is marked as such below.

---

## TL;DR (opinionated)

1. **One server-rendered modular monolith.** HTML is built on the server and plain forms do the work. No SPA, no separate API process, no client build. One `npm start` runs `node src/main.ts` directly. Node 26 strips TypeScript types itself, so there is no build step.
2. **Split *product* from *variant* from day one.** A product carries the merchandising: name, text, photo, category. A variant is the sellable unit with **price and stock**. In 001 every product has exactly one variant. In milestone 009 teas get three (50 g / 100 g / 250 g), and teapots and cups keep one. The basket (002) and orders (003) point at `variant_id`, so 009 needs no rewrite. This is the Shopify "default variant" model.
3. **Money is an integer in haléře.** Stock is an integer quantity, not a boolean. The "In stock" label is worked out from the quantity when the page is built.
4. **Everything the owners would lose lives in the one SQLite file, product photos included.** Photos go in as BLOBs, served by an `/images/:id` route. Use the rollback journal (`journal_mode=DELETE`), not WAL. Ship a `npm run backup` command built on `node:sqlite`'s `backup()`. This keeps the "one data file to back up" promise true in 007, when the owners start uploading photos.
5. **Organise by feature module** (`catalog/`, later `basket/`, `checkout/`, `orders/`, `payments/`, `admin/`). Each module owns its tables and SQL. Other modules call its service functions and never its tables.
6. **Build order:** runnable shell, then DB + migrations + schema, then seed loader, then catalog read model, then catalog page + images, then ops (backup, e2e, owner README).

---

## Standard Architecture

### System Overview

```
                    Browser (visitor; later the two owners under /admin)
                                     │  HTTP (HTML pages, form POSTs, images, CSS)
                                     ▼
┌──────────────────────────────────────────────────────────────────────────┐
│                     ONE Node process  (node src/main.ts)                  │
├──────────────────────────────────────────────────────────────────────────┤
│  WEB LAYER  (router + middleware + views)                                 │
│  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌──────────────────┐ │
│  │ catalog      │ │ image route  │ │ static /css  │ │ (002+) basket,   │ │
│  │ routes+views │ │ /images/:id  │ │  /assets     │ │ checkout, admin  │ │
│  └──────┬───────┘ └──────┬───────┘ └──────────────┘ └────────┬─────────┘ │
├─────────┼────────────────┼───────────────────────────────────┼───────────┤
│  APPLICATION / DOMAIN LAYER  (feature modules, plain TS functions)        │
│  ┌──────▼───────────────────────────┐   ┌────────────────────▼─────────┐ │
│  │ catalog service                   │◄──│ (002+) basket / checkout /   │ │
│  │  - getCatalogPage()               │   │ orders / payments / admin    │ │
│  │  - groups, stock state, prices    │   │ call catalog *service* only  │ │
│  └──────┬───────────────────────────┘   └──────────────────────────────┘ │
│  shared: money (haléře ↔ "1 290 Kč"), html escaping, config, errors       │
├─────────┼────────────────────────────────────────────────────────────────┤
│  DATA ACCESS LAYER                                                        │
│  ┌──────▼───────────┐ ┌──────────────────┐ ┌───────────────────────────┐ │
│  │ catalog repo     │ │ image repo       │ │ db: connection, pragmas,  │ │
│  │ (all SQL here)   │ │                  │ │ tx(), migration runner    │ │
│  └──────┬───────────┘ └────────┬─────────┘ └─────────────┬─────────────┘ │
└─────────┼──────────────────────┼─────────────────────────┼───────────────┘
          ▼                      ▼                         ▼
   ┌──────────────────────────────────────────────────────────────┐
   │ data/kettlebird.db  (ONE file: schema, products, variants,    │
   │                      photos; later baskets, orders, owners)   │
   └──────────────────────────────────────────────────────────────┘
          ▲  (first start only, when the DB is empty)
   ┌──────┴───────────────────────────┐        ┌──────────────────────────┐
   │ seed/catalog.json + seed/images/ │        │ npm run backup →          │
   │ (in repo, versioned)             │        │ backups/kettlebird-<ts>.db│
   └──────────────────────────────────┘        └──────────────────────────┘
```

### Component Responsibilities

| Component | Responsibility (owns) | Typical implementation | Talks to |
|-----------|----------------------|------------------------|----------|
| **Composition root** (`src/main.ts`) | Startup order: config, open DB, migrate, seed if empty, build app, listen. The only place that wires things together. | ~40 lines of TS. `createApp(deps)` is a separate function so tests can inject an in-memory DB. | db, seed, web app |
| **Config** (`src/config.ts`) | Port, host (`127.0.0.1`), DB path, seed path. Read once from env with defaults. | Plain object; no config library. | everyone (read-only) |
| **DB connection** (`src/db/connection.ts`) | Opens the one SQLite file and sets pragmas (`foreign_keys`, `journal_mode=DELETE`, `busy_timeout`). Exposes the `tx()` helper. **The only file that imports `node:sqlite`.** | `new DatabaseSync(path)` from `node:sqlite` (built in, no native addon). | migrations, repos |
| **Migration runner** (`src/db/migrate.ts` + `src/db/migrations/NNN_*.sql`) | Takes the schema forward with numbered SQL files, tracked by `PRAGMA user_version`. Each migration runs in one transaction. | ~30 lines; no migration library. | connection |
| **Seed loader** (`src/seed/`) | Validates `seed/catalog.json`, loads photos from `seed/images/`, inserts categories, products, variants and images **only when the DB has no products**. | A TS function, called at startup and from `npm run seed:reset` (dev only). | catalog repo / image repo (writes) |
| **Catalog repository** (`src/catalog/catalog.repo.ts`) | All SQL for `category`, `product`, `variant`. Returns typed rows. | Prepared statements; one joined query for the catalog page. | connection |
| **Image repository** (`src/images/image.repo.ts`) | Stores and reads photo bytes plus content type and hash. | `image` table with a BLOB column. | connection |
| **Catalog service** (`src/catalog/catalog.service.ts`) | Builds the catalog *read model*: groups in display order, visible products only, "in stock" worked out from the quantities, display price. **No SQL and no HTML.** | Pure functions over repo rows; the easiest part to unit-test. | catalog repo, money |
| **Money** (`src/shared/money.ts`) | Integer haléře as the single type. `formatCzk()` is the only formatter. | `Intl.NumberFormat('cs-CZ', { style: 'currency', currency: 'CZK' })`. | service, views |
| **Web layer** (`src/web/`, `src/catalog/catalog.routes.ts`, `*.view.ts`) | HTTP routing, request parsing, HTML rendering, layout, static assets, the image route, 404/500 pages. | A small router (Hono is the likely pick; see STACK.md). Views are tagged-template HTML with auto-escaping. | services only (never repos) |
| **Backup script** (`scripts/backup.ts`) | Writes a consistent copy of the live DB to `backups/kettlebird-YYYYMMDD-HHMM.db`. | `backup(db, path)` from `node:sqlite` (online backup API). | DB file |

---

## Recommended Project Structure

```
kettlebird/
├── package.json              # "start": "node src/main.ts", "backup", "seed:reset", "test", "test:e2e"
├── tsconfig.json             # noEmit, erasableSyntaxOnly, strict (type-check only; Node runs .ts)
├── .nvmrc / engines          # node >= 26.1 (node:sqlite + type stripping)
├── README.md                 # for the two owners: start, stop, back up, restore
├── seed/
│   ├── catalog.json          # sample teas, teapots, cups: category, name, text, price, stock, photo file
│   └── images/               # seed photos (already resized, <= ~150 KB each)
├── data/                     # gitignored; created on first start
│   └── kettlebird.db         # THE data file
├── backups/                  # gitignored; output of `npm run backup`
├── public/                   # static assets that are part of the app, not data
│   └── styles.css
├── scripts/
│   └── backup.ts
├── src/
│   ├── main.ts               # composition root: config → db → migrate → seed-if-empty → listen
│   ├── app.ts                # createApp({ db }) → router with all modules mounted (testable)
│   ├── config.ts
│   ├── db/
│   │   ├── connection.ts     # only importer of node:sqlite; pragmas; tx()
│   │   ├── migrate.ts        # PRAGMA user_version runner
│   │   └── migrations/
│   │       └── 001_catalog.sql
│   ├── shared/
│   │   ├── money.ts          # Halere type, formatCzk()
│   │   └── html.ts           # html`` tagged template with escaping, raw()
│   ├── web/
│   │   ├── layout.view.ts    # page shell: <head>, header, footer
│   │   └── errors.ts         # 404 / 500 pages
│   ├── seed/
│   │   ├── seed.schema.ts    # validates catalog.json (fail loudly on bad seed)
│   │   └── seed.ts           # seedIfEmpty(db), resetAndSeed(db) [dev only]
│   ├── images/
│   │   ├── image.repo.ts
│   │   └── image.routes.ts   # GET /images/:id → bytes, ETag, Cache-Control
│   └── catalog/
│       ├── catalog.types.ts  # Category, Product, Variant, CatalogPage read model
│       ├── catalog.repo.ts   # SQL
│       ├── catalog.service.ts# grouping, stock state, display price
│       ├── catalog.routes.ts # GET /
│       └── catalog.view.ts   # HTML for groups and product cards
│   # later milestones add sibling modules, same shape:
│   # basket/ (002)  checkout/ (003)  orders/ (003, later list)  payments/ (004)
│   # admin/ + auth/ (006, 007)
└── tests/
    ├── unit/                 # service + money + seed validation, against ':memory:' DB
    └── e2e/                  # Playwright: start app on temp DB + free port, assert the page
```

### Structure Rationale

- **Feature modules (`catalog/`, later `basket/` and the rest), not layer folders (`controllers/`, `models/`).** Each later milestone adds one folder and mounts one router. Nothing gets spread across shared layer folders. The modules match the spex notes 1:1, so a milestone reads as one directory diff.
- **`db/connection.ts` is the only file that imports `node:sqlite`.** The module is a release candidate (Stability 1.2). The latest Node docs already rename `DatabaseSync` to `Database` and deprecate the old name (DEP0210). Node 26.1.0 on this machine still exports only `DatabaseSync` (checked by running it). One import site means a rename is a one-line change. *(Node docs; checked locally)*
- **`seed/` sits at the repo root, apart from `src/`.** It is data the owners could read and edit. It is versioned, and it is not code.
- **`data/` and `backups/` are gitignored.** The live store data must never be committed. The repo carries only the seed.
- **`public/` holds app assets only (CSS, logo).** Product photos are *data*, so they live in the DB (see Pattern 4).
- **`app.ts` is separate from `main.ts`.** Tests and Playwright start the app with a temp DB on a free port without copying the startup logic. This matters because parallel worktrees on this machine fight over ports (`.claude/rules/worktree.md`).

---

## Architectural Patterns

### Pattern 1: Product / Variant split ("default variant")

**What:** Merchandising lives on `product`. Every sellable unit with its own price and stock is a `variant` row. A product with no options has exactly one variant. Shopify models it the same way: price and inventory are per variant, and a product with no options has one default variant. *(Shopify Admin API docs, web: LOW by seam, a widely used pattern)*

**When to use:** Always here. PROJECT.md says milestone 009 gives teas three sizes, each with its own price and stock, and teapots and cups have none. If price and stock sit on `product` in 001, 009 has to move them, and by then the basket (002) and orders (003) point at `product_id`. That is the rewrite the constraint forbids.

**Trade-offs:** In 001 every catalog read needs one join, and the variant table looks redundant. That is a small cost. The payoff is that 002, 003 and 009 all point at a stable `variant_id`.

**Example schema (`001_catalog.sql`):**
```sql
CREATE TABLE category (
  id        INTEGER PRIMARY KEY,
  slug      TEXT    NOT NULL UNIQUE,      -- 'green','black','oolong','herbal','teaware'
  name      TEXT    NOT NULL,             -- 'Green tea' … 'Teapots and cups'
  position  INTEGER NOT NULL UNIQUE       -- display order: 4 tea kinds, then teaware last
) STRICT;

CREATE TABLE image (
  id            INTEGER PRIMARY KEY,
  content_type  TEXT    NOT NULL,          -- 'image/jpeg' | 'image/webp' | 'image/png'
  sha256        TEXT    NOT NULL UNIQUE,   -- ETag + dedupe
  bytes         BLOB    NOT NULL
) STRICT;

CREATE TABLE product (
  id           INTEGER PRIMARY KEY,
  slug         TEXT    NOT NULL UNIQUE,
  category_id  INTEGER NOT NULL REFERENCES category(id),
  name         TEXT    NOT NULL,
  description  TEXT    NOT NULL,           -- the "short text"
  image_id     INTEGER REFERENCES image(id),
  is_visible   INTEGER NOT NULL DEFAULT 1 CHECK (is_visible IN (0,1)),  -- 006/007 "hide a tea"
  position     INTEGER NOT NULL DEFAULT 0
) STRICT;

CREATE TABLE variant (
  id            INTEGER PRIMARY KEY,
  product_id    INTEGER NOT NULL REFERENCES product(id) ON DELETE CASCADE,
  label         TEXT,                      -- NULL in 001 (single variant); '50 g' etc. in 009
  price_halere  INTEGER NOT NULL CHECK (price_halere >= 0),
  stock_qty     INTEGER NOT NULL DEFAULT 0 CHECK (stock_qty >= 0),
  position      INTEGER NOT NULL DEFAULT 0
) STRICT;
CREATE INDEX variant_product ON variant(product_id);
```
Leave 009's columns (e.g. `size_grams`) out of 001. Adding a column then is a one-line migration. The *shape* (price and stock on variant) is what must be right now.

### Pattern 2: Read model built in the service, not in the view or the SQL

**What:** The repository returns flat joined rows. The service turns them into a `CatalogPage` with groups in category order, each holding product cards: name, text, image URL, display price, `inStock` boolean. The view only renders that shape.

**When to use:** For every page. This is where the business rules for 001 live: out-of-stock products stay visible, teaware comes last, prices show in CZK. They can be unit-tested without HTTP or HTML.

**Trade-offs:** A few more types. In exchange, 009's "price from 129 Kč" and "in stock if any size is in stock" change one function.

**Example:**
```typescript
// catalog.service.ts
export type ProductCard = {
  slug: string; name: string; description: string;
  imageUrl: string | null;
  priceText: string;        // "129 Kč" now; "od 129 Kč" when several variants (009)
  inStock: boolean;         // any visible variant with stock_qty > 0
  variantIds: number[];     // basket (002) posts one of these
};
export type CatalogGroup = { slug: string; name: string; products: ProductCard[] };

export function buildCatalogPage(rows: CatalogRow[]): CatalogGroup[] {
  const groups = new Map<string, CatalogGroup>();      // rows arrive ORDER BY category.position
  const cards = new Map<number, ProductCard & { prices: number[] }>();
  for (const r of rows) {
    let g = groups.get(r.category_slug);
    if (!g) groups.set(r.category_slug, g = { slug: r.category_slug, name: r.category_name, products: [] });
    let c = cards.get(r.product_id);
    if (!c) {
      c = { slug: r.product_slug, name: r.product_name, description: r.description,
            imageUrl: r.image_id ? `/images/${r.image_id}` : null,
            priceText: '', inStock: false, variantIds: [], prices: [] };
      cards.set(r.product_id, c); g.products.push(c);
    }
    c.variantIds.push(r.variant_id);
    c.prices.push(r.price_halere);
    c.inStock ||= r.stock_qty > 0;
    c.priceText = c.prices.length > 1 ? `od ${formatCzk(Math.min(...c.prices))}` : formatCzk(c.prices[0]);
  }
  return [...groups.values()];
}
```

### Pattern 3: Integer minor units for money, one formatter

**What:** Store `price_halere INTEGER` (1 Kč = 100 haléřů). Never use floats and never store formatted strings. `formatCzk()` is the only place a number becomes text.

**When to use:** Every price, and later every basket total, order line and payment amount. Payment providers take amounts in minor units, so 004 can hand them over unchanged.

**Trade-offs:** The seed and back office have to convert koruna to haléře on input. Put that conversion at the edges (seed validation, admin form parsing).

**Checked on this machine:** `Intl.NumberFormat('cs-CZ', {style:'currency', currency:'CZK', maximumFractionDigits: 0}).format(1290)` returns `"1 290 Kč"`, and **both spaces are U+00A0 (no-break space)**. Playwright text assertions written with a normal space will fail. Use a regex or normalise the whitespace in tests (see PITFALLS).

```typescript
// shared/money.ts
export type Halere = number & { readonly __brand: 'Halere' };
const fmt = new Intl.NumberFormat('cs-CZ', { style: 'currency', currency: 'CZK', minimumFractionDigits: 0, maximumFractionDigits: 2 });
export const formatCzk = (h: number) => fmt.format(h / 100);
export const korunaToHalere = (kc: number) => Math.round(kc * 100) as Halere;
```

### Pattern 4: The single file holds all data, photos included

**What:** Product photos are stored as BLOBs in the `image` table and served by `GET /images/:id` with `ETag` = sha256 and `Cache-Control: public, max-age=31536000, immutable`. The URL changes when the photo changes, for example `/images/:id?v=<sha8>`. The seed loader reads `seed/images/*.jpg` into the table.

**When to use:** Here, because "one data file to back up" is an explicit owner constraint (PROJECT.md). From 007 on, the owners upload photos. If uploads went to a `data/images/` folder, the backup would become "a file *and* a folder", and a restored DB could point at photos that are gone.

**Trade-offs:** The DB file grows by the photo bytes. With tens to low hundreds of products, resized to about 100–200 KB each, that is a few tens of MB, which is trivial. SQLite's own measurements show reads of BLOBs up to about 100 KB are *faster* from the DB than from separate files. Above that, files win a little, which does not matter at this scale. *(sqlite.org/intern-v-extern-blob.html, web: LOW by seam, first-party SQLite docs)* Resize photos before they go in: the seed photos now, uploads in 007.

### Pattern 5: Synchronous SQLite with an explicit `tx()` helper

**What:** `node:sqlite` is synchronous and has no transaction helper. Wrap `BEGIN IMMEDIATE … COMMIT/ROLLBACK` once and use it for every multi-statement write: seeding, and later the stock decrement at checkout.

**When to use:** Seed now; checkout (003) and admin (007) later. In one Node process a synchronous transaction cannot interleave with another request. Checkout's "check stock, decrement, create order" becomes atomic with no locking design at all.

**Trade-offs:** Queries block the event loop. At this size they take microseconds, so this does not matter.

```typescript
// db/connection.ts
import { DatabaseSync } from 'node:sqlite';           // the ONLY import site
export type Db = DatabaseSync;

export function openDb(path: string): Db {
  const db = new DatabaseSync(path, { timeout: 5000 }); // foreign keys are ON by default in node:sqlite
  db.exec(`PRAGMA journal_mode = DELETE;`);            // keep all committed data in the one file
  return db;
}

export function tx<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try { const out = fn(); db.exec('COMMIT'); return out; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}
```

### Pattern 6: Migrations via `PRAGMA user_version`

**What:** Migrations are numbered `.sql` files. On startup, run every file whose number is above `user_version`, each in a transaction, then set `user_version`.

**When to use:** From 001. The owners will hold a real DB with real orders by 003. Every later milestone (002 baskets, 003 orders, 007 admin users, 009 sizes) must change the schema *forward* without wiping data. "Delete the DB and re-seed" stops being an option the moment the back office exists.

**Trade-offs:** No down-migrations. A backup before migrating stands in for them, so the startup migrator should take an automatic backup before it applies anything.

```typescript
// db/migrate.ts
export function migrate(db: Db, dir: string) {
  const current = (db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version;
  const files = readdirSync(dir).filter(f => /^\d{3}_.*\.sql$/.test(f)).sort();
  for (const f of files) {
    const n = Number(f.slice(0, 3));
    if (n <= current) continue;
    tx(db, () => { db.exec(readFileSync(join(dir, f), 'utf8')); db.exec(`PRAGMA user_version = ${n}`); });
  }
}
```

### Pattern 7: Server-rendered HTML with escaped templates, and no build step

**What:** Views are TS functions that return HTML through an `html` tagged template that escapes every interpolation. Hono's `html` helper works, or a 20-line local one. Node 26 runs `.ts` files directly.

**Why not JSX:** Checked on this machine: `node file.ts` works, but Node 26.1.0 rejects `.tsx` (JSX) and `enum` without a build or loader. JSX views would add `tsx`/esbuild to the start command. Tagged templates keep `npm start` = `node src/main.ts`. *(checked locally)* If STACK.md picks JSX anyway, the architecture is the same, but the start command needs a loader.

**When to use:** Every page. In 001 there is nothing interactive. In 002, "add to basket" is a `<form method="post">`, which works without JS. Add a sprinkle of JS later only where it clearly helps.

**Trade-offs:** No component reactivity. Nothing in milestones 001–010 needs it.

---

## Data Flow

### Startup Flow (the owners' "one command")

```
npm start
  → node src/main.ts
      → config (PORT default 3000, HOST 127.0.0.1, DB_PATH data/kettlebird.db)
      → mkdir data/ ; openDb()                       (creates file if missing)
      → migrate()                                    (001_catalog.sql on first run)
      → seedIfEmpty()  — only if SELECT COUNT(*) FROM product = 0
            validate seed/catalog.json → read seed/images/* → tx(insert categories, images, products, variants)
      → createApp({ db }) → listen → log "Kettlebird is running at http://localhost:3000"
```

### Request Flow: the catalog page (001)

```
GET /
  → router → catalog.routes  (no parsing needed)
      → catalogService.getCatalogPage()
          → catalogRepo.listVisible()      one SQL query:
              SELECT … FROM product p
              JOIN category c ON c.id = p.category_id
              JOIN variant  v ON v.product_id = p.id
              WHERE p.is_visible = 1
              ORDER BY c.position, p.position, p.name, v.position
          ← flat rows
          → buildCatalogPage(rows)           grouping, inStock, priceText (formatCzk)
      ← CatalogGroup[]
  → catalogView(groups) → layout(…) → HTML string
← 200 text/html

GET /images/42?v=ab12cd34
  → imageRepo.get(42) → { content_type, sha256, bytes }
  → If-None-Match == sha256 ? 304 : 200 bytes, Cache-Control immutable
```

Data flows **one way**: DB → repo → service → view → HTTP. Views never call repos, and services never build HTML.

### Write Flows (later milestones; the 001 structure must allow them)

```
002 basket:    POST /basket {variant_id, qty} → basket.service → catalog.service.getVariants([id]) (price, stock, visible?)
               → basket.repo (basket keyed by anonymous cookie token; stores variant_id + qty, NOT price)
003 checkout:  POST /checkout → checkout.service → tx( re-read variants, check stock, decrement stock_qty,
               insert order + order_line with SNAPSHOT of name, label, unit price ) → email confirmation
004 payment:   order.status: pending_payment → paid (provider redirect/webhook) → shipped; cancelled releases stock
007 back office: POST /admin/products/:id → auth middleware → catalog.service.updateProduct()/setStock()/hide()
               (the SAME catalog module; admin is just another web entry point)
009 sizes:     migration adds size columns; teas get 3 variant rows; view shows a size picker
               basket/orders already use variant_id → unchanged
```

### Key Data Flows

1. **Seed → DB (once):** The seed file is the source of truth only until the DB has products. After that the DB is the truth. From 007 the owners' edits must never be overwritten by a restart.
2. **DB → catalog page (every request):** One query, worked out on every request. No cache layer; it is not needed at this size.
3. **DB → backup file (on demand):** `npm run backup` → `node:sqlite` `backup(db, 'backups/kettlebird-<ts>.db')` makes a consistent snapshot while the server runs. Restore = stop the server, copy the backup over `data/kettlebird.db`, start.

---

## Data Model Evolution Map (why 001's shape lets later milestones land without a rewrite)

| Milestone | Adds | Touches 001 tables? | Depends on 001 decision |
|-----------|------|--------------------|-------------------------|
| 002 Basket | `basket`, `basket_line(variant_id, qty)` | No (reads `variant`) | Stable `variant.id`; price on variant |
| 003 Checkout | `customer_order`, `order_line` (snapshots), email outbox | `variant.stock_qty` decremented in `tx()` | Integer stock; integer money; `tx()` |
| 004 Payment | `payment` (provider ref, status), order status | No | Integer haléře passed as-is to provider |
| 006/007 Back office | `owner` (2 rows, scrypt hash), `session`; admin routes | Writes `product`, `variant`, `image` via catalog service | `is_visible`; images in DB; migrations not reseed |
| Orders list / ship | order status + `shipped_at` | No | — |
| 009 Sizes | `variant.size_grams` (or similar), 3 variants per tea | Adds variant rows; view size picker | Product/variant split; service owns "in stock"/"from price" |

---

## Scaling Considerations

Kettlebird is a family shop on the developer machine. Scale here means product count and page weight, not users.

| Scale | Architecture adjustments |
|-------|--------------------------|
| 10–300 products, a few visitors at a time (the real target) | Everything above. One page, one query, no cache, no pagination. |
| 300–2,000 products | Per-category pages (`/tea/green`), `loading="lazy"` on images, maybe an in-memory cache of the catalog read model invalidated on admin writes. |
| Real traffic after go-live (not planned) | Still one process + SQLite. Turn on WAL **together with** the backup command (never a raw file copy), put a reverse proxy in front, add a CDN for `/images`. |

### Scaling Priorities

1. **First bottleneck: page weight from photos.** Large original photos (2–5 MB phone pictures) make the catalog slow long before SQLite or Node is the problem. Resize at seed and upload time; set `width`/`height` attributes; lazy-load below the fold.
2. **Second bottleneck: event-loop blocking from synchronous SQLite**, and only if a query gets accidentally expensive (N+1 inside a loop, a missing index on `variant.product_id`). Keep the one joined query and the index.

---

## Anti-Patterns

### Anti-Pattern 1: Price and stock columns on `product`

**What people do:** `product(name, price, in_stock)`, because 001 shows one price per product.
**Why it's wrong:** 009 gives teas three sizes, each with its own price and stock. By then the basket and order lines point at `product_id`. Moving price and stock means migrating live orders and rewriting 002 and 003.
**Do this instead:** `product` + `variant` from 001. Exactly one variant per product until 009.

### Anti-Pattern 2: Stock as a boolean `in_stock`

**What people do:** The 001 spec only asks "is it in stock", so it gets stored as a flag.
**Why it's wrong:** 003 has to decrement stock when an order comes in, and the owners "change stock" in 007, which is a number. A flag would be migrated away within two milestones.
**Do this instead:** `stock_qty INTEGER NOT NULL CHECK (stock_qty >= 0)`. "In stock" is worked out as `stock_qty > 0` in the service.

### Anti-Pattern 3: Floats or formatted strings for money

**What people do:** `price REAL` = 129.9, or store "129 Kč".
**Why it's wrong:** Rounding errors in totals (003) and payment amounts (004). Formatted strings cannot be summed.
**Do this instead:** `price_halere INTEGER`, with one `formatCzk()`.

### Anti-Pattern 4: Seeding on every start (or "drop and recreate")

**What people do:** `main.ts` truncates the tables and re-inserts the seed on each start, which is handy during development.
**Why it's wrong:** From 007 this silently erases the owners' price, stock and text changes. Without migrations, a schema change in 002 means wiping the DB.
**Do this instead:** `seedIfEmpty()` plus numbered migrations. Destructive reseeding only behind an explicit dev command (`npm run seed:reset`) that refuses to run if there are orders.

### Anti-Pattern 5: Photos as loose files beside the DB, or WAL mode with "copy the file" backups

**What people do:** Save uploads to `data/images/`. Turn on WAL for "performance" and tell the owners to copy `kettlebird.db`.
**Why it's wrong:** The backup is no longer one file. In WAL mode, committed transactions can sit in `kettlebird.db-wal`. SQLite's docs warn that separating the DB from its WAL can lose committed transactions or corrupt the copy, and WAL mode is *persistent* once set. *(sqlite.org/wal.html, sqlite.org/backup.html, web: LOW by seam, first-party docs)*
**Do this instead:** Photos in the DB, `journal_mode=DELETE`, and a `npm run backup` command built on the online backup API. Write it into the owners' README.

### Anti-Pattern 6: SPA + JSON API (or Next.js) for a catalog page

**What people do:** A React front end plus an API server, or a meta-framework with a build step.
**Why it's wrong:** Two build chains, a client bundle, hydration and an API contract. None of that is needed for a page of product cards. It also works against "two people, one command" and adds parts that 002–010 never need.
**Do this instead:** Server-rendered HTML and forms from one Node process, with progressive enhancement only where it clearly helps.

### Anti-Pattern 7: SQL in route handlers / modules reaching into each other's tables

**What people do:** `app.get('/', () => db.prepare('SELECT …'))`, and later the basket queries `variant` directly.
**Why it's wrong:** The "visible" rule (`is_visible = 1`) and the stock rule get copied into the catalog, basket, checkout and admin. 007's "hide a tea" then has to be fixed in four places.
**Do this instead:** Each module owns its SQL in its repo. Other modules call `catalogService.getVariants(ids)` and similar functions.

### Anti-Pattern 8: Category order and names hard-coded in the view

**What people do:** An `if` chain in the template: green, black, oolong, herbal, then teapots.
**Why it's wrong:** The order rule ("teaware after the four tea kinds") is a business rule. When it is spread through templates it is easy to break, and the seed and the view can disagree on names.
**Do this instead:** The `category` table with a `position` column, seeded from `catalog.json`. The query orders by it.

---

## Integration Points

### External Services

| Service | Integration pattern | Notes |
|---------|---------------------|-------|
| None in 001 | — | The catalog is fully self-contained. |
| Email (003) | SMTP or a provider API behind a `mailer` interface; dev implementation writes `.eml` files or logs | Use an outbox table so a failed send does not lose the order. Needs phase research. |
| Payment provider (004) | Redirect to the hosted payment page, plus a return URL and/or webhook | **There is no hosting, so the store runs on localhost and a provider webhook cannot reach it.** Plan for return-URL polling or a tunnel. Flag for 004 research. |

### Internal Boundaries

| Boundary | Communication | Notes |
|----------|---------------|-------|
| web routes ↔ services | Direct function calls with typed inputs and outputs | Routes parse and validate HTTP input; services hold the rules. |
| services ↔ repos | Direct calls; repos return plain row types | Only repos contain SQL. |
| repos ↔ `node:sqlite` | Through `db/connection.ts` only | Keeps the RC module and its coming `DatabaseSync`→`Database` rename in one file. |
| catalog ↔ basket/checkout/admin (later) | Catalog *service* functions (`getVariants`, `decrementStock` in a tx, `updateProduct`) | Catalog owns `product`, `variant`, `category`, `image`. |
| seed ↔ catalog | Seed uses catalog/image repos to insert | The seed file shape is validated; a bad seed stops startup with a clear message. |
| app ↔ tests | `createApp({ db })` factory; e2e starts `main.ts` with `DB_PATH` (temp file) and `PORT` env | Parallel worktrees: never hard-code port 3000 in tests. |

---

## Suggested Build Order (dependencies → roadmap phases)

```
1. App shell ──► 2. DB + migrations + schema ──► 3. Seed loader ──► 4. Catalog read model ──► 5. Catalog page + images ──► 6. Ops & verification
   (npm start,      (connection, tx, 001 SQL,      (catalog.json,      (repo query,              (routes, views, layout,     (backup cmd, owner README,
    config, app      user_version runner)            images → BLOBs,     buildCatalogPage,         /images route, CSS,         Playwright e2e on temp DB,
    factory, 404)                                    seedIfEmpty)         formatCzk, unit tests)    out-of-stock marking)       restore drill)
```

- **1 before 2:** `createApp({db})` and config shape how tests and the DB get injected.
- **2 before 3:** The seed needs the schema. Migrations exist from the very first table, so 002 never inherits a "recreate the DB" habit.
- **3 before 4/5:** The page has nothing to show without data, and the seed file *is* the 001 product list (success metric: "every product in the data shows on the page").
- **4 before 5:** All 001 business rules (grouping order, out of stock stays visible, CZK) sit in a pure function, unit-tested before any HTML exists.
- **6 last, but don't drop it:** "One command to start, one file to back up" is a stated requirement, so the backup command and README are 001 deliverables.

**For coarse granularity** (config: `granularity: coarse`), merge these into about 3 roadmap phases:
1. **Foundation:** app shell + DB/migrations/schema (product/variant/category/image) + seed loader. *Standard patterns, so little extra research needed. Main risk: getting the data model wrong; review it against 002/003/009 before building on it.*
2. **Catalog page:** read model + views + image route + styles. *Standard. The UI contract (card layout, "Out of stock" styling) may go through the UI phase.*
3. **Operate & verify:** backup/restore command, owner README, Playwright e2e for every success criterion. *Watch the U+00A0 in CZK text and port collisions between parallel worktrees.*

---

## Sources

- Node.js `node:sqlite` API docs: https://nodejs.org/api/sqlite.html. Stability 1.2 (release candidate since v25.7.0); `DatabaseSync`→`Database` rename (DEP0210/DEP0211) in latest docs; `backup()` returns a Promise and the source stays usable; constructor defaults (`enableForeignKeyConstraints: true`, `defensive: true`). *(seam: LOW; key facts checked by running them on Node 26.1.0, which exports `DatabaseSync, StatementSync, Session, constants, backup`, SQLite 3.53.0, no experimental warning)*
- SQLite backup docs: https://www.sqlite.org/backup.html. Online Backup API, `VACUUM INTO`; a raw copy of a live DB needs a lock. *(seam: LOW; first-party)*
- SQLite WAL docs: https://www.sqlite.org/wal.html. WAL is persistent; separating the DB from its `-wal` can lose committed transactions; `-wal`/`-shm` are removed on clean close. *(seam: LOW; first-party)*
- SQLite internal vs external BLOBs: https://www.sqlite.org/intern-v-extern-blob.html. BLOBs below about 100 KB are read faster from the DB than from files. *(seam: LOW; first-party)*
- Shopify Admin GraphQL `ProductVariant`: https://shopify.dev/docs/api/admin-graphql/latest/objects/ProductVariant. Price and inventory per variant; a product with no options has one default variant. *(seam: LOW)*
- Hono JSX / JSX renderer / Node adapter: https://hono.dev/guides/jsx, https://hono.dev/middleware/builtin/jsx-renderer, https://hono.dev/getting-started/nodejs. *(seam: LOW)*
- Checked on this machine (2026-12-01): Node 26.1.0 runs `.ts` directly, rejects `enum` and `.tsx`; `Intl.NumberFormat('cs-CZ', CZK)` gives `"1 290 Kč"` with U+00A0 spaces.

---
*Architecture research for: small store catalog (Kettlebird, milestone 001 "Store catalog")*
*Researched: 2026-12-01*
