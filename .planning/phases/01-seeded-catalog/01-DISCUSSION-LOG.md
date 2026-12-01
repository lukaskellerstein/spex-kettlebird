# Phase 1: Seeded Catalog - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-01
**Phase:** 1-Seeded Catalog
**Areas discussed:** Data in the first migration, Seed products, A bad seed product, Start behavior

The session had no AskUserQuestion tool, so every question was asked as plain
text, with one area per turn and a recommended pick for each question. The
user picked all four areas.

---

## Data in the first migration

**Q1 · Does migration 001 store every card field now?**

| Option | Description | Selected |
|--------|-------------|----------|
| A — all fields now | Name, kind, short text, photo, tea weight, price, stock; Phase 2 only changes the view | ✓ |
| B — only what Phase 1 shows | Phase 2 adds the rest with migration 002 and a new seed format | |

**Q2 · Does the tea weight go on the offer row, not on the product?**

| Option | Description | Selected |
|--------|-------------|----------|
| Yes, on the offer row | Whole grams; NULL for teapots and cups; in 009 each size is one offer row | ✓ |
| No, on the product row | 009 would have to move it | |

**Q3 · Do we store only the final price with VAT, and no VAT rate yet?**

| Option | Description | Selected |
|--------|-------------|----------|
| Yes | 003 adds VAT rates with a migration if the owners pay VAT | ✓ |
| No | Add a VAT rate column now | |

**User's choice:** `ok` (all recommended picks).

---

## Seed products

**Q1 · Do we seed 12 products in this mix?** (Green 3, Black 3, Oolong 2,
Herbal 2, Teapots and cups 2; out of stock: 1 green, 1 herbal; teas in 50 g or
100 g packs)

| Option | Description | Selected |
|--------|-------------|----------|
| Yes, as proposed | 50 g or 100 g packs, real CZK prices | |
| Other | User's change | ✓ |

**User's choice:** "1 ok, but every tea is loose tea, priced per 100 g pack."
**Notes:** The mix stays. Every tea is a 100 g pack; no 50 g packs.

**Q2 · Real tea names, English short texts, and some Czech letters?**

| Option | Description | Selected |
|--------|-------------|----------|
| A | Real tea names, English texts, 1 or 2 Czech herbal names like `Máta a meduňka` | ✓ |
| B | Everything in Czech | |
| C | Everything in English, no Czech letters | |

**Q3 · Do the seed photos come from free stock photo sites?**

| Option | Description | Selected |
|--------|-------------|----------|
| A | Free-license photos (Unsplash or Pexels), committed, with `CREDITS.md` | ✓ |
| B | Script-made tiles with the product name | (fallback) |
| C | The user gives the photos | |

**Q4 · Is the order in the seed file the order on the page?**

| Option | Description | Selected |
|--------|-------------|----------|
| Yes, file order | Stored as position 10, 20, 30 | ✓ |
| No | Position numbers written by hand in the seed | |

---

## A bad seed product

**Q1 · If one seed product is bad, does the store load nothing and refuse to start?**

| Option | Description | Selected |
|--------|-------------|----------|
| A | Check the whole file, list every problem, load nothing, exit non-zero | ✓ |
| B | Skip bad products, warn, start with the rest | |

**Q2 · Are these the checks for each seed product?** (kind, whole koruna price
above 0, whole stock 0 or more, non-empty name and text, unique slugs, tea
weight 100 g and no weight on teaware, named photo exists and is at most
300 KB)

| Option | Description | Selected |
|--------|-------------|----------|
| Yes | As listed | ✓ |

**Q3 · Once the data file has products, does a start skip the seed file?**

| Option | Description | Selected |
|--------|-------------|----------|
| Yes | Start does not read the seed; prints one line | ✓ |
| No | | |

**Q4 · Does the dev-only reset command need an explicit `--yes`?**

| Option | Description | Selected |
|--------|-------------|----------|
| Yes | Without `--yes` it prints what it will delete and stops | ✓ |
| No | | |

**User's choice:** `ok` (all recommended picks).

---

## Start behavior

**Q1 · Does the store listen only on this machine, with a `HOST` override?**

| Option | Description | Selected |
|--------|-------------|----------|
| Yes | `127.0.0.1:3000` default; `HOST` and `PORT` override | ✓ |
| No | | |

**Q2 · If the port is busy, does the store stop with a plain message?**

| Option | Description | Selected |
|--------|-------------|----------|
| A | Stop and name the port and the `PORT=3001 npm start` command | ✓ |
| B | Take the next free port without asking | |

**Q3 · Does the data file live in `data/kettlebird.db` in the repo folder?**

| Option | Description | Selected |
|--------|-------------|----------|
| A | `data/kettlebird.db` in the repo, gitignored, path from code location, `DB_PATH` override | ✓ |
| B | A folder outside the repo, like `~/Kettlebird/` | |

**Q4 · Does the start print these lines?** (seed loaded line on first start,
address, data file path, product count with out-of-stock count, how to stop;
Node version check first)

| Option | Description | Selected |
|--------|-------------|----------|
| Yes | As shown | ✓ |

**User's choice:** `ok` (all recommended picks).

---

## Claude's Discretion

- How plain the Phase 1 page is (default: semantic HTML and a very small
  stylesheet).
- The exact 12 products, texts, prices inside the agreed ranges, stock numbers,
  and photos.
- Column names, seed JSON field names, slug format, where the 5 groups are
  inserted.
- The exact wording of startup lines and error messages.

## Deferred Ideas

- VAT rate per product: milestone 003, only if the owners pay VAT.
- Photo placeholder look and card layout: Phase 2.
- A running-store guard for restore: Phase 3.
