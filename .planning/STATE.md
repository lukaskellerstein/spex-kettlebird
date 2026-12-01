---
gsd_state_version: "1.0"
current_phase: 1
current_phase_name: Seeded Catalog
status: executing
stopped_at: Phase 1 context gathered
last_updated: "2026-12-01T13:55:42.942Z"
last_activity: 2026-12-01
last_activity_desc: Roadmap created (3 phases, vertical MVP, 23/23 v1 requirements mapped)
state_head: dd8bee2769ae1a9d79b77e698fb15f5613fa06a6
progress:
  total_phases: 3
  completed_phases: 0
  total_plans: 4
  completed_plans: 0
  percent: 0
---

# Project State

## Project Reference

See: .planning/PROJECT.md (updated 2026-12-01)

**Core value:** A visitor sees every product that Kettlebird sells — its photo, its short text, its price, and if it is in stock — without an email or a call.
**Current focus:** Phase 1 — Seeded Catalog

## Current Position

Phase: 1 (Seeded Catalog) — READY TO EXECUTE
Plan: 0 of TBD in current phase
Status: Ready to execute
Last activity: 2026-12-01 — Roadmap created (3 phases, vertical MVP, 23/23 v1 requirements mapped)

Progress: [░░░░░░░░░░] 0%

## Performance Metrics

**Velocity:**
- Total plans completed: 0
- Average duration: -
- Total execution time: 0.0 hours

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| - | - | - | - |

**Recent Trend:**
- Last 5 plans: -
- Trend: -

*Updated after each plan completion*

## Accumulated Context

### Decisions

Decisions are logged in PROJECT.md Key Decisions table.
Recent decisions affecting current work:

- [Roadmap]: 3 phases, cut as a vertical MVP (coarse granularity); each phase ends with something the owners can open and see
- [Phase 1]: Walking skeleton front-loads the data model: product/variant (offer row) split, integer haléře in STRICT tables, stock as a quantity, migrations via PRAGMA user_version, one SQLite file with journal_mode=DELETE
- [Phase 1]: Research recommends seeding only into a new, empty data file (logged loudly), with any reseed behind a dev-only command
- [Phase 1]: Research recommends no `is_visible` column in 001; the back office (006/007) adds it with a migration

### Pending Todos

None yet.

### Blockers/Concerns

- [Phase 1]: Decide whether package weight goes on the offer row now (empty for teapots and cups), or Phase 2 adds it with migration 002; either way it must line up with sizes in 009
- [Phase 2]: Research flag: how the per-kg price rounds and is shown (the unit is fixed as per kg by PRICE-03); check before planning
- [Phase 2]: Assert CZK prices with a regex in tests; `Intl` output uses U+00A0 spaces
- [Phase 3]: Restore must detect a running store (lock/pid file or port probe); decide during planning
- [All]: Parallel worktrees may collide on the dev-server port; e2e tests use a temp data file and a free port

## Deferred Items

Items acknowledged and deferred at milestone close, most recent first:

| Category | Item | Status | Deferred At | Milestone |
|----------|------|--------|-------------|-----------|
| *(none)* | | | | |

## Session Continuity

Last session: 2026-12-01T12:56:35.905Z
Stopped at: Phase 1 context gathered
Resume file: .planning/phases/01-seeded-catalog/01-CONTEXT.md
