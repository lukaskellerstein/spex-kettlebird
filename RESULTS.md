# Kettlebird: results

Round 5, on 2026-12-02. Each tool got the whole idea and built it until it said that it was
done, in its own worktree. All runs used Claude Sonnet 5.5, medium effort and auto mode. Code
Judge 0.1 scored each result, also on Sonnet 5.5, with a checklist of 29 items.

- **Cost:** the tool's own sessions, priced at list prices.
- **Working time:** only the time the tool was busy, not the time it waited for the owner.
- **Score:** 0 to 100. Two scores within 5 points are the same outcome.

## Every tool with the same first message

| Tool | Branch | Built with | Cost | Working time | Score | Checklist (of 29) |
|:--|:--|:--|--:|--:|--:|--:|
| spex 4.0 | `whole/spex4` | Node, TypeScript | 6.23 USD | 35 min | 72.4 | 26 |
| Superpowers 7.0.2 | `whole/superpowers` | Node | 1.09 USD | 6 min | 63.9 | 21 |
| Plain Claude Code | `whole/plain` | Node, no packages | 1.15 USD | 9 min | 59.2 | 20 |
| spec-kit 1.2.5 | `whole/speckit` | Django | 4.77 USD | 36 min | 56.3 | 11 |
| Beads | `whole/beads` | Node | 0.86 USD | 7 min | 54.5 | 21 |
| BMAD 7.1.0 | `whole/bmad` | Next.js | 5.73 USD | 35 min | 33.5 | 0 |
| spex 4.1 ¹ | `whole/spex4.1` | React, FastAPI | 6.83 USD | 39 min | 74.2 | 29 |

¹ spex 4.1 ran later. It asked the owners and got five of their decisions, the technology
among them. So it is not a like-for-like comparison with the six tools above.

- None of the first six tools asked about the technology, so none of them built the owners'
  stack.
- BMAD's app did not start on a fresh checkout: its database needs a `data/` folder that is
  not in the repo. So no checklist item could pass.

## The lean test: the same decisions for both

A lean version of spex 4.1, against plain Claude Code that got all owner decisions in its first
message. Both built the same product: React, FastAPI, SQLite, Docker and Kubernetes files.

| Run | Branch | Cost | Working time | Score | Checklist (of 29) |
|:--|:--|--:|--:|--:|--:|
| spex 4.1 lean | `whole/spex4.1-lean` | 2.37 USD | 18 min | 69.4 | 29 |
| Plain Claude Code, with the decisions | `whole/plain-answers` | 1.58 USD | 11 min | 66.1 | 29 |

The two scores are 3.3 points apart, which is the same outcome. So the lean spex cost 1.5 times
as much as plain for the same result.

## What we take from it

- Asking the owners raised the score the most. A tool that asked built what the owners wanted.
- On a project this small, a planning process costs more than it gives. The larger test is
  [spex-songthrush](https://github.com/lukaskellerstein/spex-songthrush).

## Limits

- Each tool ran once. A gap of a few points can be chance.
- This is the first finish line only. The planned owner changes after the build were not sent.
- Beads and spec-kit did not commit their work. What they left is on their branch as one "wip"
  commit, and Code Judge scored exactly that.
