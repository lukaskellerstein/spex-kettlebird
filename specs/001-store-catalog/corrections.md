# What changed in 001-store-catalog, and why

spec.md says what is true now. This file says how the spec got there. The script writes each entry.
An entry is open until its work is done.

## C1 · plan · the note did not fit the code (small)
Found: 006 only signs in: "No teas or orders here: 007 and 008" (specs/006-back-office-sign-in/spec.md:23); 007 changes the teas, 008 shows the orders
Was: No back office: 006 and 007 change the teas
Changed: No back office: 006 signs in, 007 changes the teas, 008 shows the orders
Why: The reference after the colon named the wrong spec. What 001 leaves out stays the same, and the list of specs stays the same.
State: closed: no more work

## C2 · plan · the note did not fit the code (small)
Found: 009 takes the 50 g and 250 g prices and stock "from the seed file of 001" (specs/009-tea-sizes-store/spec.md:36), but 001 has no sizes (spec.md:20 "No sizes: 009")
Was: (no decision on what the seed file holds)
Changed: D1: The seed file of the first teas holds one price and one stock for each tea, and no sizes (by agent)
Why: Sizes belong to 009, so 009 sets its own size prices and stock. The pick in 009 is the wrong one; 001's lines stay, and the close passes D1 on to 009.
State: closed: no more work

## C3 · implement · the test helper crashed once the package became ESM
Found: spex gate develop T04: GATE-RED, Playwright lists 0 tests
Was: tests/acceptance/support/store.ts:14 uses __dirname; T01 set "type": "module" (D1), so the helper throws ReferenceError at load
Changed: the acceptance test helpers written again for ESM (TS01-TS06 TS08-TS22 TS26 TS27 files)
Why: the gate output and the developer's trace name the line; certain
State: closed: every test is green

## C4 · review, round 1 · finding F1, P2
Found: src/main.ts:103: A Ctrl+C during the first seed leaves a data file with no products table
Changed: T06 new (review 001-1/F1) · TS28 planned
Pick: fix (you)
State: closed: the script stamped the changed plan

## C5 · review, round 1 · finding F2, P3
Found: src/datafile.ts:270: A first seed that throws leaves an empty data file that is never seeded
Pick: defer (you)
Why: a disk error on the very first start is rare; the full fix (seed when user_version is 0, not when no file exists) changes D3 "a file at DATA_FILE is used as it is", which is a design decision for a later spec
State: closed: the close reads it for the later specs

## C6 · review, round 1 · finding F3, P3
Found: src/page.ts:189: The photo file name is HTML-escaped but not URL-encoded in the img src
Pick: defer (you)
Why: all 10 seed names are kebab-case .svg, and the photo route takes only ^[a-z0-9-]+\.svg$; names become free text only when 007 lets the owners add products, so 007 encodes them
State: closed: the close reads it for the later specs

## C7 · review, round 1 · finding F4, P3
Found: src/main.ts:38: A busy port 65535 suggests PORT=65536
Pick: defer (you)
Why: nobody starts the store on port 65535 in normal use, and the message still names the port in use, as REQ-001-018 asks
State: closed: the close reads it for the later specs
