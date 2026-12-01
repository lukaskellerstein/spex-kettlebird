# Implementation Plan: Basket

**Branch**: `speckit/002-basket` | **Date**: 2026-12-01 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/002-basket/spec.md`

## Summary

A visitor puts teas, teapots, and cups in a basket from the store page, and
sees the basket on its own page: photo, name, price for one, amount, line
price, and a total with no shipping. The visitor changes amounts and removes
lines. The basket stays in the same browser until the order (003).

The approach: the basket lives in the browser's `localStorage`. A small
browser script (plain JavaScript ES modules, no build step) keeps ids,
amounts, and names. Two new JSON routes, `POST /basket/add` and
`POST /basket/view`, check the basket against the products of now. The server
does all math and renders the basket HTML, so prices, stock rules, and
escaping stay in the tested server code. The server stores no basket, sets no
cookie, and adds no table. Details and reasons: [research.md](research.md).

## Open decision

This plan ends the 001 rule "no JavaScript in the browser" (001 research R4).
The owner must agree before `/speckit-tasks`.

| Choice | Gives | Costs |
|:--|:--|:--|
| **A — script and `localStorage`** (this plan) | Meets FR-005, FR-019, FR-028, FR-029 in full. No cookie, so no CSRF work. | Basket needs JavaScript. Safari can clear it after 7 days with no visit. |
| B — cookie and HTML forms, no script | Keeps the 001 rule. Works with JavaScript off. Safari keeps a server cookie longer. | FR-005 only close (the page jumps to the product). FR-029 fails with cookies off. FR-028 names make the cookie large. CSRF tokens on every form. |

Research B1 compares them in full. If the owner picks B, research B1 to B12,
the contracts, and this plan change before tasks.

## Technical Context

**Language/Version**: TypeScript, erasable syntax only, run by Node.js 26
type stripping (001 R1, R2). New: browser JavaScript ES modules with JSDoc
types, checked by `tsc --noEmit` with `checkJs` (research B6).

**Primary Dependencies**: no new package. `hono` (with `hono/body-limit`) and
`@hono/node-server` from 001. Browser: `fetch`, `localStorage`, ES modules.

**Storage**: server: the 001 SQLite file, read only, no schema change
(`user_version` stays 1). Browser: `localStorage` key `kettlebird.basket`
([contracts/browser-storage.md](contracts/browser-storage.md)).

**Testing**: `node:test` for unit (also `public/basket-core.js`) and
integration (`app.request()` on a temp database). Playwright for browser
tests in Chromium and WebKit, at 360 px and 1280 px (research B12).

**Target Platform**: as 001: the store on macOS, visitors in a current
browser. New: the browser must run ES modules (every browser since 2018).

**Project Type**: web application, one server-rendered web service, now with
one small browser script.

**Performance Goals**: SC-006: count and total change in under 1 s after an
action. Server goal: `POST /basket/view` with 100 lines in under 50 ms.

**Constraints**: one process, one data file, no build step (001). No cookie.
No basket stored on the server (FR-025). The stock count never reaches the
browser, not in HTML, not in JSON, not in a `max` attribute (001 FR-011).
CSP with `script-src 'self'` and no inline script (research B11).

**Scale/Scope**: under 100 products, so at most 100 lines in a basket. 1 new
page, 2 new JSON routes, 2 script files.

No open questions are left in this section. Research B1 to B12 settle every
choice. The one open item is the owner's OK on B1 (above).

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

**Status: no gates to check.** `.specify/memory/constitution.md` is still the
blank template. No principle is ratified, so no principle can pass or fail.

This plan keeps the 4 interim rules of 001. They are not a constitution.

| Rule | Source | Before research | After design |
|:--|:--|:--|:--|
| Two people who are not developers can run, stop, and back up the store. | IDEA.md | Pass | Pass: no new step for the owners. No new data to back up (FR-025). |
| One process and one data file. | 001 owner input | Pass | Pass: no new process, no new file, no new table. |
| Every dependency earns its place. | 001 owner input | Pass | Pass: no new package. Browser script with no library (B6). |
| Each requirement has a test, or a named manual check. | spec "Independent Test" | Pass | Pass: `quickstart.md` part B maps every FR and SC. |

The 001 constraint "no JavaScript in the browser" was a choice in 001 research
R4, not one of these rules. Its change is the open decision above.

## Project Structure

### Documentation (this feature)

```text
specs/002-basket/
├── spec.md              # The feature spec
├── plan.md              # This file
├── research.md          # Phase 0: decisions B1 to B12
├── data-model.md        # Phase 1: stored basket, basket view, rules
├── quickstart.md        # Phase 1: how to validate the feature
├── contracts/
│   ├── http-routes.md       # Changes to 001 routes, the 2 JSON routes, CSP
│   ├── basket-ui.md         # Header link, store page button, basket page, texts
│   └── browser-storage.md   # localStorage key, format, read and write rules
├── checklists/
│   └── requirements.md  # Spec quality checklist
└── tasks.md             # Phase 2, made by /speckit-tasks, not by this plan
```

### Source Code (repository root)

New files are marked `+`. Changed files are marked `~`.

```text
tsconfig.json                    ~ allowJs, checkJs; include public/*.js

src/
├── messages.ts                  ~ closed text in one place for page and script test
├── basket/                      + no HTTP, no SQL
│   ├── basket.ts                +   checkBasket(), addToBasket(): research B5
│   └── parse-basket.ts          +   request checks: research B4
├── db/
│   └── catalog-store.ts         (not changed: listProducts() is enough for <100 products)
└── web/
    ├── app.ts                   ~ CSP parts (B11); mounts basket routes
    ├── basket-routes.ts         + GET /basket, POST /basket/add, POST /basket/view
    └── pages/
        ├── layout.ts            ~ script tag, basket link in <header>
        ├── store-page.ts        ~ id on each product, button and note for in-stock
        ├── basket-page.ts       + page frame and the basket area HTML
        ├── closed-page.ts       (gets the basket link through layout.ts)
        └── not-found-page.ts    (gets the basket link through layout.ts)

public/
├── basket-core.js               + pure basket logic, storage passed in
├── basket.js                    + page part: buttons, link count, basket area
└── styles.css                   ~ header link, button, basket lines at 360 px

tests/
├── unit/
│   ├── basket.test.ts           + every row of research B5
│   ├── parse-basket.test.ts     + every rule of research B4
│   └── basket-core.test.ts      + amount check, storage read rules, memory mode
├── integration/
│   ├── basket-routes.test.ts    + status codes, JSON shape, no stock count, 503
│   ├── basket-page.test.ts      + basket area HTML, escaping, out of stock, dropped
│   └── store-page.test.ts       ~ button only when in stock; frame has the link
└── e2e/
    ├── basket-add.spec.ts       + story 1, FR-005 scroll, FR-020
    ├── basket-view.spec.ts      + story 2, 360 px
    ├── basket-change.spec.ts    + story 3, FR-021 inputs
    ├── basket-keep.spec.ts      + story 4, tabs, other context
    └── basket-edge.spec.ts      + storage blocked, store closed, no JavaScript
```

**Structure Decision**: one project at the repo root, as in 001. The basket
rules go in `src/basket/`, a peer of `src/catalog/`, with no database or HTTP
code, so unit tests need neither. The routes go in their own file
`src/web/basket-routes.ts`, so `app.ts` stays short. The browser script goes
in `public/`, which `/static/*` already serves. It splits into a pure part
(`basket-core.js`, tested by `node:test`) and a page part (`basket.js`,
tested by Playwright).

## Requirement map

| Requirement | Where it is built | Where it is checked |
|:--|:--|:--|
| FR-001 to FR-003 | `pages/store-page.ts`, `basket/basket.ts` | integration, e2e |
| FR-004 | `basket/basket.ts`, `basket/parse-basket.ts` | unit, e2e |
| FR-005 | `public/basket.js` (no reload, note) | e2e |
| FR-006, FR-011, FR-012 | `pages/basket-page.ts` with 001 `formatPrice`, `groups.ts` | unit, integration |
| FR-007, FR-019 | `pages/layout.ts`, `public/basket.js` | e2e |
| FR-008 to FR-010, FR-013, FR-014 | `pages/basket-page.ts` | integration, e2e |
| FR-015 | `public/styles.css` | e2e |
| FR-016, FR-023, FR-025 | `web/basket-routes.ts` (no cookie, no write), pages (no form) | integration |
| FR-017, FR-018, FR-021 | `public/basket-core.js`, `public/basket.js` | unit, e2e |
| FR-020, FR-026 to FR-028 | `basket/basket.ts` | unit, integration |
| FR-022, FR-024 | `public/basket-core.js` (localStorage) | e2e |
| FR-029 | `public/basket-core.js` (memory mode) | unit, e2e |
| SC-003 | `basket/basket.ts` | unit (table of baskets) |
| SC-004 | `pages/store-page.ts`, `basket/basket.ts` | integration, e2e |
| SC-005, SC-006, SC-007 | the whole path | e2e |
| SC-001, SC-002 | — | manual (quickstart C) |

## Changes to 001

- 001 FR-017 (no basket, no buy button): replaced for the basket, as the spec
  says. Still true for checkout, payment, and login.
- 001 contracts `store-page.md` ("no `<button>`, no `<script>`") and
  `http-routes.md` ("all routes `GET`", "no JSON API", the CSP) are changed by
  this feature's contracts. The 001 files stay as the record of 001.
- 001 research R4 ("no browser JavaScript") and R15 ("no forms"): changed by
  research B1 and B11. Still no forms and no cookies.
- 001 tests that check "no `<button>`" or the exact CSP must change with this
  feature.

## Risks

| Risk | What the plan does |
|:--|:--|
| Safari clears script data after 7 days of Safari use with no visit to the site. A basket that waits longer is gone (FR-022). | Accept for now: the store runs on `localhost`. Name it in the owners' guide. If it matters at go-live, research B1 choice B (a server-set cookie) is the fix. |
| A visitor with JavaScript off cannot use the basket. | Buttons stay hidden, and the basket page says why (B10). |
| A changed `localStorage` sends bad data. | Server checks every line (B4). Escaping by `hono/html` (001 R4). |
| The stock count leaks through `max`, a data attribute, or JSON. | Contracts forbid each. An integration test searches every HTML and JSON answer for the stock numbers. |
| A double tap adds 2. | The button is `disabled` while a request runs (basket-ui.md). |
| The basket HTML comes as a string in JSON, and the script puts it in the page. | Only server HTML made by `html` goes there. The script never builds HTML from stored names. It sets text with `textContent` only. |
| Two tabs write at the same time. | Last write wins, the `storage` event updates the other tab (browser-storage.md). |

## Complexity Tracking

No constitution, so no violations to justify. The table in Constitution Check
lists the interim rules, and the design passes all of them.
