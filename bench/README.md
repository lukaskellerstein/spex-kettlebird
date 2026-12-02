# bench

The records of the tool comparison on this repo, 2026-12-01 and 2026-12-02.

- [`RESULTS.md`](RESULTS.md): every number, the method and its limits, in one file.
- `raw/`: the text records of the runs, copied from the measuring session's temporary folder.
  Code copies, browser profiles and screenshots are left out. A scan found no secret value.

## The map of `raw/`

| Folder | Round | What is in it |
|:--|:--|:--|
| `run-2026-12-01/` | 1 | spex 3.1.0 on spec 001 (steps `01` to `14`) and spec-kit 1.2.5 on 001 (`sk-01` to `sk-05`): one JSON per headless call, its stderr, and the original run log |
| `compare/` | 1 | spec 002: spex 3.2.0 (`sx2-*`), spec-kit (`sk2-*`), BMAD small flow on 001 and 002 (`bm-*`, `bm2-*`); the notes the tools got; `excl.txt`, the file list removed from blind copies |
| `judge/`, `spextests/` | 1 | the spex outcome tests on 001: the blind review brief (`TASK.md`), the planted breaks (`mutate.py`, `mutate_t1.py`), the plan the developers built from |
| `history/` | before | how spex 2 and 3 were reviewed and changed, 5 to 17 November |
| `r2/` | 2 | the brief, the notes 001 to 003, one folder per tool (logs and JSON), `reviews.md` (the blind reviews of 002), `memory-leak/` (the auto-memory notes that leaked between tools) |
| `r3/` | 3 | the brief, `plain/`, `beads/`, `bmad/` (logs and JSON), the tools' own memory folders |
| `r3b-*` | 3 | the blind reviewer's checks of the running apps |
| `r4/` | 4 | the brief, `spex4/` and `plain2/` (logs, JSON, spex's first screen), memory folders |
| `r4/cj/` | 4 | Code Judge: the task file (`kettlebird-full.yaml`), the result files, the two scorecards with the agents' YAML, `compare.md` |
| `agent-reports/` | all | the brief and the final report of all 31 subagents of the session: blind reviews, drivers, outcome tests |
| `spexrun.sh` | all | the headless driver, as used in rounds 1 and 2 |

Blind letters: X = spex 3.1.0, Y = spec-kit (spec 001, outcome tests); P = spex,
Q = spec-kit, S = BMAD (round 1); T = plain, U = Beads,
V = OpenSpec, W = Superpowers (round 2); r3-A = Beads, r3-B = plain (round 3); r4-C = plain
with the owners' decisions, r4-D = spex 4.0 (round 4).

Each `LOG.md` names the session ids. The full session transcripts stay in Claude Code's
project folders on the measuring Mac (`~/.claude/projects/-Users-…-spex-ecommerce*/<id>.jsonl`).
