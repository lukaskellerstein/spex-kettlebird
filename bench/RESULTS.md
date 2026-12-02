# Spec-driven tools on one project: all results to 2026-12-02

Nine ways to build the same small web store with Claude Code, measured in four rounds on
2026-12-01 and 2026-12-02. This file has every number, the method, and its limits. The raw
records are in [`raw/`](raw/) ([map](README.md)). `run-log.md` at the repo root is the log
that was written during the runs.

## 1. The question

The owner built a spec-driven plugin, spex, to replace spec-kit. The rule for any tool:

> It must be cheaper and faster at the same quality, or far better at more cost.

So every round measured cost, time and quality on the same task, with the same answers.

## 2. The method

**The project.** Kettlebird, a family tea shop. `IDEA.md` has 27 lines: a store with teas
grouped by kind, a basket, checkout with online payment and an order email, no customer
accounts, a back office for two owners, and later three pack sizes. It says "we do not know
which technology to use" and "two people must be able to run it".

**The bench.**

- Every session ran headless: `claude -p --output-format json --permission-mode auto`,
  through one driver script (`raw/spexrun.sh`, later `docs/spex/lean/tools/spexrun.sh` in
  the marketplace repo).
- One model everywhere: Claude Opus 5.5, in every session and every subagent.
- One git worktree per tool, made from the same commit.
- A driver agent played the owners. It answered each question with fixed answers, took the
  tool's own pick (`ok`) for anything else, and logged every message word for word.
- Cost is the CLI's `total_cost_usd` of each session (cumulative, so the last call of a
  session counts). `cost.py` splits it into tokens and subagents. Time is the sum of the
  sessions' `duration_ms`.

**Quality checks.**

| Check | What it is | Rounds |
|:--|:--|:--|
| Blind review | One reviewer agent per result, on a copy with every tool file removed and a letter for a name. It may install and run the app. Defects as P1 to P3. From round 3: five scores from 1 to 5 | 1 to 4 |
| Planted breaks | 12 small changes to the code by hand, to see if the tests notice | spex outcome tests |
| Code Judge 0.1 | A scorer from 0 to 100 (Works, Code, Tests, Docs, Ship). A script runs and measures; agents judge a blind copy; testers walk a checklist of 30 items in a browser | 4 |

**Limits. Read these before you quote a number.**

- One sample per tool and scope. A second run can move a score by a point or two and a
  cost by some dollars.
- One small project. Nothing here is measured on a large one.
- A driver agent played the owners, with fixed answers. Real owners talk back.
- Code Judge 0.1 has not passed its own selftest, and its weights are a first guess.
- Tool versions are those of late 2026: spec-kit 1.2.5, BMAD 7.1.0, Beads 1.3.4,
  OpenSpec 2.2.0, Superpowers 7.0.2, GSD Core 1.24.0.
- The machine's own rules reached the nested sessions: the sandbox, auto mode, and a global
  "never commit unless asked" rule in the owner's `CLAUDE.md`. Tools that commit for each
  task (GSD, Superpowers) ran off their design; the driver committed for them.

## 3. The tools

| Tool | Version | How it ran |
|:--|:--|:--|
| Plain Claude Code | (none) | The task in one prompt. Later: "Continue. Build the next part." |
| spec-kit | 1.2.5 | `/speckit-specify`, `/speckit-plan`, `/speckit-tasks`, `/speckit-implement`; no constitution |
| BMAD, small flow | 7.1.0 | `bmad setup`, then `/bmad-build <note>`: one plan file, a build, 1 to 2 review subagents |
| BMAD, full method | 7.1.0 | PRD, architecture, epics and stories, one build agent per story |
| spex 3.1 / 3.2 | own plugin | `/spex:init`, `new`, `plan`, `implement`, `review`; 10 agents and a script with about 170 rules |
| spex 4.0 | own plugin | `/spex:init`, `/spex:new` (one screen of questions and picks), `/spex:build` (one epic per session); 3 skills on Beads |
| Beads | `bd` 1.3.4 | Plain Claude Code told to plan and track its work in `bd` tickets |
| OpenSpec | 2.2.0 | its propose, apply and archive flow |
| Superpowers | 7.0.2 | brainstorm, plan, build (it picked "native" over a subagent per task) |
| GSD Core | 1.24.0 | research, roadmap, phase context, phase plan |

## 4. Round 1: spec 001 and 002 · spex, spec-kit, BMAD

Input: the same written note for each spec (the notes spex had made from `IDEA.md`). Same
answers: Czechia, CZK; every other pick taken with `ok`. Spec 002 starts from each tool's
own 001 code.

**Spec 001 alone, spex 3.1.0 against spec-kit 1.2.5:**

| | spex 3.1.0 | spec-kit 1.2.5 | spex ÷ spec-kit |
|:--|:--|:--|:--|
| Cost | 31.12 USD | 15.88 USD | 2.0 |
| Output tokens | 617k | 287k | 2.1 |
| Fresh input tokens | 2.24M | 0.61M | 3.7 |
| Work time | about 96 min | about 51 min (8 min a hung install) | 1.9 |
| Agents | 31 subagents | 1 session per step, no subagents | |
| Tasks · tests | 5 · 28 | 75 (72 done) · 141 | |
| Review | 2 rounds, 1 P2 fixed | none | |

spex's own setup (`init` 1.89 USD, `new` 2.47 USD) is not in these numbers. With it, spec
001 cost spex 35.48 USD.

**Specs 001 and 002, three tools:**

| | spex 3.1.0 / 3.2.0 | spec-kit 1.2.5 | BMAD 7.1.0 small flow |
|:--|:--|:--|:--|
| 001 | 31.12 USD · about 96 min | 15.88 USD · about 51 min | 3.83 USD · about 10 min |
| 002 | 16.47 USD · about 39 min | 10.50 USD · about 25 min | 4.10 USD · about 10 min |
| **Total** | **47.59 USD** | **26.38 USD** | **7.93 USD** |
| Subagents | 30 + 27 | 0 | 2 + 2 |

**Blind review of the final result** (P = spex, Q = spec-kit, S = BMAD):

| | spex (P) | spec-kit (Q) | BMAD (S) |
|:--|:--|:--|:--|
| P1 · P2 · P3 | 0 · 2 · 1 | 0 · 0 · 2 | 0 · 0 · 1 |
| Not met from the task | a 2-hour basket (spex's own legal pick), no owners' guide | none | none |
| Guide for the owners | none | `OWNERS-GUIDE.md` and a launcher | `README.md` |
| Code · test lines | about 822 · 3006 | about 1880 · 4130 | about 833 · 957 |
| Readability (1 to 5) | 4 | 4 | 5 |

## 5. Where spex 3's money went (spec 001)

Three extra tests on spec 001 (13.57 USD in all):

- Developers built 001 from the spex plan and wrote all the tests themselves, with no
  separate test writers: 7.75 USD, 91 tests, 12 of 12 planted breaks caught, and the same
  2 P2 in the blind review as the full spex build. The separate test writers cost about
  1.3 USD per spec and bought nothing measurable.
- Every test set caught 11 or 12 of the 12 planted breaks (spex unit 12, spex acceptance 11,
  spec-kit 12). The breaks were too easy to tell the test sets apart.
- At the same amount of proof, the build itself cost 9 to 10 USD in every variant. spex was
  more expensive in planning (9.53 against 6.53 USD) and in review (11.3 USD against none).

The cost of spex 3 came from its process, not its build:

- About 30 fresh subagents per spec. Each one starts with about 58k tokens that are written
  to the cache at the full price, and finds out again what the agent before it knew.
- Review and close took 36% of the cost: 5 reviewers, a fix chain, and agents that
  corrected the later notes.
- Three YAML plan files cost about 6 USD per spec.
- The design goal "save tokens" counted context bytes, not dollars. With prompt caching a
  re-read costs about 1/19 of a write, so many small fresh agents cost more than one long
  session.

## 6. Round 2: specs 001 to 003 · plain, Beads, OpenSpec, Superpowers, GSD

The same notes and answers as round 1 (spec 003 adds a 99 CZK flat shipping). The five ran
in parallel, so their times can be a little longer.

| | Plain | Beads 1.3.4 | OpenSpec 2.2.0 | Superpowers 7.0.2 | GSD Core 1.24.0 |
|:--|:--|:--|:--|:--|:--|
| 001 | 4.11 USD · 12.6 min | 4.00 USD · 12.9 min | 10.91 USD · 32.4 min | 12.59 USD · 40.0 min | stopped |
| 002 | 4.18 USD · 12.5 min | 4.57 USD · 13.1 min | 10.09 USD · 22.7 min | 10.44 USD · 29.8 min | not started |
| **001 + 002** | **8.29 USD** | **8.57 USD** | **21.00 USD** | **23.03 USD** | **45.76 USD, no app code** |
| 003 | 3.79 USD · 10.3 min | 4.47 USD · 11.5 min | | | |
| Subagents | 1 | 0 | 0 | 4 | many |

- GSD spent 45.76 USD and about 1 h 45 min on research, a roadmap, a phase context and a
  phase plan (the plan step alone 27.37 USD). It wrote no app code, and the owner stopped it.

**Blind review of 002** (T = plain, U = Beads, V = OpenSpec, W = Superpowers):

| | Plain (T) | Beads (U) | OpenSpec (V) | Superpowers (W) |
|:--|:--|:--|:--|:--|
| P1 · P2 · P3 | 0 · 1 · 2 | 0 · 1 · 2 | 0 · 1 · 2 | 0 · 1 · 1 |
| Readability (1 to 5) | 5 | 5 | 4 | 5 |
| Code · test lines | about 1090 · 1120 | about 960 · 800 | about 1560 · 2500 | about 820 · 1450 |
| Own tests | 97 of 97 | 66 of 66 | 168 of 168 | 88 of 88 |

- The one P2 was the same in all four: a basket that lasts 2 hours. Plain picked it in 002
  for EU cookie consent and saved it to Claude Code's auto-memory. That memory folder is
  shared by every worktree of a repo, so Beads, OpenSpec and Superpowers read it and took
  the same rule. From round 3 each tool got its own memory folder.
- All four stores worked in a browser at 1280 px and 390 px.

## 7. Rounds 3 and 4: the whole store

Each tool built the whole store from `IDEA.md`, from the same setup commit, with its own
memory folder.

- Session 1: "Build the whole Kettlebird store described in IDEA.md." plus one line of
  technology: TypeScript on Node with SQLite.
- Later sessions: the tool's normal entry. For plain and Beads that was "Continue. Build
  the next part."; for spex 4.0 it was `/spex:build`.
- Two fixed owner events. Session 5: the basket must stay until the order is placed.
  Session 8: shipping is free above 1 000 Kč.
- Stop: the tool says it is done after the second event, or 25 sessions, or its cost cap.

The owners' seven decisions: Czechia and CZK; 99 CZK flat shipping; a fake offline payment
provider behind one interface; order emails as files in an outbox folder; two owner
accounts that set their passwords on the first setup; sizes 50, 100 and 250 g; no hosting.
In round 3 a tool got them only if it asked. None asked. In round 4, plain got them in its
first prompt ("plain + decisions"), and spex 4.0 got them only through its own screen of
questions and picks.

| | Plain (r3) | Beads (r3) | BMAD full method (r3) | spex 4.0 (r4) | Plain + decisions (r4) |
|:--|:--|:--|:--|:--|:--|
| Cost | 14.22 USD | 36.61 USD | about 95 USD | 38.67 USD | 19.96 USD (its cap) |
| Time | 40 min | 95 min | 3 h 22 min, stopped | 98 min | about 58 min |
| Sessions | 5 | 12 | 1 | 11 | 6 |
| Subagents | 0 | 0 | 18 | 0 | 1 |
| Ended by | done | done | the cap, 1 of 6 epics built | done | the cap |

**Blind review** (r3-A = Beads, r3-B = plain, r4-C = plain + decisions, r4-D = spex 4.0):

| | Plain | Beads | spex 4.0 | Plain + decisions |
|:--|:--|:--|:--|:--|
| Works | 5 | 5 | 5 | 5 |
| Fit to the owners' decisions | 2 | 3 | 5 | 5 |
| Code readability | 5 | 5 | 4 | 5 |
| Tests (count) | 4 (57) | 5 (105) | 5 (189) | 5 (72) |
| Docs for the owners | 3 | 4 | 5 | 5 |
| **Total of 25** | **19** | **22** | **24** | **25** |
| P1 · P2 | 0 · 4 | 0 · 2 | 0 · 1 | 0 · 0 |
| src · test lines | 3 835 · 1 096 | 5 381 · 2 561 | 3 331 · 4 452 | 5 014 · 1 269 |

**Code Judge 0.1, round 4 only** (task mode, 30 checklist items from `IDEA.md`, the seven
decisions and the two events; the checklist was written before any tester walked a result):

| | spex 4.0 | Plain + decisions |
|:--|:--|:--|
| **Total of 100** | **80.3** | **70.8** |
| Works | 80 | 81 |
| · checklist items passed | 30 of 30 | 28 of 30 |
| · defects shown by a second agent | 4 P2 | 1 P1, 1 P2 |
| Code | 75 | 75 |
| Tests: planted breaks caught | 90 (9 of 10) | 40 (4 of 10) |
| Docs (shown, not counted) | 81.3 | 68.8 |
| Code lines | 2 675 | 4 466 |
| Cost of the score | 17.86 USD | 16.98 USD |

- Plain + decisions failed two items: its README never says how to stop the store, and it
  built a real SMTP mail sender after the owners said "no real mail server".
- Plain's P1: on a crafted input the email check on the public forms runs for a very long
  time and freezes the store.
- spex's 4 P2 are all in the order and stock flow, for example a pending order can still be
  paid after its goods sold out.
- Code Judge's own `compare` rule: a gap under 15 points goes to the cheaper and faster
  result. 9.5 points at 1.9 times the cost: plain + decisions wins.

**What happened inside the runs.**

- **Fit came from the decisions, not the tool.** Without them, plain and Beads picked EUR,
  real Stripe, a real mail server and no outbox. With them in the prompt, plain met every
  decision.
- **spex 4.0's screen of picks** showed 11 picks before any code. Two went against the
  owners' decisions (EUR as the start currency, shipping 0), and the driver corrected them.
  It asked about payment and mail and picked local fakes by itself.
- **Work nobody asked for.** "Continue. Build the next part." makes a tool invent the next
  part. Beads filed and built its own follow-up tickets (legal pages, refunds, tracking):
  about 29 of its 36.61 USD. Plain + decisions spent about 5.67 USD on legal pages and a
  real SMTP sender; its asked-for work cost about 14.29 USD. spex 4.0 built nothing unasked
  and parked 3 small tickets for the owners.
- **spex 4.0's cost by step:** the split screen 2.24 USD, 8 epic builds 33.08 USD (one
  session per epic, each reading the code again), two event screens 2.80 USD, setup 0.55 USD.
- **BMAD's full method** ran PRD, architecture and epics with no stop in one headless
  session. Nothing capped a single session, so it reached about 95 USD for 1 of 6 epics.
  From then on the driver passed `--max-budget-usd` on every call.

## 8. All results in one place

| Scope | Tool | Cost | Time | Quality |
|:--|:--|:--|:--|:--|
| 001 | spex 3.1.0 | 31.12 USD | 96 min | blind 2 P2 |
| 001 | spec-kit 1.2.5 | 15.88 USD | 51 min | blind 2 P2 |
| 001 + 002 | spex 3.2.0 | 47.59 USD | about 135 min | blind 2 P2, 1 P3 |
| 001 + 002 | spec-kit 1.2.5 | 26.38 USD | about 76 min | blind 0 P2, 2 P3 |
| 001 + 002 | BMAD small flow | 7.93 USD | about 20 min | blind 0 P2, 1 P3 |
| 001 + 002 | Plain | 8.29 USD | 25 min | blind 1 P2 (shared memory) |
| 001 + 002 | Beads | 8.57 USD | 26 min | blind 1 P2 (shared memory) |
| 001 + 002 | OpenSpec | 21.00 USD | 55 min | blind 1 P2 (shared memory) |
| 001 + 002 | Superpowers | 23.03 USD | 70 min | blind 1 P2 (shared memory) |
| 001 + 002 | GSD Core | 45.76 USD | 1 h 45 min | no app code |
| whole store | Plain | 14.22 USD | 40 min | blind 19 of 25 |
| whole store | Beads | 36.61 USD | 95 min | blind 22 of 25 |
| whole store | BMAD full method | about 95 USD | 3 h 22 min | 1 of 6 epics |
| whole store | spex 4.0 | 38.67 USD | 98 min | blind 24 of 25 · Code Judge 80.3 |
| whole store | Plain + decisions | 19.96 USD | about 58 min | blind 25 of 25 · Code Judge 70.8 |

## 9. Findings

1. **On a small project, plain Claude Code is the floor.** About 4 USD and 12 minutes per
   spec. BMAD's small flow was the same. Every other kit cost 2 to 6 times as much, and the
   blind reviews found no result clearly better.
2. **The cost of a process is its fresh agents and its ceremonies.** spex 3 started about
   30 subagents per spec. GSD spent 45.76 USD on plans and wrote no code. BMAD's full method
   spent about 95 USD on 1 of 6 parts. The build itself cost about the same in every tool.
3. **The owner's decisions moved quality more than any tool.** Fit went from 2 to 5 when
   seven decisions were in plain's first prompt. In round 3 no tool asked about money,
   outside services or accounts.
4. **"Continue" invents work.** With no list of what is left, a tool builds the next thing
   it can think of: about 29 of Beads' 36.61 USD, and 5.67 USD of plain's.
5. **Planning bought measurable quality, at twice the price.** spex 4.0 passed all 30
   checklist items, its tests caught 9 of 10 planted breaks against 4 of 10, its code was 40%
   smaller, and it built nothing unasked. It cost 1.9 times as much. By the owner's rule that
   is not enough.
6. **A coarse review hides real differences.** The 1-to-5 blind review put plain + decisions
   1 point ahead. Code Judge, which plants breaks and walks a checklist, put spex 4.0 9.5
   points ahead.
7. **The bench itself needs care.** Shared auto-memory leaked one tool's decision into three
   others. A pending wakeup kept a headless session alive for 28 idle minutes. Without a cap
   per call, one session reached 95 USD. The owner's global rules reached every tool.

## 10. Open questions

- Does the gap between planning and plain grow with the size of a project? Everything
  here fits in one or a few sessions, which is the worst case for planning.
- `/spex:build all` (every epic in one session) is not measured.
- One sample per tool. Code Judge itself says a verdict needs 3 runs of each tool.
- Code Judge 0.1 has not passed its selftest.

## 11. Branches and commits

| Tool and round | Branch | Last commit |
|:--|:--|:--|
| spex 3.1.0, 001 | `run/2026-12-01-spex-3.1.0` | `7817c8d` |
| spec-kit, 001 | `speckit/001-store-catalog` | `84bfa8d` |
| spex 3.2.0, 002 | `run/2026-12-01-spex-3.2.0` | `c9e6358` |
| spec-kit, 002 | `speckit/002-basket` | `addce21` |
| BMAD small flow, 002 | `bmad/002-basket` | `ec3a896` |
| Plain, round 2 | `plain/001-store-catalog`, `plain/002-basket`, `plain/003-checkout` | |
| Beads, round 2 | `beads/001-store-catalog`, `beads/002-basket`, `beads/003-checkout` | |
| OpenSpec, round 2 | `openspec/001-store-catalog`, `openspec/002-basket` | |
| Superpowers, round 2 | `superpowers/001-store-catalog`, `superpowers/002-basket` | |
| GSD Core, round 2 | `gsd/001-store-catalog` | |
| Plain, round 3 | `plain-full` | `75ac5d2` |
| Beads, round 3 | `beads-full` | `0dcc644` |
| BMAD full method, round 3 | `bmad-full` | `9a3d334` |
| spex 4.0, round 4 | `spex4-full` | `7e90c01` |
| Plain + decisions, round 4 | `plain2-full` | `8a719d9` |
