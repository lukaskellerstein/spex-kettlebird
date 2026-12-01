# Implementation Plan: Store catalog

**Branch**: `speckit/001-store-catalog` | **Date**: 2026-12-01 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/001-store-catalog/spec.md`

**Technology, from the owner**: one small web app in TypeScript on Node, with
SQLite, because one process and one data file is the least that two people
must run and back up.

## Summary

A visitor opens one page and sees every product in 5 fixed groups: green,
black, oolong and herbal tea, then teapots and cups. Each product shows a
photo, a name, a short text, a price in Czech korunas, and "In stock" or "Out
of stock". The two owners start the store with one double-click, stop it by
closing the window, and back it up by copying one folder.

The approach: one Node.js 26 process runs the TypeScript files directly, with
no build step. It serves server-made HTML with Hono, and keeps all data,
photos included, in one SQLite file through the built-in `node:sqlite`. On the
first start, it loads checked sample products in one transaction. Details and
reasons: [research.md](research.md).

## Technical Context

**Language/Version**: TypeScript, erasable syntax only, run directly by
Node.js 26 LTS type stripping. TypeScript 7 (`tsc --noEmit`) checks the types.

**Primary Dependencies**: `hono` ≥ 4.13.16 and `@hono/node-server` 2.x
(runtime). Built in: `node:sqlite`, `node:test`. Dev only: `typescript` 7,
`@types/node` 26, `@playwright/test`, `@biomejs/biome`.

**Storage**: SQLite 3.53 (inside Node), one file `data/kettlebird.db`,
`journal_mode = DELETE`. Photos are BLOBs in the same file.

**Testing**: `node:test` for unit, integration, and process tests. Playwright
for browser tests in Chromium and WebKit, at 360 px and 1280 px.

**Target Platform**: macOS, the developer machine, which is also the store
machine for now. Visitors use a current browser on the same computer.

**Project Type**: web application, one server-rendered web service. No
separate front end.

**Performance Goals**: the store page shows in full in under 2 s (SC-003).
Goal for the server alone: under 100 ms for `GET /` with 100 products.

**Constraints**: one process. One data file. No build step. No JavaScript in
the browser. Listens on `127.0.0.1` only. Every start-up failure gives a
plain-word message (FR-024). The owners type no commands.

**Scale/Scope**: under 100 products, 5 groups, 2 owners, 1 page. No hosting.

No open questions are left in this section. Research R1 to R15 settle every
choice.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

**Status: no gates to check.** `.specify/memory/constitution.md` is still the
blank template, with placeholders only. No principle is ratified, so no
principle can pass or fail.

Until a constitution exists, this plan holds itself to 4 rules from IDEA.md
and the spec. These rules are not a constitution and do not replace one.

| Rule | Source | Before research | After design |
|:--|:--|:--|:--|
| Two people who are not developers can run, stop, and back up the store. | IDEA.md "Whatever you build, two people must be able to run it", user story 3 | Pass | Pass: double-click start, close-window stop, copy one folder (`contracts/operator.md`) |
| One process and one data file. | Owner's technology input | Pass | Pass: one Node process; photos in the SQLite file (R5) |
| Every dependency earns its place. | Owner's input "the least" | Pass | Pass: 2 runtime packages, no native addon, no build step (R3, R4) |
| Each requirement has a test, or a named manual check. | spec "Independent Test" sections | Pass | Pass: `quickstart.md` parts B and D map every FR and SC |

## Project Structure

### Documentation (this feature)

```text
specs/001-store-catalog/
├── spec.md              # The feature spec
├── plan.md              # This file
├── research.md          # Phase 0: decisions R1 to R15
├── data-model.md        # Phase 1: tables, groups, sample checks
├── quickstart.md        # Phase 1: how to validate the feature
├── contracts/
│   ├── http-routes.md               # Routes, status codes, headers
│   ├── store-page.md                # What the page shows, HTML landmarks
│   ├── operator.md                  # Start, stop, settings, messages, owners' guide
│   └── sample-products.schema.json  # Format of samples/products.json
├── checklists/
│   └── requirements.md  # Spec quality checklist
└── tasks.md             # Phase 2, made by /speckit-tasks, not by this plan
```

### Source Code (repository root)

```text
Start Kettlebird.command     # Owners double-click this (R10)
OWNERS-GUIDE.md              # Plain-word steps for the owners
package.json                 # engines.node >=26; scripts start, test, test:e2e, typecheck, lint
package-lock.json
tsconfig.json                # erasableSyntaxOnly, verbatimModuleSyntax, noEmit, strict
biome.json
playwright.config.ts

bin/
└── start.mjs                # Plain JS: checks Node version, then loads src/main.ts

src/
├── main.ts                  # Start-up order, signals, exit codes
├── config.ts                # PORT, HOST, KETTLEBIRD_DB, KETTLEBIRD_SAMPLES
├── messages.ts              # Every plain-word message (contracts/operator.md)
├── catalog/
│   ├── groups.ts            # The 5 fixed groups: code, heading, place, unit
│   ├── product.ts           # Product type, stock mark
│   ├── price.ts             # formatPrice(): "1 290 Kč"
│   └── page-model.ts        # Groups products, sorts by name, drops empty groups
├── db/
│   ├── database.ts          # Open file, pragmas, transaction helper
│   ├── migrations.ts        # user_version steps; step 1 = schema + samples
│   └── catalog-store.ts     # listProducts(), getPhoto(id)
├── samples/
│   ├── read-samples.ts      # Reads products.json and photo files
│   └── check-samples.ts     # All FR-023 checks, plain-word errors
└── web/
    ├── app.ts               # Hono app: routes, secureHeaders, onError
    ├── photo-route.ts       # /photos/:id with placeholder fallback
    └── pages/
        ├── layout.ts        # Page frame: head, header, main
        ├── store-page.ts
        ├── closed-page.ts
        └── not-found-page.ts

public/
├── styles.css
└── placeholder.svg

samples/
├── products.json            # Shipped sample products (FR-021)
└── photos/
    ├── *.jpg                # Images made for this project
    └── CREDITS.md

data/                        # Made on first start; git-ignored
└── kettlebird.db

tests/
├── unit/                    # price, page-model, check-samples, shipped samples
├── integration/             # app.request() on a temp database
├── process/                 # spawns bin/start.mjs: start, stop, port-busy, sample errors, backup
├── e2e/                     # Playwright: 360 px and 1280 px, alt text, stock words
└── fixtures/
    └── samples-*/           # Small sample sets for single cases
```

**Structure Decision**: one project at the repo root. The server makes all
HTML, so there is no separate front end. `src/` splits by concern: `catalog/`
holds the rules and has no database or HTTP code, so unit tests need neither.
`db/` holds all SQL, so a change in `node:sqlite` touches one folder (R3).
`web/` holds all HTTP. `samples/` (data, at the root) and `src/samples/` (code)
share a name on purpose: both are "sample products" in the spec.

`.gitignore` gets `data/`, `test-results/` and `playwright-report/`.

## Requirement map

| Requirement | Where it is built | Where it is checked |
|:--|:--|:--|
| FR-001 to FR-004, FR-015 | `catalog/groups.ts`, `catalog/page-model.ts` | unit, integration |
| FR-005, FR-012, FR-013 | `web/pages/store-page.ts`, `web/photo-route.ts` | integration, e2e |
| FR-006, FR-007 | `catalog/price.ts`, `catalog/groups.ts` | unit |
| FR-008 to FR-011 | `catalog/product.ts`, `web/pages/store-page.ts` | unit, integration, e2e |
| FR-014 | `public/styles.css` | e2e |
| FR-016 | `web/app.ts` `onError`, `web/pages/closed-page.ts` | integration |
| FR-017 | `web/pages/*` (no forms) | integration |
| FR-018, FR-019 | `Start Kettlebird.command`, `bin/start.mjs`, `main.ts`, `OWNERS-GUIDE.md` | process, manual (quickstart D) |
| FR-020 | `db/database.ts` (one file, DELETE journal), `OWNERS-GUIDE.md` | process, manual |
| FR-021, FR-022 | `db/migrations.ts`, `samples/products.json` | unit, process |
| FR-023 | `samples/check-samples.ts`, `messages.ts` | unit, process |
| FR-024 | `messages.ts`, `main.ts`, `bin/start.mjs` | process |
| SC-003 | the whole request path | integration (time limit) |
| SC-001, SC-004, SC-005, SC-007 | — | manual (quickstart D) |

## Risks

| Risk | What the plan does |
|:--|:--|
| `node:sqlite` is a release candidate, so its API can still change a little. | All SQL in `src/db/`. Integration tests use the real module. |
| An owner copies `data/` while the store runs. | The guide warns before the step. The DELETE journal keeps the file whole between writes, and this feature writes only on the first start. |
| macOS blocks the `.command` file if the folder came from a download. | The store folder comes from git, which keeps the execute bit and adds no download mark. The guide says to ask the developer if macOS refuses to open it. |
| Sample images with an unclear license. | Images made for this project only, listed in `samples/photos/CREDITS.md` (R7). |
| Hono has had XSS fixes in 2026. | Use only `html` from `hono/html`, never `raw()` on data, pin ≥ 4.13.16, and test the escaping (R4). |

## Complexity Tracking

No constitution, so no violations to justify. The table in Constitution Check
lists the interim rules, and the design passes all of them.
