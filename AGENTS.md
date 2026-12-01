<!-- bmad:context -->
<!-- Verified 2026-12-01 against f69a2d6. Managed by bmad-project-context; edits inside this block are replaced on refresh. Keep anything you want preserved outside the markers. -->

## Kettlebird

Online store for Kettlebird, a two-person family tea business: a shop for customers and a back office for the two owners. No stack is chosen and no code exists yet. The owners' brief is `IDEA.md`; BMad planning artifacts go in `_bmad-output/`.

## Policy

- Follow `.claude/rules/worktree.md` — where you work, and which git actions need the user's explicit ask. Claude Code loads it on its own; Codex, read it at session start.
- Commit your work when a part is done; never push. This standing rule is the explicit ask that `.claude/rules/worktree.md` requires before a commit.
- Leave setup and tooling changes uncommitted — `_bmad/`, `.claude/`, `skills-lock.json`, `AGENTS.md`, `CLAUDE.md` — and list them for the user, who commits them.
- Never hand-edit `_bmad/scripts/`, `_bmad/method/scripts/` or `.claude/skills/` — `bmad setup` and `npx skills update` overwrite them. Change BMad behavior in `_bmad/custom/` with the `bmad-customize` skill.

<!-- /bmad:context -->
