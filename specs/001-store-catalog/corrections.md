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

## C8 · close · a data file that exists changes only by a user_version step
Found: 001 review round 1, deferred finding F2 (C5); src/datafile.ts:58-69
Reaches: 003-checkout: 🟧 medium · How do the orders get into a data file that exists? Pick: a step keyed on PRAGMA user_version (a new file has 1), because 001 opens an existing file as it is and never seeds it again (001 D6, 001 tasks.yaml D3); the same step seeds a file left at user_version 0, which fixes the deferred finding 001-1/F2 (a first seed that throws leaves an empty file that is never seeded) ← 001-store-catalog review
State: closed: no more work

## C9 · close · a photo name must be URL-encoded in the img src
Found: 001 review round 1, deferred finding F3 (C6); src/page.ts:40
Reaches: 007-back-office-teas: 🟨 small · How does a photo name that the owners give reach the page? Pick: URL-encoded in the img src, because src/page.ts:40 only HTML-escapes it (the deferred finding 001-1/F3); the /photos/ route takes only `^[a-z0-9-]+\.svg$` (001 tasks.yaml D6), so a new name either fits that pattern or the route changes with it ← 001-store-catalog review
State: closed: no more work

## C10 · close · all store data is one file, so a photo the owners add lives in it
Found: 001 Success; 001 contracts/start.md Stop; 001 tasks.yaml D4, D6
Reaches: 007-back-office-teas: 🟨 small · Where does a photo the owners add live? Pick: in the data file, with its content type, because all store data is that one file and a copy of it is the full backup (001 Success, 001 contracts/start.md Stop); the 10 seed photos are SVG files in public/photos, inside git, sent as image/svg+xml (001 tasks.yaml D4, D6) ← 001-store-catalog plan
State: closed: no more work

## C11 · close · the owners' sign-ins belong in the one data file
Found: 001 Success; 001 D7; 001 contracts/start.md Stop
Reaches: 006-back-office-sign-in: 🟨 small · Where do the owners' sign-ins live? Pick: in a table of the data file, added by a user_version step, because all store data is that one file, outside git, and a copy of it is the full backup (001 Success, 001 D7, 001 contracts/start.md Stop) ← 001-store-catalog plan
State: closed: no more work

## C12 · close · the seed holds one price and one stock per tea, no sizes
Found: 001 D1; corrections.md C2
Reaches: 009-tea-sizes-store: 🟧 medium · How do the teas that exist get their three sizes? Pick: a one-time change that puts each tea's old price and stock on its 100 g size, and gives 50 g and 250 g a price and a stock that 009 sets itself, because the seed file of 001 holds one price and one stock per tea and no sizes (001 D1) ← 001-store-catalog plan
State: closed: no more work

## C13 · close · each seed tea's text ends with A 100 g pack.
Found: 001 D15; 001 contracts/start.md seed texts
Reaches: 009-tea-sizes-store: 🟨 small · What happens to "A 100 g pack." at the end of each seed tea's text? Pick: the one-time change takes it out of each text that still ends with it, because with three sizes it is wrong (001 D15) ← 001-store-catalog plan
State: closed: no more work

## C14 · close · the country is Czechia, all amounts in whole CZK
Found: 001 D13 (you); 001 D16
Reaches: 003-checkout: 🟧 medium · Which country? Settles: answered in 001, Czechia, in koruna (001 D13, you); the address check takes only a Czech address, and the shipping charge and the total are whole CZK, shown as 189 CZK (001 D16) ← 001-store-catalog plan. Also What: "The store takes only an address inside Czechia." and Not this: "No shipping outside Czechia."
State: closed: no more work

## C15 · close · every amount is whole CZK, so the payment provider must take CZK
Found: 001 D13; price_czk INTEGER, 001 tasks.yaml E3
Reaches: 004-online-payment: 🟨 small · Does the provider take CZK in its test mode? Pick: the plan's researcher checks it, because every amount of the store is whole Czech koruna (001 D13; price_czk INTEGER, 001 tasks.yaml E3) ← 001-store-catalog plan
State: closed: no more work

## C16 · close · the store page has no script, so the basket fits a cookie
Found: 001 D8; 001 tasks.yaml D7; .claude/rules/browser-tests.md
Reaches: 002-basket: 🟨 small · How does the browser keep the basket? Pick: a cookie the server reads, with plain forms, because 001 sends each page whole with no script (001 D8, 001 tasks.yaml D7) and script tests use HTTP only; a basket in browser storage needs a script, and only session tests can check it ← 001-store-catalog plan
State: closed: no more work

## C17 · close · a product kind is one of the 5 groups
Found: 001 D3; CHECK on group_name, src/datafile.ts:21
Reaches: 007-back-office-teas: 🟨 small · Which kinds can the owners pick? Pick: the 5 groups of 001, Green, Black, Oolong, Herbal and Teapots and cups, because the products table refuses any other (001 D3; the CHECK on group_name, 001 tasks.yaml E3) ← 001-store-catalog plan. Also Q1 now reads "its kind (Green, Black, Oolong, Herbal)".
State: closed: no more work
