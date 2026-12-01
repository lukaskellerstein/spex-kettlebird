# Kettlebird

## What This Is

Kettlebird is the online store of a small family business. They sell loose-leaf
tea, and a few teapots and cups. Today people order by email or by phone, and
the two owners write every order into a notebook. The store replaces that.

This first milestone (note 001, "Store catalog") is the first page of the store:
a visitor sees what is for sale, and if it is in stock. It is also the app that
every later milestone builds on.

## Core Value

A visitor sees every product that Kettlebird sells — its photo, its short text,
its price, and if it is in stock — without an email or a call.

## Business Context

- **Customer**: people who buy loose-leaf tea, teapots and cups; the two owners run the store
- **Revenue model**: product sales; basket, checkout and payment come in later milestones (002, 003, 004)
- **Success metric**: for 001, every product in the data shows on the page, with the correct stock state
- **Strategy notes**: `IDEA.md` (the whole store); spex note 001 (this milestone)

## Requirements

### Validated

(None yet — ship to validate)

### Active

- [ ] A visitor sees the teas, grouped by kind: green, black, oolong, herbal
- [ ] Teapots and cups show in their own group, "Teapots and cups", after the four tea kinds
- [ ] Each product shows a photo, a short text, a price, and if it is in stock
- [ ] A product that is not in stock stays on the page, marked "Out of stock"
- [ ] All prices show in Czech koruna (CZK)
- [ ] The first products come from a seed file in the repo: a few sample teas, teapots and cups, with photos and texts
- [ ] Two people with no developer can run the store: one process to start, one data file to back up

### Out of Scope

- Basket — milestone 002
- Checkout (name, address, email, confirmation email, shipping inside Czechia) — milestone 003
- Online payment — milestone 004
- Back office (add, change, hide a tea; change price and stock) — milestones 006 and 007
- Order list and "mark as shipped" — a later milestone, not 001
- Login for the two owners — comes with the back office, not 001
- Sizes (50 g, 100 g, 250 g, each with its own price and stock) — milestone 009
- Hosting, domain, go-live — this is a test project; the store runs on the developer machine (decided 2026-12-01, list question 1=B)
- Customer accounts — by design: people buy without an account (`IDEA.md`)

## Context

- **Source.** `IDEA.md` describes the whole store. Spex note 001 cuts out this
  first milestone. Later notes (002 to 010) become later milestones.
- **Owners.** Two people, no developer. They do not know which technology to use.
  Whatever runs the store, the two of them must be able to run it.
- **Machine.** The developer machine has Node v26.1.0 and Playwright 1.65.1. The
  repo has no app code yet (greenfield).
- **Later work that shapes 001.**
  - Sizes (009): each tea gets three sizes, each with its own price and stock.
    Teapots and cups have no sizes. The 001 data model must not block this.
  - Back office (006, 007): the owners change products, price and stock. In 001
    the data comes from a seed file only.
  - Checkout (003): ships only inside Czechia. That is also why the prices in
    001 are in Czech koruna (CZK).
- **Unknowns from the idea, not part of 001.** How online payment works, and what
  to charge for shipping.

## Constraints

- **Tech stack**: one small web app in TypeScript on Node, with SQLite — one process and one data file is the least that two people must run and back up
- **Operations**: start the store with one command; back it up and restore it with one command each, and the backup is one file — two people with no developer run it, and a plain copy of the data file while the store runs can lose data (research, 2026-12-01)
- **Hosting**: none; the store runs on the developer machine — test project, no go-live
- **Data model**: products must allow sizes later (teas only) without a rewrite — milestone 009 adds them
- **Currency**: Czech koruna (CZK) — the store sells in Czechia, and the checkout (003) ships only inside Czechia

## Key Decisions

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| One web app in TypeScript on Node, with SQLite | One process and one data file is the least to run and back up; Node and Playwright are already on the machine | — Pending |
| Teapots and cups show in their own group, after the four tea kinds | Kettlebird sells them (`IDEA.md`), and they have no sizes | — Pending |
| A product that is out of stock stays visible, marked "Out of stock" | The store "shows if we have it in stock" | — Pending |
| First products come from a seed file in the repo | Test project; the back office (007) comes later | — Pending |
| No hosting; the store runs on the developer machine | Test project (2026-12-01, list question 1=B) | — Pending |
| Country is Czechia; prices are in Czech koruna (CZK) | The owners decided (2026-12-01); checkout (003) ships only inside Czechia | — Pending |
| Each tea shows one package weight and its price per kg | Czech Prices Act §13 asks for a unit price on packaged food; in 009 the one weight becomes one of three sizes (decided 2026-12-01) | — Pending |
| Page labels are English, and all of them are in one file | Note 001 quotes English labels; Czech text is a go-live duty, and go-live is out of scope (decided 2026-12-01) | — Pending |
| The roadmap is cut as a vertical MVP | Each phase gives something the owners can open and see (decided 2026-12-01) | — Pending |

## Evolution

This document evolves at phase transitions and milestone boundaries.

**After each phase transition** (via `/gsd-transition`):
1. Requirements invalidated? → Move to Out of Scope with reason
2. Requirements validated? → Move to Validated with phase reference
3. New requirements emerged? → Add to Active
4. Decisions to log? → Add to Key Decisions
5. "What This Is" still accurate? → Update if drifted

**After each milestone** (via `/gsd-complete-milestone`):
1. Full review of all sections
2. Core Value check — still the right priority?
3. Audit Out of Scope — reasons still valid?
4. Update Context with current state

---
*Last updated: 2026-12-01 after initialization*
