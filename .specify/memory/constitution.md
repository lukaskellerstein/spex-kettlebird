<!--
Sync Impact Report
- Version change: (unfilled template) → 1.0.0
- Modified principles: none renamed (initial adoption; all five template slots defined)
- Added sections: Core Principles I–V, Constraints & Scope, Development Workflow, Governance
- Removed sections: none
- Deferred TODOs: none (technology stack, payment provider and shipping price are
  deliberately left to /speckit-plan; see Principle V)
-->
# Kettlebird Constitution

## Core Principles

### I. Two People Can Run It (NON-NEGOTIABLE)
Kettlebird is run by two non-developers. Every design choice MUST be operable by them
without a developer on call.
- Hosting, deployment, backup and restore MUST each be documented as a short, step-by-step
  runbook that a non-developer can follow.
- The system MUST prefer managed or hosted services and few moving parts over custom
  infrastructure. Each additional running component MUST be justified in the plan.
- Routine work (add or edit a tea, change price or stock, hide a tea, see and ship orders)
  MUST be doable from the back office, never by editing files, code or a database.

Rationale: the business has no developer; an unoperable system is a failed system.

### II. Simplicity First
Build the smallest thing that serves the current need (YAGNI).
- Only features described in the current spec are built. Later items (such as tea sizes)
  MUST NOT be pre-built, but current data models SHOULD NOT block them.
- No accounts for customers. Checkout takes name, address and email only.
- Prefer boring, well-documented, widely used technology over novelty.

Rationale: a small shop gains nothing from complexity it must maintain.

### III. Customer Money and Data Are Safe
- Payments MUST be handled by a third-party payment provider. Card data MUST NOT touch
  or be stored by Kettlebird's own servers.
- Customer personal data (name, address, email) MUST be limited to what fulfilment
  requires, MUST be served only over HTTPS, and MUST NOT be written to logs.
- Secrets MUST NOT be committed to the repository.
- An order MUST be recorded only once, and MUST NOT be marked paid until the payment
  provider confirms it. The customer MUST receive a confirmation email for each paid order.

### IV. Back Office Is Private
- Only the two owners MAY access the back office; every back-office route and action MUST
  require authentication.
- Public pages MUST NOT expose hidden products, stock internals beyond in-stock status,
  or other customers' orders.
- Hidden products MUST be unavailable for purchase, not merely invisible in listings.

### V. Testable, Spec-Driven Delivery
- Work follows the Spec Kit flow: specify → plan → tasks → implement.
- Every user-facing requirement MUST have at least one acceptance scenario that is
  verified by an automated test or a documented manual check.
- The critical path (browse → basket → pay → confirmation email → order visible in the
  back office → marked shipped) MUST be covered by an end-to-end check before release.
- Open decisions (technology stack, payment provider, shipping charge) MUST be settled
  and recorded in the plan with reasons, not assumed silently.

## Constraints & Scope

- Market: shipping inside a single country only; orders for other destinations MUST be
  rejected at checkout with a clear message.
- Catalogue: teas grouped by kind (green, black, oolong, herbal), plus teapots and cups.
  Each product has a photo, short text, price and an in-stock indicator.
- Money: prices and totals MUST be stored and calculated in exact (integer minor-unit or
  decimal) arithmetic, never binary floating point.
- Stock: an order MUST NOT be accepted for more units than are in stock.
- Phasing: sizes (50 g, 100 g, 250 g, each with own price and stock; none for teapots and
  cups) are a later phase and MUST be specified as a separate feature.

## Development Workflow

- Work happens inside the assigned worktree and branch; the main checkout and sibling
  worktrees are not touched.
- Commit work when a part is done; never push (see CLAUDE.md).
- Each feature lives in its own spec directory with spec.md, plan.md and tasks.md kept
  consistent; changes in scope update the spec first.
- Verification (tests and the critical-path check) MUST pass in the same checkout before a
  part is considered done.
- Plans MUST include a Constitution Check against the principles above; any violation MUST
  be recorded with justification in the plan's complexity tracking.

## Governance

This constitution supersedes other practices and preferences for this repository.
- **Amendments**: proposed as a change to this file with a rationale, reviewed and approved
  by a Kettlebird owner, and accompanied by a note of any specs or plans that need updating.
- **Versioning**: semantic. MAJOR for removed or redefined principles; MINOR for added
  principles or materially expanded guidance; PATCH for clarifications and wording.
- **Compliance**: every plan and review MUST check compliance; unjustified complexity or
  violations block approval. Runtime guidance for agents lives in CLAUDE.md and
  `.claude/rules/`.

**Version**: 1.0.0 | **Ratified**: 2026-12-02 | **Last Amended**: 2026-12-02
