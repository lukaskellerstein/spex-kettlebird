# Quickstart: validate the basket

**Feature**: [spec.md](spec.md) | **Plan**: [plan.md](plan.md)

This guide shows that the basket works, end to end. It does not hold code.
Routes and HTML: [contracts/](contracts/). Rules: [data-model.md](data-model.md).

---

## A. Before you start

1. Node.js 26 or newer: `node --version`.
2. Packages: `npm ci`.
3. Playwright browsers, once: `npx playwright install chromium webkit`.

The sample products give known values. Use them in every step below:

| Product | Price | Stock | Use |
|:--|:--|:--|:--|
| Sencha | 189 Kč for 100 g | 12 | Main tea |
| Cast-iron teapot | 1 290 Kč each | 3 | Teaware, limit at 3 |
| Yixing clay teapot | 12 490 Kč each | 1 | Limit at 1 |
| Gyokuro | 1 290 Kč for 100 g | 0 | Out of stock |
| Porcelain cup | 249 Kč each | 0 | Out of stock |

## B. Automatic checks

Run all 4 in the worktree. All must pass.

| Command | What it shows |
|:--|:--|
| `npm run typecheck` | Types are right, also in `public/*.js` (research B6). |
| `npm run lint` | Biome finds nothing. |
| `npm test` | Unit and integration tests, and the 001 process tests. |
| `npm run test:e2e` | Browser tests: Chromium and WebKit, 360 px and 1280 px. |

`npm run test:e2e` starts its own store on port 4546 with a fresh data file.
If port 4546 is busy, set `E2E_PORT` to a free port.

### Which test covers which requirement

| Requirement | Test level |
|:--|:--|
| FR-001 to FR-003, SC-004 | integration (store page HTML), e2e |
| FR-004, FR-020, FR-021 | unit (`basket.ts`, `parse-basket.ts`, `basket-core.js`), e2e |
| FR-005 | e2e (`window.scrollY` before and after) |
| FR-006, FR-011, FR-012 | unit (`basket.ts`), integration (`/basket/view` after a price change in SQL) |
| FR-007, FR-019, SC-006 | e2e (count and total after each action, within 1 s) |
| FR-008 to FR-010, FR-013, FR-014, SC-003 | integration (`/basket/view` HTML), e2e |
| FR-015, SC-007 | e2e at 360 px (`scrollWidth <= 360`) |
| FR-016, FR-025 | integration (no checkout link, no cookie, no new table) |
| FR-017, FR-018 | e2e |
| FR-022, SC-005 | e2e (new page, saved `storageState`) |
| FR-023 | integration (no name or email field anywhere) |
| FR-026 to FR-028 | unit, integration (stock and rows changed with SQL on a temp file) |
| FR-029 | e2e (`localStorage` made to throw) |
| Edge: store cannot read data | integration (`503` JSON), e2e (closed text in `#basket-area`) |
| 001 FR-011 still holds | integration: no stock count, no `max`, no `data-stock` in any HTML or JSON |

## C. Manual walk-through

Start the store: `npm start`, then open `http://localhost:4545`.

### Story 1 — put a product in the basket

1. Scroll to "Green tea". Press "Add to basket" on Sencha.
   - **Expect**: `Sencha is in your basket` under the button. The basket link
     shows `1 item`. The page does not move.
2. Press it again. **Expect**: `2 items`.
3. Look at Gyokuro and Porcelain cup. **Expect**: `Out of stock`, no button.
4. Press "Add to basket" on Cast-iron teapot. **Expect**: `3 items`.
5. Press "Add to basket" on Yixing clay teapot twice.
   - **Expect**: the first press adds it. The second shows `We do not have
     more of this in stock`, and no number of the stock.

### Story 2 — see the basket

1. Press the basket link.
   - **Expect**: 3 lines in the order you added them. Sencha: `189 Kč`,
     amount 2, `378 Kč`. Cast-iron teapot: `1 290 Kč`, amount 1, `1 290 Kč`.
     Yixing clay teapot: `12 490 Kč`, amount 1.
   - **Expect**: total `14 158 Kč`, and the shipping note under it.
2. Make the window 360 px wide (browser dev tools, phone view).
   **Expect**: no sideways scroll.
3. Press "Back to the store". **Expect**: the store page, basket link still
   `4 items`.

### Story 3 — change and remove

1. On the basket page, press `+` on Sencha. **Expect**: amount 3,
   `567 Kč`, total and link change at once.
2. Type `1.5` in the Sencha field and press Enter. **Expect**: the field goes
   back to 3. Try `0`, `-2`, `abc`: the same.
3. Type `50` and press Enter. **Expect**: amount 12, note `We do not have
   more of this in stock`.
4. Press `−` until amount 1. **Expect**: `−` is turned off at 1.
5. Press "Remove" on every line. **Expect**: `Your basket is empty`, a link to
   the store, and `0 items` in the basket link.

### Story 4 — the basket stays

1. Add Sencha twice. Quit the browser fully. Open it, go to the store.
   **Expect**: `2 items`, and the basket holds 2 × Sencha.
2. Open the store in a second tab. Add a teapot there. Reload the first tab.
   **Expect**: both tabs show the same basket.
3. Open the store in a different browser. **Expect**: `0 items`.

### Edge cases

| Step | Expect |
|:--|:--|
| Stop the store with the basket page open. Press `+`. | `The store is closed for a moment. Please try again later.` The basket stays. Start the store, reload: the basket is there. |
| Open a private window. Add a tea. Close the window. Open a new private window. | The basket works in the window. The new window has `0 items`. |
| Turn off JavaScript. Open the store. | No "Add to basket" buttons. The basket page says `Turn on JavaScript in your browser to use the basket.` |
| In Safari, Settings → Privacy → Block all cookies. Add a tea, open the basket. | The basket works while the tab is open (memory mode). No technical error. |

## D. Safety checks

1. In the browser dev tools, Application → Local Storage → `kettlebird.basket`.
   **Expect**: only `v`, and `id`, `amount`, `name` for each line. No price,
   no stock.
2. In dev tools, Network: `/basket/add` and `/basket/view` answers hold no
   stock number. No response sets a cookie.
3. Change `kettlebird.basket` by hand to `not json`. Reload.
   **Expect**: an empty basket, no error.
4. Change the `amount` of a line to `500`. Open the basket.
   **Expect**: the amount drops to the stock, with the line note.
5. Change the `id` of a line to `9999`. Open the basket.
   **Expect**: `{name} is no longer in the store, so we took it out of your
   basket.`
