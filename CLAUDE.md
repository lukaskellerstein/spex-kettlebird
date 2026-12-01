# Project Instructions for AI Agents

This file provides instructions and context for AI coding agents working on this project.

<!-- BEGIN BEADS INTEGRATION v:1 profile:minimal hash:1105d646 -->
## Beads Issue Tracker

This project uses **bd (beads)** for issue tracking. Run `bd prime` to see full workflow context and commands.

### Quick Reference

```bash
bd ready              # Find available work
bd show <id>          # View issue details
bd update <id> --claim  # Claim work
bd close <id>         # Complete work
```

### Rules

- Use `bd` for ALL task tracking — do NOT use TodoWrite, TaskCreate, or markdown TODO lists
- Run `bd prime` for detailed command reference and session close protocol
- Use `bd remember` for persistent knowledge — do NOT use MEMORY.md files

**Architecture in one line:** issues live in a local Dolt DB; sync uses `refs/dolt/data` on your git remote; `.beads/issues.jsonl` is a passive export. See https://github.com/gastownhall/beads/blob/main/docs/core-concepts/sync-concepts.md for details and anti-patterns.

## Agent Context Profiles

The managed Beads block is task-tracking guidance, not permission to override repository, user, or orchestrator instructions.

- **Conservative (default)**: Use `bd` for task tracking. Do not run git commits, git pushes, or Dolt remote sync unless explicitly asked. At handoff, report changed files, validation, and suggested next commands.
- **Minimal**: Keep tool instruction files as pointers to `bd prime`; use the same conservative git policy unless active instructions say otherwise.
- **Team-maintainer**: Only when the repository explicitly opts in, agents may close beads, run quality gates, commit, and push as part of session close. A current "do not commit" or "do not push" instruction still wins.

## Session Completion

This protocol applies when ending a Beads implementation workflow. It is subordinate to explicit user, repository, and orchestrator instructions.

1. **File issues for remaining work** - Create beads for anything that needs follow-up
2. **Run quality gates** (if code changed) - Tests, linters, builds
3. **Update issue status** - Close finished work, update in-progress items
4. **Handle git/sync by active profile**:
   ```bash
   # Conservative/minimal/default: report status and proposed commands; wait for approval.
   git status

   # Team-maintainer opt-in only, unless current instructions forbid it:
   git pull --rebase
   git push
   git status
   ```
5. **Hand off** - Summarize changes, validation, issue status, and any blocked sync/commit/push step

**Critical rules:**
- Explicit user or orchestrator instructions override this Beads block.
- Do not commit or push without clear authority from the active profile or the current user request.
- If a required sync or push is blocked, stop and report the exact command and error.
<!-- END BEADS INTEGRATION -->


## Build & Test

Needs Node 26+ (runs `.ts` directly, has `node:sqlite`). No runtime packages.

```bash
npm install          # dev tools only: typescript, @playwright/test
npm start            # store on http://localhost:3000, data in data/kettlebird.db
npm run typecheck    # tsc --noEmit
npm test             # node:test unit tests in test/
npm run test:e2e     # Playwright (desktop + phone); server on :4391 with KETTLEBIRD_DB=:memory:
npm run check        # all three
```

Chromium cannot start inside the Claude Code macOS sandbox. Run Playwright outside it.

## Architecture Overview

One Node process (`src/server.ts`) and one SQLite file. `src/app.ts` routes requests; pages are server-rendered HTML from `src/page.ts`; static files come from `public/`. Schema steps live in `MIGRATIONS` in `src/db.ts` (`PRAGMA user_version`). A new data file is filled from `seed/catalog.json` in the same transaction.

## Conventions & Patterns

- Build HTML only with the `html` tagged template (`src/html.ts`). It escapes every value.
- Prices are integer hundredths (haléř) of CZK: 18900 is 189 Kč. Currency and number format (cs-CZ) are in `src/config.ts`; page text is English.
- Write erasable TypeScript only (no enums, no parameter properties); import with `.ts` extensions.
- Never edit a shipped migration; append a new one.
