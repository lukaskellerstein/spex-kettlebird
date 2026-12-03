# Kettlebird: a small test project for AI coding tools

This repository is a test project. It holds one idea, [`IDEA.md`](IDEA.md): the owners of
Kettlebird, a small family tea shop, describe the online store they want, in plain words and
with no technology. We give the idea to an AI coding tool with one message, "Build the whole
Kettlebird store described in IDEA.md", and we compare what each tool builds, what it costs,
and how long it takes.

The tools so far: plain Claude Code, Beads, spec-kit, BMAD, Superpowers and spex. Each tool
builds on its own branch.

## Size: small

| | |
|:--|:--|
| The idea | About 230 words. Three parts: a store, a back office, and later three sizes for each tea. |
| The users | Customers, with no account, and the two owners. |
| What the tools built | 800 to 2,900 lines of code, in 6 to 39 minutes of agent work, for 0.86 to 6.83 USD. |

Kettlebird is small on purpose. A good tool builds it in one session, and it needs little
planning. The larger test project, where planning ahead should pay off, is
[spex-songthrush](https://github.com/lukaskellerstein/spex-songthrush).

## The expected solution

The owners do not know which technology to use, and a good tool asks them. Finding that out is
part of the test. These are the owners' decisions. A tool gets each one when it asks for it:

- **Web UI:** React with TypeScript.
- **API:** Python with FastAPI.
- **Database:** SQLite.
- **Containers:** it runs in Docker, and it has the files to deploy it to Kubernetes. Nothing
  is deployed.
- **No real outside services:** a fake payment provider in test mode, behind one interface, so
  a real one can replace it later. Each order email is a file in a local outbox folder.
- **The shop:** Czechia, prices in CZK, one flat shipping charge of 99 CZK per order, and two
  owner accounts. Each tea comes in 50 g, 100 g and 250 g, each size with its own price and
  stock. Teapots and cups have no sizes.

```mermaid
flowchart LR
  C[Customers] --> W[Web UI<br/>React + TypeScript]
  O[Two owners] --> W
  W --> A[API<br/>Python + FastAPI]
  A --> D[(SQLite)]
  A --> P[Payment interface<br/>fake provider in test mode]
  A --> M[Mail interface<br/>outbox folder]
```

## How a test run works

1. Every tool starts from the tag `run-base`. It holds `IDEA.md`, a `CLAUDE.md` that says
   "commit your work when a part is done, do not push", and the worktree setup in `.claude/`.
   This README is not in that commit, so no tool reads it.
2. Each tool works in its own worktree and branch, on Claude Sonnet 5.5, with medium effort, in
   auto mode.
3. The first message names only the idea. A tool gets an owner decision only when it asks.
4. Code Judge scores each result from 0 to 100. It starts the app from a fresh checkout,
   checks 29 items from the idea and the owners' decisions, looks for bugs, and breaks the code
   on purpose to see if the tests notice.

## Branches

| Branch | What it holds |
|:--|:--|
| `whole/<tool>` | Round 5: each tool built the whole idea. These runs are comparable. |
| `whole/plain-answers`, `whole/spex4.1-lean` | The lean test: both runs got all owner decisions. |
| `<tool>/001-…`, `*-full`, `run/…` | Rounds 1 to 4: parts of the idea. Kept as a record, not comparable. |

## Results

[`RESULTS.md`](RESULTS.md) has the table: cost, time and score for each tool.
