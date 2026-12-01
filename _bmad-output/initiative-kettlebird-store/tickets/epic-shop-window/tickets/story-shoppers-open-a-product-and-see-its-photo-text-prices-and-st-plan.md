---
title: 'Story 1.2: product page with photo, short text, unit prices in the store currency and stock; init and store settings; photo and static file serving'
type: feature
ticket: '2'
created: '2026-12-01'
status: built
baseline_revision: '16bb34f731ebfa89789c5c5c2796f8a49b2fd83d'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
followup_review_recommended: false
context:
  - '{project-root}/_bmad-output/initiative-kettlebird-store/tickets/epic-shop-window/tickets/story-shoppers-open-a-product-and-see-its-photo-text-prices-and-st.md'
  - '{project-root}/_bmad-output/initiative-kettlebird-store/arch-spine-kettlebird-store/arch-spine-kettlebird-store.md'
warnings: [oversized]
deferred:
  - summary: >-
      AC 10 (listing and product page readable at 360 px with no sideways scrolling, photo fits) has not been checked in a browser.
    evidence: |-
      No browser runs in the gate or in this headless run; the story's Notes give the check to a person at review. By inspection shop.css should pass (border-box, max-width 48rem with 1rem padding, img max-width 100% and height auto, overflow-wrap anywhere, flex-wrap on unit rows, no fixed width over 360 px; a test asserts the last three). Settled by opening / and one product page at 360 px width in a browser on a store set up with init and seed:dev.
    location: >-
      src/web/static/shop.css
    severity: medium (unverified)
---

<intent-contract>

## Intent

**Problem:** Shoppers can see the listing but cannot open a product: there is no product page, no photo, no short text, no shown price, and the store has no currency, home country, locale or time zone, so it cannot format a price at all (R2, R3, R4, R6, R12).

**Approach:** Add the `store` module (one `store_settings` row written by `npm run cli -- init`, boot fails closed without it), `src/lib/money.ts` formatting, the catalog's short text, `photos` BLOB table and product lookup, the kernel's file responses and `/static/` files, the system face's `/photos/…` route, the shop product page at `/product/:slug` linked from the listing, the shop stylesheet, a dev seed that fills text and generated PNG photos, and HTTP/process tests for story ACs 1–9 (AC 10 is a manual check).

## Boundaries & Constraints

**Always:**
- Everything story 1.1's plan lists under Always still holds (spine AD-1..AD-9, AD-20, AD-21, AD-25, Consistency conventions; erasable syntax, `.ts` imports, `import type`, named exports, kebab-case, `index.ts` as each module's only public entry; only `settings.ts` reads `process.env`; only `src/web/kernel/` imports `node:http`; each table's SQL only in its owning module — `store_settings` in `src/store/`, `products`/`sellable_units`/`photos` in `src/catalog/`; domain modules never import `src/web/`; no module-level singletons; JSON-line logs via `src/lib/log.ts`; every table `STRICT`; never delete products or units).
- In-stock state on the product page comes from the one `inStock()` function, per unit, so the listing and the page always agree.
- All price display goes through `src/lib/money.ts` with the store's currency and locale; amounts stay integer minor units.
- Every value reaches HTML through the kernel's `html` template (no string-built markup; `raw` only for literal markup). Shop pages carry no inline `style` attribute, `<style>` or `<script>`.
- Photo bytes live only in the `photos` table; no image file is written to disk, in the repo or at runtime.
- New tests are named `story 1.2 AC n: …` (story 1.1's `AC n:` names stay); spawned processes keep the clean-env `spawnStore`; servers listen on port 0 or `freePort()`.

**Never:**
- New runtime or dev dependencies; a build step; client script in the shop; third-party fonts or assets.
- Story 1.3's work: `/health`, request timing and `request_timings`, the job runner, `backup()` and backup before migrations, refusing unknown recorded migrations, security headers/CSP on all responses, HSTS, Host check, CSRF check, body limits, query/cookie/form/multipart/raw-body helpers, `redirect`, `clientIp`, new env keys (`PUBLIC_ORIGIN`, `TRUST_PROXY`, `BACKUP_DIR`, `LOG_LEVEL`).
- E02's add-to-basket button, basket cookie, currency lock on live orders; E03's photo upload, EXIF check, 2 MB cap, catalog editing, admin face; E05's size labels in the seed (the seed keeps empty labels).
- Restructuring story 1.1's kernel (`html`, router, `listen`) beyond the additions below; any edit under `_bmad/`, `.claude/`, or to `AGENTS.md`, `CLAUDE.md`, `skills-lock.json`, `IDEA.md`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|--------------|---------------------------|----------------|
| No store settings | `node src/main.ts` on an empty path, then again on the now-migrated file | file created and migrated (second run applies nothing); exit 1; a log line whose fields include `npm run cli -- init`; no `server.listening`; port refused | — |
| init valid | `init --currency eur --country de --locale de-de --time-zone europe/berlin` on an empty path or migrated file | file created/migrated if needed; row `EUR, DE, de-DE, Europe/Berlin`; `init.done`; exit 0; next start serves | — |
| init invalid | currency `XYZ`/`DEM`, country `XX`/`UK`/`EU`, locale `xx`/`en_US`/`de-XX`, time zone `Mars/Base`/`+01:00`, or an option missing | exit 1; one `init.invalid {field, value, reason}` per bad field naming the value; nothing recorded (empty path: no file created; existing row unchanged) | unknown option or stray argument: `cli.usage`, exit 2 |
| init again | `init` with `JPY ja-JP` after `EUR de-DE` | row replaced; product page shows yen in the Japanese format | — |
| Product page | visible product slug | 200: name `<h1>`, `<img>` of newest photo with alt = name, short text, every unit (by id) with size label (if any), price, stock state | — |
| Missing parts | no photo / empty short text / no units | no `<img>` / no text paragraph / one "Out of stock" line | never a broken image |
| Hidden / unknown | hidden product's slug; unknown slug; `/product/%E0%A4%A` | 404 shop not-found page; hidden name absent raw and escaped | — |
| Photo | `GET`/`HEAD /photos/<id>-<hash8>.<ext>` | 200 stored bytes (HEAD: headers only), type from magic bytes, `Content-Length`, the three AD-21 headers | wrong hash, unknown id, wrong extension, malformed name → 404 |
| Static | `GET /static/shop.css`; with matching `If-None-Match` | 200 `text/css; charset=utf-8`, `ETag`, `Cache-Control: no-cache`; 304 no body | `/static/nope.css`, `/static/..%2Fapp.ts`, `/static/` → 404 |
| Hostile text | name/short text `<script>…</script> & "x"` | escaped on listing and page; no `<script` | — |
| Non-ASCII sort | `Zebra`, `Ärger`, `Apfel` in one kind, locale `de-DE` | listing order `Apfel`, `Ärger`, `Zebra` | — |

</intent-contract>

## Code Map

- `src/main.ts` -- boot; insert the store-settings gate after `migrate` and before `createApp` (log, `db.close()`, return 1).
- `src/cli.ts` -- `knownCommands`, `main` dispatch, `seedDev` shows the settings→open→migrate→close pattern to copy for `init`.
- `src/app.ts` -- `createApp`; add system routes and static files beside `registerShopRoutes`.
- `src/web/kernel/respond.ts` (`RouteResponse`, `respond`), `server.ts` (`Outgoing`, `send`, `htmlOutgoing`, the `response.kind` branch at L71–72), `index.ts` -- extend for file responses; keep the 404/405/500 paths as they are.
- `src/web/kernel/html.ts` -- in a tag a value must be a whole attribute value (`href=${url}`) or inside quotes; write `href=${`/product/${encodeURIComponent(slug)}`}`.
- `src/catalog/listing.ts` -- `inStock`, `listShopCatalog` (SQL `ORDER BY p.name COLLATE NOCASE`, grouping loop); `seed-dev.ts` -- `seedProducts`, skip-if-slug-exists loop; `index.ts`.
- `src/db/migrations/0001…`, `0002…` -- never edit; new files continue at 0003. `migrate.ts` name rule `^\d{4}-[a-z0-9]+-[a-z0-9-]+\.sql$`.
- `src/web/shop/layout.ts` (`shopLayout`, `notFoundPage`, `errorPage`), `listing-page.ts` (`productItem`), `text.ts` (`shopText`), `index.ts` (`registerShopRoutes`).
- `test/harness.ts` -- `startTestApp`, `insertTestProduct`, `spawnStore`; `test/http/e01-boot.test.ts` (local `runCli`, AC 3/4/port-in-use/unknown-command tests start the store on fresh files), `test/http/e01-shop.test.ts` (helpers `sections`, `stockState`, `namesIn` and the AC 12/boot regexes match `<li>Name <span>`), `test/e01-gate.test.ts` (module-boundary scan lists `catalog|db|lib`), `src/catalog/catalog.test.ts` (calls `listShopCatalog(db)`).
- Checked on this machine (Node 26.1.0): `Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'}).format('12.50')` = `12,50 €` (NBSP), `ja-JP`/`JPY` 1250 = `￥1,250`; `resolvedOptions().maximumFractionDigits` EUR 2, JPY 0; `Intl.supportedValuesOf('currency')` has EUR, lacks DEM/XYZ; `Intl.supportedValuesOf('timeZone')` lacks `UTC` and link names, while `new Intl.DateTimeFormat('en',{timeZone})` accepts `UTC`, `europe/prague`→`Europe/Prague`, `US/Eastern`, and also offsets like `+01:00` (refuse those); `Intl.DisplayNames` region names exist for non-countries (`EU`, `UK`, `ZZ`, `SU`), so use the embedded ISO list below; `Intl.getCanonicalLocales` throws on `en_US`, and `Intl.NumberFormat.supportedLocalesOf(['xx'])` is empty but `['de-XX']` is not; `zlib.crc32` exists.

## Tasks & Acceptance

**Execution:**
- [x] `src/db/migrations/0003-catalog-text-and-photos.sql` -- `ALTER TABLE products ADD COLUMN short_text TEXT NOT NULL DEFAULT ''`; `photos (id INTEGER PRIMARY KEY, product_id → products NOT NULL, content_type TEXT NOT NULL CHECK IN ('image/jpeg','image/png','image/webp'), sha256 TEXT NOT NULL CHECK (length = 64), bytes BLOB NOT NULL) STRICT` + index on `product_id` -- AC 4, 8.
- [x] `src/db/migrations/0004-store-settings.sql` -- `store_settings (id INTEGER PRIMARY KEY CHECK (id = 1), currency TEXT NOT NULL CHECK (length 3, upper), home_country TEXT NOT NULL CHECK (length 2, upper), locale TEXT NOT NULL CHECK (length > 0), time_zone TEXT NOT NULL CHECK (length > 0)) STRICT` -- AC 1, 2.
- [x] `src/lib/money.ts` (+ `money.test.ts`) -- per Design Notes -- AC 3.
- [x] `src/store/index.ts`, `settings.ts`, `countries.ts` (+ `settings.test.ts`) -- `StoreSettings {currency, homeCountry, locale, timeZone}`; `checkStoreSettings(input)` → `{ok:true, settings} | {ok:false, problems:{field, value: string|null, reason}[]}` reporting every problem, normalising per Design Notes; `readStoreSettings(db)` → `StoreSettings | undefined`; `saveStoreSettings(db, settings)` upserts row 1. Tests: normalisation, each refusal in the matrix, missing fields, all problems at once, save/read, re-save replaces -- AC 1, 2.
- [x] `src/catalog/photos.ts`, `product.ts`, `listing.ts`, `seed-dev.ts`, `seed-png.ts`, `index.ts` (+ `catalog.test.ts`) -- `ImageType`; `imageTypeOf(bytes)` (JPEG `FF D8 FF`, PNG 8-byte signature, WebP `RIFF`…`WEBP` at 8); `addPhoto(db, productId, bytes)` → `{ok:true, photo} | {ok:false, reason:'unknown-type'}` (type from magic bytes, sha256 hex via `node:crypto`); `getPhoto(db, id)`; `getShopProduct(db, slug)` → visible product `{id, slug, name, shortText, category, photo: {id, sha256, contentType} | null (newest = highest id), units: {id, sizeLabel, priceMinor, inStock}[] by id}` or `undefined` when hidden/unknown; `listShopCatalog(db, {locale})` sorts each kind's products with `Intl.Collator(locale)` then id (drop `COLLATE NOCASE`); seed per Design Notes, returning `{added, filled}`. Update existing `listShopCatalog(db)` calls. Tests: magic-byte table, unknown bytes refused, page lookup (hidden, unknown, newest photo, unit order, in-stock per unit, no unit), German collation, seed fills text and photo on a pre-existing seed-slug row with empty text, every seed product has a valid PNG photo (signature, IHDR, chunk CRCs via `zlib.crc32`, IDAT inflates to `height × (1 + width × 3)` bytes), second run adds and fills nothing -- AC 4, 6, 8.
- [x] `src/web/kernel/respond.ts`, `server.ts`, `static.ts`, `index.ts` (+ `static.test.ts`, `server.test.ts`) -- per Design Notes. Tests: file response bytes, type, length, extra headers, HEAD; static 200/ETag/304/404/traversal; startup throws on a bad file name, skips dotfiles -- AC 8, 9.
- [x] `src/web/system/index.ts`, `photos.ts` -- `photoUrl(photo)` → `/photos/<id>-<sha256[0..8]>.<jpg|png|webp>`; `registerSystemRoutes(router, {db})` adds `GET /photos/:file` (label `system`) per Design Notes -- AC 8.
- [x] `src/web/static/shop.css` -- the one shop stylesheet: mobile-first, readable at 360 px (`img {max-width:100%; height:auto}`, long words wrap, no fixed widths over 360 px), no external URLs -- AC 9, 10.
- [x] `src/web/shop/layout.ts`, `listing-page.ts`, `product-page.ts`, `text.ts`, `index.ts` -- layout links `/static/shop.css`; listing item becomes `<li><a href="/product/<slug>">Name</a> <span>In stock</span></li>`; product page per Design Notes; `registerShopRoutes` reads `readStoreSettings(db)` per request (throws if missing — boot guarantees it), `GET /` passes `{locale}`, `GET /product/:slug` (label `shop`) renders or `respond.notFound()`; every new string in `text.ts` -- AC 4–7, 9.
- [x] `src/app.ts` -- register shop routes, system routes, and `registerStaticFiles(router, {dir: <src>/web/static})`.
- [x] `src/main.ts` -- after `migrate`: no store settings → `log.error('store.settings_missing', {action: 'run npm run cli -- init --currency <code> --country <code> --locale <tag> --time-zone <zone>'})`, close db, exit 1 -- AC 1.
- [x] `src/cli.ts` -- `init` per Design Notes; `knownCommands` = `['init', 'seed:dev']`; `seed.done` logs `{added, filled}` -- AC 2.
- [x] `test/harness.ts` -- `testStoreSettings` (EUR, DE, de-DE, Europe/Berlin) and `initArgs(settings)`; `startTestApp({routes?, storeSettings?})` runs init (check + save, throwing on problems) after `migrate`; `insertTestProduct` gains optional `slug`, `shortText`, `priceMinor`, `sizeLabel` and returns `slug`; `insertTestUnit(db, productId, {priceMinor, stock, sizeLabel?})`; `runCli(args, env)` → `{code, logs, stdout, stderr}` moved here from the boot test.
- [x] `test/http/e01-boot.test.ts` -- story 1.1 tests that start the store on a fresh file run `runCli(initArgs())` first (AC 3 test: first start on the empty path proves creation, ordered migrations, strict tables, WAL, folder contents and the settings exit; after `init` the second start listens, applies nothing, serves `/`, refuses `::1`, stops 0, empty stderr); unknown-command `known` list updated. New: story 1.2 AC 1 (empty path, then migrated file), AC 2 (init on an empty path and on a migrated file; each matrix refusal names its value and leaves no file / the row unchanged; `cli.usage` exit 2; init EUR → seed → start → product page EUR; stop; init JPY ja-JP → start → yen; a spawned dev store follows a listing link to a product page and loads its photo).
- [x] `test/http/e01-shop.test.ts` -- adapt helpers and regexes to the linked item; the layout test asserts the stylesheet link instead of no `<link`; new: listing links each visible product to `/product/<slug>`; locale collation through HTTP.
- [x] `test/http/e01-product.test.ts` -- story 1.2 ACs 3–9 through `startTestApp` (+ `seedDevCatalog`, `insertTestProduct`, `insertTestUnit`): AC 3 two apps (EUR/de-DE, JPY/ja-JP; same unit 1250) compared with `Intl.NumberFormat` for 12.50 € and 1250 ¥; AC 4 follow every listing link, page has `<h1>` name, `<img src="/photos/…" alt=…>`, short text, each unit price + state; AC 5 two units, `100 g` next to its price; AC 6 per seed product, listing state = page state, stock 0 out in both; AC 7 hidden + unknown 404 not-found page, hidden name absent; AC 8 photo bytes equal the BLOB, type, three headers, HEAD, 404 cases, temp folder holds only the data file and `-wal`/`-shm`; AC 9 listing, product page, 404 and 500 pages link `/static/shop.css` (and it answers 200 `text/css`) with no `style=`, `<style`, `<script`; matrix rows for missing parts and hostile text.
- [x] `test/e01-gate.test.ts` -- module-boundary scan includes `store/`; `src/` holds no image files (`.png/.jpg/.jpeg/.webp/.gif`).

**Acceptance Criteria:**
- Given a fresh checkout, when `npm ci` then `npm run check` run, then `tsc` exits 0 and every test passes, with no browser, network or settings file.
- Given each of the story's ACs 1–9, when `npm run check` runs, then at least one passing test named `story 1.2 AC n: …` proves it at its outermost surface (HTTP response or spawned process).
- Given `npm run cli -- init …` and `npm run cli -- seed:dev` on a development store, when a reviewer opens `/` and a product page at 360 px width, then both read without sideways scrolling and the photo fits (AC 10, manual).

## Implementation Notes

- Built directly from this plan (no build skill) and committed as `1918f1d` (36 files). `npm run check`: tsc exit 0, 190 tests pass (106 before); the narrow loop over the three HTTP files passes 49. Every story AC 1–9 has passing `story 1.2 AC n:` tests at the HTTP or process surface. `git status` shows no `var/`, env or image files.
- Smoke run on a temp `DATA_FILE`: `npm run cli -- init` (lower-case input normalised), `seed:dev` twice (`{added: 11, filled: 0}`, then `{0, 0}`), an all-bad `init` (four `init.invalid` lines, exit 1), then the store: listing links, product page `12,90 €`, photo 200 with the three headers (`file`: PNG 480 × 360 RGB), `/static/shop.css` 200, hidden slug 404, wrong hash 404. `npm run dev` itself died with EMFILE from `node --watch` in the agent sandbox, so the smoke run used `APP_ENV=development node src/main.ts`.
- Choices the plan left open, all additive:
  - `seedDevCatalog` inserts a new seed product with its text and photo directly, so `filled` counts only pre-existing products that got text or a photo (fresh store: `{added: 11, filled: 0}`; story 1.1 store: `{added: 0, filled: 11}`).
  - `init.invalid.field` uses the `StoreSettings` keys (`currency`, `homeCountry`, `locale`, `timeZone`), not the option names; all four inputs are trimmed before checking. `cli.usage` also logs a `usage` line.
  - The detail type is `ShopProductDetail` (the listing already owns `ShopProduct`); `newestPhoto` is a catalog-internal helper; `toCategorySlug` is now exported inside the catalog module.
  - A 304 carries only `ETag` and `Cache-Control`; `If-None-Match` uses weak comparison and accepts `*`.
  - `src/app.ts` exports `staticDir` (the product test reads the served stylesheet through it); the shop exports `productPath`; the store exports `isCountryCode` and `countryCodeCount`.
  - Extra tests beyond the list: hidden product's photo served (story Notes assumption), JPEG/WebP served as `.jpg`/`.webp`, a stock/price change shows on the next load, the stylesheet has no external URL and no fixed width over 360 px, static startup refuses a folder.
- Not done: AC 10 (360 px reading check) needs a person with a browser.
- Review patches committed as `cd0ecf8` (4 files): `store.settings_missing` also carries `productionAction` (`node --env-file=<settings file> src/cli.ts init …`); currency and country inputs must be ASCII letters before upper-casing.
- Note left for story 1.3 with `tickets.py note`: boot order and the new store-settings gate; `init`/`seed:dev` also migrate through `withMigratedDb`, so backup and unknown-migration refusal belong in `migrate()`; `send()`/`sendFile()` in `server.ts` are where security headers go, but photos keep their own CSP; route labels; the harness's `startTestApp` init and `runCli(initArgs(), env)` for spawned stores.

## Plan Change Log

## Review Triage Log

### 2026-12-01 — Review pass
- verdicts: 5 findings — high 0, medium 1, low 2, false 1, maybe-false 1
- findings:
  - `[medium]` `[patch]` `store.settings_missing` names only `npm run cli -- init`, whose script hard-codes `APP_ENV=development`, so a production operator who follows it writes the dev data file, gets exit 0, and the store still stops at the gate — fixed in `cd0ecf8`: the line keeps `action` (the `npm run cli -- init …` form AC 1 asks for) and adds `productionAction` naming `node --env-file=<settings file> src/cli.ts init …`; the story 1.2 AC 1 boot test asserts both, on the empty path and on the migrated file.
  - `[low]` `[patch]` `checkCurrency`/`checkCountry` upper-case before checking, and full Unicode case mapping turns `ß` into `SS`, `ßp` into `SSP` and `ﬁ` into `FI` (checked on this Node), so `init --country ß` would record South Sudan instead of refusing and naming the value — fixed in `cd0ecf8`: the trimmed raw input must match `/^[A-Za-z]{3}$/` or `/^[A-Za-z]{2}$/` before upper-casing; refusal tests for `ßp`, `ß`, `ﬁ` added.
  - `[low]` `[reject]` the minor-unit exponent comes from CLDR (`maximumFractionDigits`), not ISO 4217; on this Node CLDR gives 0 for HUF, ALL, IQD, IRR, LAK, MGA, YER, SYP where ISO gives 2 (RSD gives 2 here, contrary to the reviewer) — in this change display is self-consistent (E03's price input goes through the same `money.ts`) and nothing charges yet; the harm needs E02's provider call, which must map to the provider's own units anyway (Stripe's per-currency rules are not ISO's either), and only for currencies the owners are unlikely to pick (OQ-1); the fix needs an ISO exponent table or an `init` guard, not a direct correction. Named as a residual risk for E02.
  - `[false]` `[reject]` new tests named `money: …`, `store: …` or `story 1.2: …` break the plan's "`story 1.2 AC n:`" naming rule — no bad outcome: every AC 1–9 has passing `story 1.2 AC n:` tests at the HTTP or process surface; the untagged tests prove no single story AC and follow story 1.1's area-prefix convention, which its review adopted so that test names never cite ACs they do not prove.
  - `[maybe-false]` `[defer]` AC 10 (360 px, no sideways scrolling, photo fits) is unchecked — cannot be settled without a browser; CSS inspection says it passes; recorded in `deferred` as medium (unverified), settled by the manual 360 px check the story's Notes assign to a person.

## Design Notes

**Money** (`src/lib/money.ts`): `checkMinor(n)` throws `RangeError` unless a non-negative safe integer. `createMoneyFormat({currency, locale})` builds one `Intl.NumberFormat(locale, {style:'currency', currency})`, reads `digits = resolvedOptions().maximumFractionDigits`, and returns `(minor) => format.format(decimalString)` where the decimal string is built from the integer (`1250`, 2 → `"12.50"`; 0 → `"1250"`), never by float division. One formatter per request; no module-level cache.

**Store settings normalisation** (`checkStoreSettings`): currency trimmed + upper-cased, must be 3 letters in `Intl.supportedValuesOf('currency')`; country upper-cased, must be in `countries.ts`, the 249 ISO 3166-1 alpha-2 codes (verified against ICU on this machine):
`AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW`.
Locale: `Intl.getCanonicalLocales(value)[0]` (a throw = unknown), `Intl.NumberFormat.supportedLocalesOf([canonical])` non-empty, and its region subtag (via `new Intl.Locale(canonical).region`), when present, is a listed country or three digits; store the canonical tag. Time zone: refuse values starting with `+`/`-`; `new Intl.DateTimeFormat('en', {timeZone})` must not throw; store `resolvedOptions().timeZone`. `value` in a problem is the raw input (or `null` when missing).

**init CLI**: `node src/cli.ts init --currency <c> --country <cc> --locale <tag> --time-zone <zone>` via `node:util` `parseArgs({strict: true, options: {currency, country, locale, 'time-zone': {type:'string'}}})`. Order: `loadSettings` (fail → exit 1) → parse (throw → `cli.usage {command:'init', reason}` exit 2) → `checkStoreSettings` (problems → one `init.invalid` each, exit 1, file never opened) → open → migrate → `saveStoreSettings` → `init.done {currency, homeCountry, locale, timeZone}` → close → 0. Allowed in every `APP_ENV` (production sets up with it).

**Kernel files**: `RouteResponse` gains `{kind:'file', status, body: Uint8Array, contentType, headers, etag?}` built by `respond.file(body, {contentType, headers?, etag?})`. `send` takes `string | Uint8Array` bodies (`Content-Length` from byte length; HEAD sends headers only). When a file response has an `etag` and the request's `If-None-Match` lists it, answer 304 with `ETag` and `Cache-Control`, no body. `registerStaticFiles(router, {dir})` reads the folder once at startup into memory (never touches disk per request): dotfiles skipped, any other name not matching `^[a-z0-9][a-z0-9-]*\.(css|js)$` throws; types `text/css; charset=utf-8`, `text/javascript; charset=utf-8`; `ETag` = quoted first 16 hex of sha256; headers `Cache-Control: no-cache`, `X-Content-Type-Options: nosniff`; route `GET /static/:name`, label `system`, unknown name → `respond.notFound()`.

**Photo route**: `:file` must match `^([1-9][0-9]{0,15})-([0-9a-f]{8})\.(jpg|png|webp)$`; `getPhoto(db, Number(id))`; 404 unless the sha256 starts with hash8 and the extension is the stored type's (`image/jpeg`→`jpg`). 200 via `respond.file` with the stored type and `Cache-Control: public, max-age=31536000, immutable`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`. Served whatever the product's visibility (story Notes assumption).

**Product page** (`product-page.ts`), inside `shopLayout({title: name})`:
```html
<article class="product">
<h1>Sencha Kagoshima</h1>
<img src="/photos/3-1a2b3c4d.png" alt="Sencha Kagoshima">
<p>Short text…</p>
<ul class="units">
<li><span class="size">100 g</span> <span class="price">12,50 €</span> <span class="stock">In stock</span></li>
</ul>
<p><a href="/">Back to the shop</a></p>
</article>
```
Size span only when the label is non-empty; units list replaced by `<p class="stock">Out of stock</p>` when there are none. Each unit `<li>` is where E02 adds its basket form; render none now.

**Seed**: each seed product gains a one-sentence `shortText`. `seedDevCatalog(db)` in one `tx`: insert missing products with their unit (as now), then for every seed slug fill `short_text` when it is `''` and add a photo when the product has none; `filled` counts products that got text or a photo. Photos come from `seed-png.ts` `solidPng(width, height, [r, g, b])` (RGB, 8-bit, filter byte 0 per row, `zlib.deflateSync`, `zlib.crc32` chunk CRCs, no ancillary chunks so no metadata), about 480×360, one distinct colour per seed product.

**Repetition**: shop and system faces both build photo URLs — the shop imports `photoUrl` from `src/web/system/index.ts` so the format lives once.

## Verification

**Commands:**
- `npm run check` -- expected: `tsc` exits 0, then `node --test` reports 0 failures.
- `node --test test/http/e01-product.test.ts test/http/e01-boot.test.ts test/http/e01-shop.test.ts` -- expected: 0 failures (narrow loop while building).
- `git status --short` -- expected: no `var/`, `node_modules/`, `*.env` (other than `settings.example.env`) or image files listed.

**Manual checks (if no CLI):**
- With a browser's 360 px view on a `PORT=<free> npm run dev` store after `npm run cli -- init …` and `npm run cli -- seed:dev`: `/` and one product page read without sideways scrolling and the photo fits (AC 10; needs a person, not part of the gate).

## Auto Run Result

Status: built

**Summary.** Shoppers open any visible product from the listing at `/product/:slug` and see its name, newest photo, short text, and every unit with its size label (when set), its price in the store's currency and locale, and its in-stock state from the one `inStock()` rule; hidden and unknown products answer the shop's 404. The operator records currency, home country, locale and time zone once with `npm run cli -- init` (validated, normalised, every bad value named, nothing recorded on failure); boot fails closed without them. Photos are BLOB rows served at `/photos/<id>-<hash8>.<ext>` with the three AD-21 headers; the kernel gains file responses (HEAD, ETag/304) and `/static/` files loaded once at startup; every shop page links `/static/shop.css` and carries no inline code. The listing links each product and sorts names with the store locale's collator. `seed:dev` adds a short text and a generated PNG to every seed product, including rows story 1.1 seeded. Commits: `1918f1d` (build), `86bccdb` (plan), `cd0ecf8` (review fixes).

**Files changed.**
- `src/db/migrations/0003-catalog-text-and-photos.sql`, `0004-store-settings.sql` -- product short text and `photos`; the one-row `store_settings`.
- `src/lib/money.ts` -- minor units formatted from an exact decimal string with `Intl.NumberFormat`.
- `src/store/settings.ts`, `countries.ts`, `index.ts` -- check, normalise, read and save the four store settings; the 249 ISO 3166-1 codes.
- `src/catalog/photos.ts`, `product.ts`, `seed-png.ts`, `listing.ts`, `seed-dev.ts`, `index.ts` -- magic-byte image type, photo rows, product page lookup, locale collation, seed text and photos.
- `src/web/kernel/respond.ts`, `server.ts`, `static.ts`, `index.ts` -- `respond.file`, byte bodies, ETag/304, `registerStaticFiles`.
- `src/web/system/photos.ts`, `index.ts` -- `/photos/:file` and `photoUrl`.
- `src/web/shop/product-page.ts`, `listing-page.ts`, `layout.ts`, `index.ts` -- product page, listing links, stylesheet link, per-request store settings.
- `src/web/static/shop.css` -- the one shop stylesheet, mobile first.
- `src/app.ts`, `src/main.ts`, `src/cli.ts` -- wiring; store-settings gate; `init` command.
- `test/harness.ts` -- init in `startTestApp`, `testStoreSettings`, `initArgs`, `insertTestUnit`, `runCli`.
- Tests: `test/http/e01-product.test.ts` (new), `e01-boot`, `e01-shop`, `test/e01-gate.test.ts`, `src/lib/money.test.ts`, `src/store/settings.test.ts`, `src/catalog/catalog.test.ts`, `src/web/kernel/static.test.ts`, `server.test.ts`.

**Review findings.** One quick pass, one lens, 5 findings (high 0, medium 1, low 2, false 1, maybe-false 1).
- Patched (2 entries: 1 medium, 1 low): the settings-missing log also names the production `init` form (medium); currency and country must be ASCII letters before upper-casing (low).
- Deferred (1): AC 10's 360 px check, medium (unverified), needs a person with a browser.
- Rejected: CLDR rather than ISO 4217 fraction digits (low; display is self-consistent, nothing charges yet, the fix needs a table or guard; named for E02 below); test names without an AC number (false; every AC 1–9 has `story 1.2 AC n:` tests, the others follow story 1.1's area prefixes).

**Follow-up review recommendation: false.** One medium and one low entry were patched, both small and covered by tests that ran.

**Verification.**
- `npm run check` after the build -- `tsc` exit 0; 190 tests, 0 failures.
- `npm run check` after the review patches -- `tsc` exit 0; 193 tests, 26 suites, 0 failures.
- Working tree check -- no `var/`, `node_modules/`, `*.env` or image files listed.
- Smoke run by the implementer (outside `npm run dev`, which hits EMFILE from `node --watch` in the sandbox): `init`, `seed:dev`, start, then curl: listing links open product pages, `12,90 €`, photos 200 with the three headers (valid 480×360 PNG), stylesheet 200, hidden slug and wrong hash 404.
- Matrix audit: every I/O & Edge-Case Matrix row has a passing test.

**Residual risks.**
- AC 10 (phone width) is unchecked until a person views `/` and a product page at 360 px.
- `money.ts` takes the minor-unit exponent from CLDR; for HUF, ALL, IQD, IRR, LAK, MGA, YER and SYP that is 0 where ISO 4217 says 2, so E02 must map stored integers to the payment provider's units for those currencies (AD-7's "same integers" holds only where they agree), and a Node ICU update could in principle change a currency's digits.
- Photos of hidden products are still served by id and hash (story Notes assumption; E03 decides).
- `npm run dev` (`--watch`) was not run end to end in this sandbox.
