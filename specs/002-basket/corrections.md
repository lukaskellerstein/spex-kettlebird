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

## C3 · review, round 1 · finding F1, P3
Found: src/server.ts:50: A streamed body over 1024 bytes is read to its end before the 413
Pick: defer (you)
Why: rare and harmless; nothing is kept in memory, and a store form never sends this
State: closed: the close reads it for the later specs

## C4 · review, round 1 · finding F2, P3
Found: src/server.ts:100: A set request for a product with no line adds a new line
Pick: defer (you)
Why: only a forged request does this, and the result is held to the stock
State: closed: the close reads it for the later specs

## C5 · review, round 1 · finding F3, P3
Found: src/basket.ts:76: setAmount does not check that the amount is a whole number
Pick: defer (you)
Why: no caller can pass such a value today
State: closed: the close reads it for the later specs

## C6 · review, round 1 · finding F4, nit
Found: src/basket.ts:51: The cookie that clears the basket leaves out HttpOnly and SameSite=Lax
Pick: skip (you)
Why: the cookie is still deleted, so nothing breaks
State: closed: skipped

## C7 · review, round 1 · finding F5, nit
Found: src/basket-page.ts:25: The amount value in the basket page is not passed through escapeHtml
Pick: skip (you)
Why: amount is a number, so it cannot carry HTML
State: closed: skipped

## C8 · review, round 1 · finding F6, nit
Found: src/page.test.ts:138: A test checks for "& " over the whole store page
Pick: skip (you)
Why: style of a test; it breaks only when a template gets the text "& "
State: closed: skipped

## C9 · review, round 1 · finding F7, nit
Found: src/server.ts:191: The error log has no request method and path
Pick: skip (you)
Why: style of a log line
State: closed: skipped
