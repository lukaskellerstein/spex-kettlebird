# What changed in 002-basket, and why

spec.md says what is true now. This file says how the spec got there. The script writes each entry.
An entry is open until its work is done.

## C1 · implement, round 1 · T04 holds a record that T05 builds
Found: T04 stays red: TS16 (REQ-002-013 AC-2) POSTs /basket/remove, which only T05 builds
Was: REQ-002-013 was listed in both T04 and T05, so TS16 ran in T04's verify
Changed: T04 drops REQ-002-013 (T05 keeps it) · no test planned again
Why: tasks.yaml:152 and :185 both list REQ-002-013; T04's instructions name only POST /basket/add. Decider, high confidence
State: closed: the script stamped the changed plan

## C2 · implement · T04 and T05 context over the limit
Found: spex end refused: TASK-CONTEXT, T04 and T05 context 27 KB, limit 24
Was: both tasks pointed at the whole src/server.test.ts, which grew while they were built
Changed: T04, T05 context narrowed to src/server.test.ts:1-148
Why: the fix text of TASK-CONTEXT; spex check now gives 0 errors
State: closed: the script stamped the changed plan
