# Pitfalls Research

**Domain:** Small online store catalog (family loose-leaf tea business), TypeScript on Node 26 with one SQLite file, run on the developer machine by two non-developers
**Researched:** 2026-12-01
**Confidence:** HIGH for the pitfalls marked "verified locally" (reproduced by running code on this machine's Node v26.1.0 / SQLite 3.53.0). MEDIUM for UX and Czech pricing points (single web sources or general knowledge, flagged inline). The research-plan seam rated every web-fetched source LOW. Each claim below is tagged with how it was checked.

**Phase names used below** (suggested; the roadmapper can rename them):
- **P1 Foundation**: app skeleton, one start command, data file location, schema and migrations
- **P2 Data and seed**: product data model (ready for sizes), seed file, photos
- **P3 Catalog page**: grouping, price display, stock display
- **P4 Operations**: backup, restore, runbook for the two owners

---

## Critical Pitfalls

### Pitfall 1: "Back up by copying the file" loses data or makes a corrupt copy

**What goes wrong:**
The owners are told "copy `kettlebird.db` to back it up". In WAL mode the newest writes live in `kettlebird.db-wal` and `kettlebird.db-shm` until a checkpoint. A copy of only the `.db` file while the app runs can be missing recent changes, or be corrupt. A copy taken mid-transaction can mix old and new pages. Restoring is just as dangerous. Copying a backup over the live file while the app is running, or leaving an old `-wal` next to the restored file, corrupts the database.

**Evidence (verified locally):** On Node 26.1.0 I opened a DB in WAL mode, created a table, inserted 50 rows, and copied only the `.db` file while the connection was open. The copy reported `no such table: p`. The whole table was gone from the backup. sqlite.org/howtocorrupt says a plain copy is only safe when no transaction is in progress, and the `-wal`/journal must be copied with it. It names `VACUUM INTO`, the backup API, and `sqlite3_rsync` as the safe ways to back up a live database.

**Why it happens:**
"One data file" is true for a closed database in rollback-journal mode. It is not true for an open WAL database. Developers turn on WAL because guides say to, and the "one file" promise quietly stops being true.

**How to avoid:**
- Ship a `backup` command (for example `npm run backup`) that calls `sqlite.backup(db, 'backups/kettlebird-YYYY-MM-DD-HHMM.db')` from `node:sqlite`, or `VACUUM INTO`. Both are safe while the app runs. The owners run that command. They do not copy files by hand.
- Better still, have the running app make a timestamped backup on start and once a day, keeping the last N copies. Then backups happen even if the owners forget.
- Ship a `restore <file>` command that refuses to run while the store is running. It replaces the DB and removes any stale `-wal`/`-shm` files.
- Pick the journal mode on purpose. At this store's write volume (a handful of writes per day), WAL brings no benefit. Using the default `DELETE` journal keeps "one file when stopped" literally true. Either mode is fine as long as the backup command is the only supported way to back up.
- Write a restore drill into the runbook: back up, restore to a scratch path, open it, count the products.

**Warning signs:**
- A `README` or runbook that says "copy the .db file".
- `-wal`/`-shm` files next to the DB and no backup script in `package.json`.
- Nobody has ever restored a backup.

**Phase to address:** P1 (choose the journal mode and data directory). P4 (backup and restore commands, a scheduled backup, the drill).

---

### Pitfall 2: Money stored or computed as floating-point koruna

**What goes wrong:**
Prices are stored as `129.9` (REAL) or as the string `"129,90 Kč"`, then multiplied and summed in JavaScript. `3 * 19.9` gives `59.699999999999996` (verified locally). The catalog looks fine in 001. Then the basket (002), checkout (003) and payment (004) produce totals that are off by a haléř, payment-provider amount mismatches, and rounding arguments with customers.

**node:sqlite trap (verified locally on 26.1.0):** a JavaScript `number` passed as a parameter is bound as **REAL** even when it is a whole number. Only a `bigint` binds as INTEGER. Results by column type:
- A column declared `price integer` (normal table): `129000` becomes an integer through type affinity, but `19.9` is **silently stored as REAL**.
- A column with no type: even `129000` is stored as REAL.
- A `STRICT` table with `price INTEGER`: `19.9` is **rejected** (`cannot store REAL value in INTEGER column`).

**Why it happens:**
Seed files are written by hand ("price": 129.90). SQLite's loose typing accepts anything. The bug only shows up once arithmetic starts, in a later milestone.

**How to avoid:**
- Store prices as **integer haléře** (1 Kč = 100 haléřů) in a column like `price_halere INTEGER NOT NULL CHECK (price_halere >= 0)` in a **`STRICT`** table. Use whole koruna only if the owners confirm they will never price in haléře. Haléř coins are gone (cash totals round to whole koruna), but non-cash prices may still carry haléře (CNB; MEDIUM). Integer haléře keep both options open.
- Make the currency explicit, either as one constant `CZK` or a `currency TEXT NOT NULL DEFAULT 'CZK'` column. Never infer it from formatting.
- Validate the seed with a schema check: price must be an integer. Reject `129.9` and `"129,90"` when the seed loads.
- Keep one `formatPrice(halere)` function. No component does its own formatting.
- Prices shown to Czech consumers are final prices including VAT. Store the VAT-inclusive price, and do not add VAT logic in 001 (MEDIUM, general knowledge of Czech price law; confirm before checkout in 003).

**Warning signs:**
- `REAL`, `NUMERIC`, `DECIMAL`, or no type on a price column. Any table without `STRICT`.
- `toFixed(2)` or `Math.round(x * 100)` scattered through the code.
- `SELECT typeof(price_halere) FROM product` returns anything other than `integer`.

**Phase to address:** P2 (schema and seed validation). Add a test in P3 that formatting is correct.

---

### Pitfall 3: Stock and price attached to the product, so sizes (009) force a rewrite

**What goes wrong:**
001 has one price and one stock per product, so the obvious schema is `product(id, name, kind, price, in_stock)`. Milestone 009 gives every tea three sizes (50 g, 100 g, 250 g), each with its own price and stock. Teapots and cups have no sizes. Price and stock now have to move to another table. Every query, the basket (002), and the order lines (003) built on `product.price` must change. Any orders already saved point at the wrong thing.

**Why it happens:**
YAGNI applied to the one dimension the project has already said is coming. PROJECT.md says the 001 data model "must not block this".

**How to avoid:**
- From day one, model a **sellable unit** (variant/SKU) table: `product(id, slug, kind, name, text, photo, sort_order)` and `variant(id, product_id, label NULL, price_halere, stock_qty)`. In 001 every product has exactly one variant with `label = NULL`. In 009 teas get three variants and teapots and cups keep one. Nothing gets rewritten.
- Store **stock as a quantity** (`stock_qty INTEGER NOT NULL CHECK (stock_qty >= 0)`), not as a boolean. "In stock" is derived as `stock_qty > 0`. Orders (003) and the back office (007) need quantities. A boolean cannot be decremented.
- Write down the product-level stock rule now, so 009 does not have to invent it: a product is "in stock" if **any** of its variants is in stock. Product-level price display later is "from X Kč" (lowest variant price).
- Give products a stable `slug` (for example `sencha-kagoshima`) that never changes. Later milestones (basket, orders, URLs) reference it. Auto-increment ids that change when the DB is re-seeded break those references.

**Warning signs:**
- `price` or `in_stock` columns on the `product` table.
- `in_stock BOOLEAN` anywhere.
- No unique `slug`/`sku` column.

**Phase to address:** P2 (data model). Have the P2 plan-checker confirm that 009 needs only new rows, not schema changes, to add sizes.

---

### Pitfall 4: A typo in a product's kind makes the product vanish from the page

**What goes wrong:**
The page renders five fixed groups: green, black, oolong, herbal, then "Teapots and cups". A seed entry with `"kind": "Oolong"`, `"oolong "`, `"puerh"` or `"white"` matches none of them. The product never renders, and no error is raised. This directly breaks the 001 success metric: "every product in the data shows on the page".

**Why it happens:**
Kind is free text, and the page iterates over a hard-coded list of groups instead of over the data.

**How to avoid:**
- Constrain kind in the DB: `kind TEXT NOT NULL CHECK (kind IN ('green','black','oolong','herbal','teaware'))`. Or use a `kind` lookup table with a foreign key, which `node:sqlite` enforces by default (`enableForeignKeyConstraints` defaults to true).
- Keep the group order and display names ("Green tea", ..., "Teapots and cups") in one place: a `kind` table with `sort_order`, or one constant shared by the seed validator and the page.
- Add an acceptance test that the number of product cards on the page equals `SELECT count(*) FROM product WHERE visible = 1`. The Playwright test reads the count from the DB, not from a hard-coded number.
- Decide what an empty group shows (hide the heading, or show "Nothing here right now"). Then test it.

**Warning signs:**
- Kind compared with `===` against string literals in templates.
- The seed has kinds the page does not know about, and nothing complains.

**Phase to address:** P2 (constraint and seed validation). P3 (the count-equality test).

---

### Pitfall 5: The app silently creates a new empty database ("the shop is empty!")

**What goes wrong:**
The DB path is relative (`./data/kettlebird.db`) and resolved against the current working directory. If the store is started from another folder, from another git worktree, or by a launcher that sets a different working directory, SQLite **creates a new empty file** there. If startup then auto-seeds an empty DB, the store comes up with sample products instead of the real catalog. The owners think their data is gone, and their next backup copies the wrong file.

**Evidence (verified locally):** opening `new DatabaseSync('<nonexistent path>')` silently creates an empty DB with zero tables.

**Why it happens:**
SQLite's default open mode is read-write-create. Relative paths feel natural during development. This repo also uses several git worktrees, and each one has its own `data/` folder.

**How to avoid:**
- Resolve the DB path from the app's own location (`new URL('../data/kettlebird.db', import.meta.url)`) or from one `KETTLEBIRD_DATA` setting. Never resolve it from `process.cwd()`.
- At startup, **print the absolute DB path**, the product count, and the time of the last backup, for example `Kettlebird running at http://localhost:3000 — data: /Users/.../data/kettlebird.db (12 products)`.
- Separate "first-run init" from "normal start". A normal start must fail loudly if the DB is missing (check `fs.existsSync` before opening). Seeding needs an explicit command (`npm run seed`), or happens only when the DB does not exist yet *and* the user confirms.

**Warning signs:**
- Several `kettlebird.db` files in the repo tree.
- The product count at startup is not what the owners expect.
- `git status` shows an untracked `.db` in an odd folder.

**Phase to address:** P1.

---

### Pitfall 6: The seed overwrites real data, or duplicates it on every start

**What goes wrong:**
In 001 the seed file is the only source of data, so "run the seed on every start" looks harmless. Two failure modes follow:
1. **Duplicates.** The seed does a plain `INSERT` with no unique key, so every restart adds the products again and the page shows each tea three times.
2. **Clobbering, which arrives later.** Once the back office (006/007) lets the owners change price and stock, an upserting seed run on start silently resets their prices and stock to the seed values.

**Why it happens:**
The seed is treated as part of startup instead of a one-time import. There is no stable natural key to upsert on.

**How to avoid:**
- Seed by a stable key (`slug`), in a single transaction, and make it idempotent. Running it twice gives the same DB.
- Seed **only into an empty database**, by default through an explicit command. Record the run in a `meta` table (`seeded_at`, seed file hash) and print a warning if someone reruns it against a DB with data.
- Keep test data out of the real DB. Tests use a temporary DB file (or `:memory:`) built from the same seed.
- Validate the whole seed before writing anything: unique slugs, known kinds, integer prices, non-negative stock, existing photo files, non-empty text. Fail with an error that names the bad entry.

**Warning signs:**
- The seed runs inside the server's startup code path.
- No `UNIQUE` constraint on `slug`.
- The product count grows after a restart.

**Phase to address:** P2. In the 006/007 roadmap, add a note to revisit the seed-on-start behavior.

---

### Pitfall 7: Product photos break the "one data file to back up" promise, or leak private data

**What goes wrong:**
In 001 the photos ship in the repo, which is fine. But the back office (007) will let the owners upload photos. If uploads go to a `public/uploads/` folder, there are now **two** things to back up, and the runbook's "back up one file" is quietly wrong. Other common photo failures:
- **Phone photos of 4–12 MB** served at full size. The catalog page downloads tens of MB, and every image has to be scaled in the browser.
- **EXIF metadata.** Phone photos taken at the family home carry GPS coordinates. A public store page would publish the owners' home location. Rotation stored only in EXIF makes photos appear sideways.
- **macOS filename quirks.** The macOS filesystem is case-insensitive and may store Czech diacritics in decomposed (NFD) form. `Čaj-Sencha.JPG` works on the Mac and breaks on Linux or after a git round-trip. URLs with diacritics have to be encoded.
- **Missing photo.** A seed entry pointing at a file that does not exist renders a broken-image icon.

**Why it happens:**
Photos look like static assets, but in a store they are business data that the owners create.

**How to avoid:**
- Decide in P2 where owner-created photos will live, so 007 does not have to make that call. The recommended choice is to **store photos as BLOBs in SQLite** (one resized JPEG/WebP per product, about 100–300 KB). That keeps "one data file" true. SQLite reads small blobs efficiently, and a catalog of a few dozen products is well within comfortable size. If photos instead go into a folder, the backup command must archive the folder and the DB together.
- In 001, let the seed import photos from the repo through the same path the back office will use later (resize, strip EXIF, normalize orientation). Then there is only one photo code path. Note that resizing in pure Node needs an image library, and `sharp` is a native dependency (see Pitfall 9). Pre-resizing the seed photos once and committing small files is the simpler option for 001.
- Use ASCII, lowercase, slug-based photo names (`sencha-kagoshima.webp`). Never use the original filename.
- Require `alt` text: the product name, or a short description from the seed.
- Seed validation fails if a photo is missing or larger than a limit (for example 500 KB).

**Warning signs:**
- Image files over 1 MB in the repo.
- `exiftool` shows GPS tags on committed photos.
- An `uploads/` folder that the backup does not cover.

**Phase to address:** P2 (photo pipeline and storage decision). Back-office milestones 006/007 inherit it.

---

### Pitfall 8: The database file is reachable over HTTP, or tracked in git

**What goes wrong:**
- The DB file sits inside the folder served as static files (`public/`, or the project root served by a careless static handler). Then `GET /kettlebird.db` downloads the whole store. Later that file contains customer names, addresses and emails (003), which makes it a personal-data leak under GDPR. Path traversal in a hand-written photo route (`/photos/..%2F..%2Fdata%2Fkettlebird.db`) has the same effect.
- The DB is committed to git. A `git pull`, `git checkout` or `git stash` then **replaces the live database file underneath the running app**. That is the "overwrite a database file without deleting its hot journal" corruption that sqlite.org warns about. It also puts customer data into git history.

**How to avoid:**
- Put the DB in `data/`, outside any served directory, and add `data/` and `*.db*` to `.gitignore` in P1.
- Serve photos only through a route that looks the product up by slug and streams its blob or a whitelisted file. Never map URL paths straight onto filesystem paths.
- Bind the server to `127.0.0.1` by default. It runs on a developer laptop, and binding `0.0.0.0` exposes it to every café or office Wi-Fi network.

**Warning signs:**
- `git ls-files | grep '\.db'` returns anything.
- `curl localhost:3000/data/kettlebird.db` returns something other than 404.
- The startup log says it is listening on `0.0.0.0`.

**Phase to address:** P1.

---

### Pitfall 9: The app cannot be started by non-developers after a Node update, or without a build step

**What goes wrong:**
The promise is "one process to start". Common ways it breaks:
- **Native SQLite drivers.** `better-sqlite3` (now 13.2.0) compiles native code. Every new Node major has historically lacked prebuilt binaries until a new release shipped (for example, 11.10.0 had none for Node 24). The install then falls back to `node-gyp`, which needs Python and the Xcode command-line tools. Owners who update Node through Homebrew get `NODE_MODULE_VERSION` mismatch errors at the next start (LOW, web sources; a well-known pattern).
- **Build steps.** `tsc` must run before `npm start`, and a stale `dist/` serves old code.
- **Node API drift in `node:sqlite` (verified locally).** The current Node 26 docs (v26.14) document `new Database(...)` and mark `DatabaseSync` as a deprecated alias. The machine runs **v26.1.0, where `Database` does not exist** (`typeof Database === 'undefined'`). Code copied from current docs crashes on this machine. `node:sqlite` is Stability 1.2 (Release candidate), not Stable.
- **Native TypeScript limits (verified locally).** Node 26 runs `.ts` files directly, but only "erasable" syntax. An `enum` fails to parse. Code that relies on `enum`, `namespace` or parameter properties breaks the no-build start.

**Why it happens:**
Developers test on their own environment. The owners' "one command" is never tested from a fresh checkout.

**How to avoid:**
- Prefer **built-in `node:sqlite`** over native drivers (no compile step, nothing to rebuild on Node upgrade). Use `DatabaseSync`, which exists in all 26.x versions, inside one small `db.ts` wrapper, so a later rename touches one file.
- Run TypeScript directly with Node's type stripping. Set `"erasableSyntaxOnly": true` and `"verbatimModuleSyntax": true` in `tsconfig.json`, so `tsc --noEmit` catches non-erasable syntax. Use `tsc` only to type-check, never to build.
- Pin the Node version: `"engines": {"node": ">=26.1 <27"}`, an `.nvmrc`, and a **startup check** that prints a human-readable message if the Node version is wrong.
- Keep runtime dependencies minimal, ideally zero native ones.
- Acceptance test for P1: from a fresh clone, `npm ci && npm start` works and prints the URL. Do this in a clean worktree.

**Warning signs:**
- `node-gyp`, `prebuild-install` or `install` scripts in `npm ls` output.
- A `dist/` folder.
- The README has more than three steps.

**Phase to address:** P1.

---

### Pitfall 10: "database is locked" when the owners open the DB in a GUI tool

**What goes wrong:**
Until the back office exists (006/007), the owners or the developer will be tempted to fix a price or stock count in "DB Browser for SQLite" or TablePlus. DB Browser keeps a write transaction open until "Write Changes" is clicked. Meanwhile any write from the app (later: orders) fails at once with `database is locked`.

**Evidence (verified locally):** `node:sqlite` has a **busy timeout of 0 by default**. With another connection holding a write lock, an insert failed after 0 ms. With `{ timeout: 300 }` it waited about 328 ms before failing.

**How to avoid:**
- Open the DB with `timeout: 5000` (busy timeout) in the one `db.ts` wrapper.
- In 001 the app only reads, but set the pattern now. Keep write transactions short, and use `BEGIN IMMEDIATE` for read-modify-write (stock decrement in 003).
- In the runbook, tell the owners not to edit the DB in a GUI while the store is running. Before 007 exists, the supported way to change data is "edit the seed file, then run the re-import command", or a small CLI.
- Never put the live DB in iCloud Drive (including macOS "Desktop & Documents" sync), Dropbox, Google Drive or a network share. Sync clients copy, rename and replace files independently of the `-wal` file, which is the corruption pattern sqlite.org describes. Back up *to* those places with the backup command; do not run the store *from* them. At startup, warn if the DB path contains `Mobile Documents`, `Dropbox` or `CloudStorage`.

**Warning signs:**
- The repo checkout lives under `~/Documents` or `~/Desktop` on a Mac with iCloud Desktop & Documents turned on.
- Intermittent `SQLITE_BUSY` in the logs.

**Phase to address:** P1 (DB wrapper settings, path warning). P4 (runbook).

---

## Moderate Pitfalls

### Pitfall 11: CZK formatting looks wrong, or tests are flaky on invisible spaces

**What goes wrong (verified locally):**
- `Intl.NumberFormat('cs-CZ', {style:'currency', currency:'CZK'}).format(1290)` gives `1 290,00 Kč`, with two decimals by default. Czech shops normally show `1 290 Kč`. Use `minimumFractionDigits: 0` and `maximumFractionDigits: 2`, or 0 if prices are whole koruna.
- Both the thousands separator and the space before `Kč` are **U+00A0 (no-break space)**. A unit test such as `expect(formatPrice(129000)).toBe('1 290 Kč')`, typed with a normal space, fails. This is correct behavior (the price never wraps between "1 290" and "Kč"), so keep the no-break spaces and write tests with ` `. Playwright's `toHaveText` collapses whitespace, but plain string equality does not.
- Without a locale (`toLocaleString()`), or with `en-US`, the output is `CZK 1,290.00`, which looks foreign on a Czech store.
- ICU/CLDR updates have changed formatting output before (for example, CLDR 42 changed English time formatting to use U+202F). Snapshot tests of formatted prices can break on a Node upgrade. Test against a helper that builds the expected string, or keep a small number of explicit cases.

**Prevention:** One `formatPrice(halere: number)` helper with the locale hard-coded to `cs-CZ`, `<html lang="cs">` (if the store language is Czech, see Gaps), and unit tests with explicit ` `.

**Phase to address:** P3.

### Pitfall 12: Out of stock shown only by color, or hidden or sorted away

**What goes wrong:**
- The product is greyed out with no text. Color-blind users, screen readers and quick scanners miss it. The requirement says the product must be **marked "Out of stock"** in text.
- A developer "helpfully" filters out products where `stock_qty = 0`, or sorts them to the bottom of the page. That contradicts the requirement that the product stays visible, and it changes the group order the owners expect.
- Showing raw quantities ("3 left") reveals inventory and creates pressure that nobody asked for. 001 only needs in stock or out of stock.
- Baymard found that when users are only told an item is out of stock, about 30% leave to look elsewhere (Baymard, 2017, updated 2025; LOW, single source). For later milestones, consider a short line such as "Back in stock soon — write to us" instead of a dead end. That is outside 001.

**Prevention:** The stock badge is a text element ("Out of stock" / "In stock") with a stable `data-testid`. Products keep their seed `sort_order` whatever their stock. The Playwright test asserts that an out-of-stock seed product is visible and has the text.

**Phase to address:** P3. Make sure P2 seeds at least one out-of-stock product in each of two groups, so the state can be tested.

### Pitfall 13: The page shows stale stock or prices

**What goes wrong:** The catalog is pre-rendered at build time, cached in memory, or cached by the browser (`Cache-Control: max-age`) with no invalidation. After a re-seed (001) or a back-office change (007), visitors see old stock. This is the worst kind of bug for a store that "shows if we have it in stock".

**Prevention:** Render the catalog page per request from SQLite. At this scale it takes microseconds. Serve the HTML with `Cache-Control: no-cache`. Cache photos for a long time, but with a content hash or version in the URL so a replaced photo is fetched again.

**Phase to address:** P3.

### Pitfall 14: No migration mechanism, so "fix" means "delete the DB and re-seed"

**What goes wrong:** In 001 the schema changes often and "delete the DB, re-seed" works. Once real data exists (owner edits in 007, orders in 003), that habit destroys it. Adding sizes in 009 is exactly such a schema change.

**Prevention:** From the first commit, use numbered SQL migration files applied in order and tracked with `PRAGMA user_version`. Each migration runs in a transaction, and the app takes an automatic backup before applying any migration. No ORM is needed. A 30-line runner is enough and is easier to understand than a framework.

**Phase to address:** P1.

### Pitfall 15: The process dies, and the owners cannot tell whether the store is running

**What goes wrong:** The store runs in a terminal tab. Closing the lid, the tab, or a crash on a bad request stops it, and nobody notices. Port 3000 is taken by another app (or another worktree's dev server), so startup fails with `EADDRINUSE`, which non-developers cannot read.

**Prevention:** Translate known startup errors into one plain-language line: port in use (and which port to try), DB missing, wrong Node version. Make the port configurable. A `/health` page or the startup banner shows the URL, the data path and the product count. Running it as a background service (for example a `launchd` agent) is a later "hosting" concern, explicitly out of scope for 001. Write it down as a known limitation in the runbook.

**Phase to address:** P1 (error messages, port). P4 (runbook).

---

## Minor Pitfalls

### Pitfall 16: Czech diacritics mangled
**What goes wrong:** Texts such as "Zelený čaj", "Kč" or "Šálky" show as mojibake because of a missing `<meta charset="utf-8">`, or a seed file saved in Windows-1250 by an editor.
**Prevention:** Always send `Content-Type: text/html; charset=utf-8`. The seed loader rejects non-UTF-8 input. Seed one product with diacritics in every text field and check it in the Playwright test.

### Pitfall 17: Product text rendered as raw HTML
**What goes wrong:** Seed text (and later, owner-entered text from 007) is inserted with `innerHTML` or an unescaped template, so one `<` breaks the page. Once the back office exists, this is also stored XSS.
**Prevention:** Use an escaping template system (JSX/TSX server render or escaped tagged templates) and treat product text as plain text. If formatting is wanted later, allow a tiny Markdown subset, not HTML.

### Pitfall 18: Seed photos and texts treated as placeholder content forever
**What goes wrong:** "Lorem ipsum" texts and stock photos stay in the seed. The page passes tests but does not show what the business sells.
**Prevention:** The seed uses realistic Czech product names and prices in a believable range (for example 50 g of tea at 90–400 Kč). Flag in the runbook that the seed is sample data until 007.

### Pitfall 19: Group heading wording and order drift from the requirement
**What goes wrong:** Headings get pluralized or renamed ad hoc ("Herbal teas" versus "Herbal"), or "Teapots and cups" ends up first because of alphabetical sorting.
**Prevention:** Order and labels come from one table or constant with an explicit `sort_order`. The test asserts the exact order: green, black, oolong, herbal, "Teapots and cups".

---

## Technical Debt Patterns

| Shortcut | Immediate Benefit | Long-term Cost | When Acceptable |
|----------|-------------------|----------------|-----------------|
| `price` and `in_stock` columns on `product` | Simplest 001 schema | Rewrite of the schema, queries, basket and order lines in 009 | Never. PROJECT.md explicitly requires the model to allow sizes |
| Prices as REAL / JS floats | No conversion code | Haléř-level errors in totals from 002 onward | Never |
| Seed on every start | Zero-step setup | Duplicates now; overwritten owner edits after 007 | Only if it is idempotent *and* only runs into an empty DB |
| "Delete DB and re-seed" instead of migrations | Fast schema iteration | Data loss once real data exists | Only before the first migration file exists, which should be the first commit |
| Photos as loose files in `public/` | Easy to serve | Second backup target, EXIF leaks, oversized images | Acceptable for repo-shipped seed photos in 001 if they are pre-resized and EXIF-stripped. Decide the storage approach before 007 |
| Hand-copy backups | No code | Silent data loss (Pitfall 1) | Never as the documented procedure |
| `better-sqlite3` instead of `node:sqlite` | Mature, Stable API | Native rebuild on every Node major; needs a compiler toolchain on the owners' machine | Only if a needed `node:sqlite` feature is missing (none known for this scope) |

## Integration Gotchas

There are no external services in 001. The "integrations" are the OS, the filesystem and the tools the owners touch.

| Integration | Common Mistake | Correct Approach |
|-------------|----------------|------------------|
| SQLite file plus backup | Copying the `.db` while running (WAL) | `sqlite.backup()` / `VACUUM INTO` through an `npm run backup` command |
| iCloud, Dropbox, Google Drive | Live DB inside a synced folder | Live DB in a local `data/` folder; only backups go to cloud folders |
| Time Machine | Assuming it is a valid DB backup | It snapshots the live file at an arbitrary moment, so keep the app's own timestamped backups in `backups/`, which Time Machine then copies safely |
| DB GUI tools (DB Browser, TablePlus) | Editing while the store runs; uncommitted write transaction | Busy timeout of 5 s; runbook says to stop the store first; prefer seed re-import or CLI |
| git | Committing `*.db` or `uploads/` | `.gitignore` both in P1 |
| Node upgrades (Homebrew) | Native module ABI mismatch; `node:sqlite` API rename | Built-in `node:sqlite` behind a wrapper; `engines` field plus a startup version check |
| Phone camera photos | Full-size, EXIF GPS, rotation | Resize, strip metadata and normalize orientation on import |

## Performance Traps

The scale is a few dozen products and a handful of visitors, so most performance advice does not apply. Only these matter:

| Trap | Symptoms | Prevention | When It Breaks |
|------|----------|------------|----------------|
| Full-size photos | Page weighs tens of MB, slow on mobile | Resize to about 800 px wide, WebP/JPEG about 100–300 KB, `loading="lazy"`, explicit `width`/`height` | As soon as there are about 10 phone photos |
| Re-opening the DB per request | Wasted file handles; lock errors | One `DatabaseSync` instance per process, prepared statements reused | Any concurrency |
| N+1 queries for variants (after 009) | One query per product | One query joining product and variant, grouped in code | Not a real problem below about 1,000 products, but cheap to do right |
| Synchronous SQLite blocking the event loop | Not noticeable | Acceptable: `DatabaseSync` queries on a tiny DB take microseconds | Not at this scale |

## Security Mistakes

| Mistake | Risk | Prevention |
|---------|------|------------|
| DB file under a served static directory | Whole DB downloadable; later includes customer personal data (GDPR) | DB in `data/` outside the web root; test that `/data/kettlebird.db` returns 404 |
| Photo route maps the URL to a file path | Path traversal reads any file, including the DB | Look photos up by slug or id, never by a raw path |
| EXIF GPS in product photos | Publishes the family's home location | Strip metadata on import; check with `exiftool` in CI or the seed validation |
| Server listens on `0.0.0.0` | Store (and, after 006, the admin) exposed on public Wi-Fi | Bind `127.0.0.1` by default |
| Unescaped product text | Broken page now; stored XSS once the back office exists | Escaping templates; text is plain text |
| Backups lying around unencrypted in cloud folders (from 003 on) | Customer data leak | Note in the runbook for 003; not relevant while there is only catalog data |

## UX Pitfalls

| Pitfall | User Impact | Better Approach |
|---------|-------------|-----------------|
| Out of stock shown by color only | Users try to order something unavailable; accessibility failure | Text badge "Out of stock" plus a visual style |
| Out-of-stock products hidden or moved to the bottom | Contradicts the requirement; regular customers cannot find their tea | Keep the seed order; mark it, do not move it |
| `1 290,00 Kč` or `CZK 1,290.00` | Looks foreign or careless | `1 290 Kč` with `cs-CZ` and no decimals for whole koruna |
| Price and "Kč" wrapping onto separate lines | Reads as two values | Keep U+00A0 from `Intl`; never replace it with a normal space |
| Missing or blurry photos, no alt text | Product looks unfinished; screen readers say "image" | Validate photos in the seed; alt = product name |
| Mixed weight units in text ("50g", "50 g", "0,05 kg") | Confusing before sizes even exist | Seed text style guide: Czech style `50 g` |
| Empty group heading shown | Looks broken | Hide empty groups, or show a deliberate message; test it |

## "Looks Done But Isn't" Checklist

- [ ] **Catalog shows all products:** Often a product with an unknown kind is missing. Verify the rendered card count equals the DB product count (test reads both).
- [ ] **Out of stock:** Often only greyed out, or filtered away. Verify that a seeded out-of-stock product is visible with the text "Out of stock".
- [ ] **Prices:** Often REAL values in the DB, or `,00` on screen. Verify `SELECT DISTINCT typeof(price_halere)` returns only `integer`, the tables are `STRICT`, and screen text matches `1 290 Kč`.
- [ ] **Data model ready for sizes:** Often price and stock sit on `product`. Verify a dry-run migration in P2 that adds three variants to one tea, with no schema change to `product`.
- [ ] **One command to start:** Often only works in the developer's shell. Verify a fresh clone in a new worktree: `npm ci && npm start` prints the URL, the absolute data path and the product count.
- [ ] **Back up one file:** Often there is no backup command, or it hand-copies a WAL DB. Verify `npm run backup` while the app is running, then restore into a scratch copy and check the product count.
- [ ] **Restore:** Often never tested. Verify that restore refuses to run while the store is running and removes stale `-wal`/`-shm` files.
- [ ] **Seed:** Often duplicates on rerun. Verify that running the seed twice leaves the product count unchanged, and that the seed refuses to run against a DB with data unless forced.
- [ ] **Photos:** Often large files or EXIF data. Verify all seed photos are under 500 KB, have no GPS tags, and have alt text.
- [ ] **DB not exposed:** Verify `curl -i localhost:<port>/data/kettlebird.db` returns 404 and `git ls-files` has no `*.db`.
- [ ] **Wrong working directory:** Verify that starting from another directory uses the same DB (or fails loudly) and does not create a new empty one.

## Recovery Strategies

| Pitfall | Recovery Cost | Recovery Steps |
|---------|---------------|----------------|
| Corrupt or incomplete hand-copied backup | HIGH if it is the only copy | Run `PRAGMA integrity_check` on the copy; try `.recover` in the `sqlite3` CLI; fall back to an older timestamped backup. This is why the backup command must keep several generations |
| Live DB corrupted by a restore over a running app | MEDIUM | Stop the app, delete the `-wal`/`-shm` files, restore the last good backup, run `integrity_check` |
| Prices stored as REAL | LOW in 001, HIGH after orders exist | Migration: `UPDATE ... SET price_halere = CAST(round(price * 100) AS INTEGER)`, then move to a `STRICT` table. Do it before 002 |
| Price and stock on `product` (no variants) | LOW in 001, HIGH after 003 | Migration creating one variant per product and copying price and stock. Easy now, painful once orders reference products |
| Duplicates from the seed | LOW | Add `UNIQUE(slug)`, delete duplicates keeping the lowest id, make the seed idempotent |
| Empty DB created at the wrong path | LOW if noticed | Find the real DB (the startup banner prints its path), fix path resolution, delete the stray file |
| Native module ABI mismatch after a Node upgrade | LOW for the developer, HIGH for the owners | `npm rebuild`, or move to `node:sqlite` so this cannot happen |

## Pitfall-to-Phase Mapping

| Pitfall | Prevention Phase | Verification |
|---------|------------------|--------------|
| 1. Unsafe file-copy backup / restore | P1 (journal mode, data dir), P4 (commands, drill) | Backup while running, then restore and count; restore refuses while running |
| 2. Float money / REAL prices | P2 | `STRICT` tables; `typeof(price_halere)='integer'`; seed rejects `129.9` |
| 3. Price and stock on product (blocks sizes) | P2 | Schema review: `variant` table exists; dry-run of adding 3 sizes needs no DDL on `product` |
| 4. Unknown kind makes a product vanish | P2 (CHECK/FK), P3 (count test) | Playwright: card count == DB count; bad kind in seed fails validation |
| 5. Silent empty DB at the wrong path | P1 | Start from another cwd: same DB or a loud failure; banner prints the absolute path |
| 6. Seed duplicates or clobbers | P2 | Seed twice gives the same count; seed refuses a non-empty DB |
| 7. Photos: size, EXIF, second backup target | P2 | Size and EXIF checks in seed validation; storage decision recorded in PROJECT.md Key Decisions |
| 8. DB served over HTTP or committed | P1 | `curl` returns 404; `.gitignore` covers `data/`, `*.db*`; bound to 127.0.0.1 |
| 9. Not runnable by non-developers (native build, build step, Node drift) | P1 | Fresh-clone `npm ci && npm start`; no native deps; `tsc --noEmit` with `erasableSyntaxOnly` |
| 10. Lock errors, synced folders | P1 (busy timeout, path warning), P4 (runbook) | Wrapper sets `timeout`; startup warns on iCloud or Dropbox paths |
| 11. CZK formatting and NBSP | P3 | Unit tests with ` `; no `,00` |
| 12. Out-of-stock display | P3 | Playwright: out-of-stock product visible with text, order unchanged |
| 13. Stale stock and prices | P3 | Change stock in DB, reload, and the page reflects it without a restart |
| 14. No migrations | P1 | `PRAGMA user_version` set; migration runner with a pre-migration backup |
| 15. Process or port opacity | P1, P4 | Port in use gives a readable message; runbook covers start, stop and check |

## Sources

- Local verification on this machine (Node v26.1.0, bundled SQLite 3.53.0), executed during this research. HIGH, reproduced directly:
  - WAL-mode `.db`-only copy while open produced a DB with `no such table`.
  - `node:sqlite` binds JS numbers as REAL. `price integer` columns silently keep `19.9`; `STRICT` rejects it.
  - Busy timeout defaults to 0 (`database is locked` after 0 ms).
  - Opening a non-existent path silently creates an empty DB.
  - `Database` export is absent on 26.1.0 (only `DatabaseSync`). No ExperimentalWarning is emitted.
  - Node 26 type stripping rejects `enum`.
  - `Intl.NumberFormat('cs-CZ', CZK)` gives `1 290,00 Kč` with U+00A0 separators; `en-US` gives `CZK 1,290.00`.
- [Node.js `node:sqlite` documentation (v26.14)](https://nodejs.org/api/sqlite.html): Stability 1.2 Release candidate; `Database` with `DatabaseSync` as deprecated alias (DEP0210); `timeout`, `enableForeignKeyConstraints`, `readBigInts`; `sqlite.backup()` returns a Promise, overwrites the target, and works on a live DB. Seam tier LOW (webfetch), key points confirmed locally.
- [SQLite: How To Corrupt An SQLite Database File](https://www.sqlite.org/howtocorrupt.html): live-copy hazards, the need to copy `-wal`/journal together, `VACUUM INTO` / backup API / `sqlite3_rsync` as safe methods, hot-journal and file-replacement hazards, network-filesystem locking. Seam tier LOW (webfetch), official source, WAL-copy hazard reproduced locally.
- [better-sqlite3 troubleshooting](https://github.com/WiseLibs/better-sqlite3/blob/master/docs/troubleshooting.md) and [issue #1382](https://github.com/WiseLibs/better-sqlite3/issues/1382): missing prebuilds for new Node ABIs, node-gyp fallback failures. npm registry: latest 13.2.0, `engines: node >=22`. LOW.
- [Baymard Institute: Handling out-of-stock products](https://baymard.com/blog/handling-out-of-stock-products) (2017, updated 2025): about 30% abandonment when users only see "out of stock"; notify-me patterns perform poorly. LOW, single source.
- [Baymard guideline #2369 "Showing that items are Out of Stock"](https://baymard.com/guidelines/2369-showing-that-items-are-out-of-stock): exists, behind a paywall, content not read.
- [Czech National Bank: withdrawal of 50-heller coins and prices](https://www.cnb.cz/en/monetary-policy/inflation-reports/boxes-and-annexes-contained-in-inflation-reports/The-withdrawal-of-50-heller-coins-and-its-possible-impact-on-prices-00001): retailers may keep unrounded prices and round only cash totals. LOW.
- General knowledge, not verified this session (MEDIUM): Czech consumer prices must be shown VAT-inclusive; CLDR 42 / ICU 72 changed `en-US` time formatting to U+202F; macOS filename normalization and case-insensitivity; EXIF GPS in phone photos; DB Browser for SQLite holds write transactions until "Write Changes".

---
*Pitfalls research for: small online store catalog (Kettlebird, loose-leaf tea), TypeScript/Node 26 + single SQLite file, run by non-developers*
*Researched: 2026-12-01*
