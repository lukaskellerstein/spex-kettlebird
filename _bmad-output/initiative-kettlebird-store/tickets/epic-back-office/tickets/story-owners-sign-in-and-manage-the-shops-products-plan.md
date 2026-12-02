---
title: "Owners sign in and manage the shop's products"
type: feature
ticket: 1
created: '2026-12-02'
status: done
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
---

## Intent

**Problem:** Owners have no back office; the repo has no app.

**Approach:** Scaffold Next.js + TypeScript on an embedded Postgres (PGlite) in dev and managed Postgres via DATABASE_URL in production; add catalog module, emailed-link sign-in with an owner allowlist, and admin pages.

## Tasks & Acceptance

**Execution:**
- [x] `db/migrations.ts`, `modules/platform/*` -- schema, db adapter, config, money, mail, photo storage
- [x] `modules/catalog/catalog.ts` -- products with one default variant, hide, stock vs live holds
- [x] `modules/backoffice/auth.ts`, `guard.ts` -- single-use links, signed sessions, one owner check
- [x] `app/login`, `app/admin` -- sign-in and product screens; every page and action calls requireOwner
- [x] `tests/backoffice-products.test.ts` -- covers criteria 1-7

## Implementation Notes

- Sign-in link opens a page with a button; the token is spent on click so mail scanners cannot use it.
- Verified: 14 tests pass, typecheck clean, `next build` ok, running server redirects /admin, /admin/orders, /admin/products/new to /login and 404s unknown uploads.
- Review (quick): self-review of auth and stock paths; no findings left open.
