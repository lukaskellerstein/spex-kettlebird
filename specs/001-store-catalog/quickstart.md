# Quickstart: validate the store catalog

This guide proves that feature 001 works, end to end. It is for a developer,
except part D, which needs a person who is not a developer. The rules live in
`contracts/` and `data-model.md`. This guide only says how to check them.

---

## Before you start

- macOS, the computer that runs the store.
- Node.js 26 LTS: `node --version` prints `v26.` and more.
- Internet, once, for `npm ci` and the Playwright browsers.
- Port 4545 is free, or set `PORT` to another port for every step below.

## A. Set up (developer, once)

```sh
npm ci
npx playwright install chromium webkit
```

Expected: both end with no error. `npm ci` builds nothing (no native addon).

## B. Automated checks

Run them in this order. Each one must end with exit code 0.

| Command | What it proves |
|:--|:--|
| `npm run typecheck` | `tsc --noEmit` finds no type errors, and only erasable syntax is used (research R2). |
| `npm run lint` | Biome finds no problem. |
| `npm test` | `node:test`: unit, integration, and process tests (table below). |
| `npm run test:e2e` | Playwright, in Chromium and WebKit, at 360 px and 1280 px. |

What the automated tests must cover:

| Area | Covers | Contract |
|:--|:--|:--|
| Price text | `189 Kč`, `1 290 Kč`, `12 490 Kč`, with U+00A0; unit text | `store-page.md` → Price text |
| Order | 5 groups in order; names by collator; empty group hidden | `store-page.md`, FR-002 to FR-004, FR-015 |
| Stock mark | `In stock`, `Out of stock`, no count in the HTML | FR-008 to FR-011 |
| Escaping | `Pu'er`, `—`, `抹茶`, `<b>` show as text | `store-page.md` → Text |
| Empty store | `No products yet` | FR-015 |
| Data read error | `503`, closed page, no technical text | FR-016 |
| Photos | stored photo; placeholder for no photo, unknown id, read error | `http-routes.md`, FR-013 |
| Sample check | each error in `data-model.md`; all errors listed; nothing written | FR-023 |
| Shipped samples | the rules for the shipped set | `data-model.md`, FR-021 |
| First start | samples load once; `first-start` message | FR-021 |
| Later start | products kept, samples not loaded again | FR-022 |
| Start and stop | `running` message with the address; `SIGINT`, `SIGTERM`, `SIGHUP` give `stopped` and exit 0 | `operator.md`, FR-018, FR-019 |
| Busy port | `port-busy` message, exit 1 | `operator.md`, FR-024 |
| Backup and restore | copy `data/`, change the original, put the copy back, start: the old products show | FR-020 |
| Layout | no sideways scroll at 360 px and 1280 px | FR-014, SC-006 |
| Alt text | every `img` has the product name as `alt` | FR-012 |
| No shop parts | no `form`, `button`, or basket link | FR-017 |
| Speed | `GET /` with the shipped samples answers in under 2 s | SC-003 |

## C. Run it by hand (developer)

Use a fresh data file, so you see the first start.

```sh
KETTLEBIRD_DB="$TMPDIR/kb-check/kettlebird.db" npm start
```

| Step | Expected |
|:--|:--|
| 1. Start as above | `This is the first start. The store now has {n} sample products.`, then `The store is running. Open http://localhost:4545 …` |
| 2. Open `http://localhost:4545` | 5 groups in the order of FR-002. Every product has a photo, a name, a text, a price, and a stock mark. At least one shows `Out of stock`. |
| 3. Open the browser's device view at 360 px wide | One product for each row. No sideways scroll. |
| 4. Press Control-C | `The store has stopped.` Exit code 0. |
| 5. Start again with the same `KETTLEBIRD_DB` | No `first-start` line. Same products. |
| 6. Start a second store in another window, with the same port | `port-busy` message. Exit code 1. The first store still runs. |
| 7. Stop both. Change a price in a copy of `samples/products.json` to `0`, point `KETTLEBIRD_SAMPLES` at it, and start with a new `KETTLEBIRD_DB` | `sample-errors` message that names the product. No data file with tables is left. Exit code 1. |

## D. The owners' test (a person who is not a developer)

This checks SC-004 and SC-005. It cannot be automated.

1. On the store computer, set up the store folder with `npm ci --omit=dev`, or
   leave `node_modules/` out so that the launcher does it.
2. Give the person `OWNERS-GUIDE.md` and nothing else. Do not help.
3. Time these tasks:

| Task | Pass when |
|:--|:--|
| Start the store, open the page, stop the store | Done in under 5 minutes, on the first try (SC-004). |
| Make a copy of the store data, put it back, start the store | Done in under 5 minutes. The same products show (SC-005). |
| Find the price of "Sencha" (or another named tea), and if it is in stock | Done in under 30 seconds after the page opens (SC-001). |
| Find every out-of-stock product, with a grayscale screen filter on | Every one found (SC-007). |

4. Write down each place where the person stopped or asked. Fix the guide
   before the feature is done.

## E. Clean up

- Delete `$TMPDIR/kb-check`.
- The `data/` folder is in `.gitignore`. Do not commit it.
