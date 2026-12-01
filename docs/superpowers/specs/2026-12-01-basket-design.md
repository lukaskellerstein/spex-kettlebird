# 002 Basket — design

Date: 2026-12-01. Status: approved by the owners on 2026-12-01.

## Why

A customer often wants more than one tea in one order. Today they list the
teas in an email or on the phone. The store page from 001 shows what is for
sale, but a visitor cannot pick anything on it.

This spec adds a basket. The visitor puts items in it, sees what is in it,
changes the amounts, and takes items out. The checkout (003) takes its items
from this basket.

Sources:

- `IDEA.md` line 11: "People put teas in a basket".
- The 002 note. It is the short spec stub that the owners gave on 2026-12-01:
  why, what, not this, and five open questions with picks. Its content is in
  this design. The note is not a file in the repo.
- The design conversation on 2026-12-01. See "Decisions" below.
- The 001 design: `docs/superpowers/specs/2026-12-01-store-catalog-design.md`.
  Its constraints and anti-goals still hold, unless this design says
  otherwise.

## Who it is for

- **Visitors in Czechia.** They have no account. They pick items on the
  store page and see them in one basket, in Czech.
- **The checkout (003).** It needs one place in the code that says what is
  in a visitor's basket and what it costs.
- **The two owners.** Nothing changes for them. There is nothing new to run,
  to back up or to clean up.

## Decisions

Decided by the owners:

| What | Decision | Where |
|:--|:--|:--|
| An item out of stock | Cannot go in the basket | the 002 note's pick, confirmed |
| Change the amount, take an item out | Yes, both | the 002 note's pick, confirmed |
| Teapots and cups | Go in the basket, like teas | the 002 note's pick, confirmed |
| Total | The sum of the items. Shipping comes in 003 | the 002 note's pick, confirmed |
| How long the basket stays | 2 hours after the last page the visitor opens. This replaces the note's pick "until the order is placed" | conversation, 2026-12-01 |
| How the basket works for the visitor | The 9 rules in "The basket" | conversation, 2026-12-01 |
| The count of pieces in stock | Shows in the basket only, when the amount reaches the stock | conversation, 2026-12-01 |
| How to build it | Way A: the items live in the cookie | conversation, 2026-12-01 |

Why 2 hours: the store keeps the basket in a cookie. EU law (ePrivacy
Directive art. 5(3); in Czech law `§ 89(3)` of `zákon 127/2005 Sb.`) needs
the visitor's consent for a cookie, unless the cookie is strictly needed for
what the visitor asked for. EU guidance (WP29 opinion 04/2012) counts a
basket cookie as strictly needed for one visit, or a few hours longer, but
not for days. So a 2-hour basket needs no consent banner. A basket that waits
days for the order needs one. This is the usual reading of the rule, not
legal advice.

Calls the designer made (the owners can still change them):

- The header shows `Košík (0)` when the basket is empty, so the header does
  not jump.
- The count in the header counts every piece in the basket, also pieces of
  an item that is now out of stock.
- At the stock limit, the card's button is disabled, and the card says
  `víc nemáme` (we have no more).
- A card that is out of stock does not show `V košíku`, even if the item is
  in the basket.
- Basket lines keep the order in which the visitor added them.
- The basket page has no photos.
- An unknown or broken cookie gives an empty basket, with no error.
- No line holds more than 999 pieces, also when the stock is higher.
- Changes to a line that is out of stock: only removal works.

## Goals

1. A visitor puts any item that is in stock into the basket from the store
   page, and stays on the store page.
2. Every page shows how many pieces are in the basket, with a link to the
   basket page.
3. The basket page shows each line, its amount, its line total, and the
   total without shipping. The visitor changes an amount or takes a line
   out there.
4. The basket never holds more pieces of an item than the store has in
   stock.
5. Name, price and stock always come from the database. The cookie holds
   only which items and how many.
6. The basket stays 2 hours after the last page the visitor opens.
7. One module of code reads, cleans and prices a basket, so 003 uses the
   same one.

## Non-goals

- No checkout, no `Do pokladny` button, no shipping, no payment. They come in
  003 and 004.
- No account, no basket that waits days, no basket that follows the visitor
  to another browser.
- No stock kept for the visitor. Two visitors can have the last piece in
  their baskets. The order in 003 decides.
- No sizes. They come in 009.
- No basket in the database, and no view of baskets for the owners.
- No consent banner, because the store sets no cookie that needs one.

## Anti-goals

These make the work a failure, even if the basket looks right:

- **A price, a name or a stock count read from the cookie.** A visitor can
  edit the cookie. The server must look up every line in the database.
- **A basket cookie that lives longer than 2 hours after the last page**, or
  any other cookie from the store. That brings the consent banner back.
- **A cookie for a visitor who never puts anything in the basket.**
- **A basket that adds more pieces than the stock to the total.**
- **JavaScript in the browser.** Everything stays plain HTML forms and
  redirects, as in 001.
- **A form that another website can send for the visitor.** A foreign page
  must not change or empty the visitor's basket.

## Constraints

All 001 constraints hold. The ones that matter most here:

- Node 26, Hono 4.13, `node:sqlite`. No new runtime packages. Hono already
  has what this spec needs: `hono/cookie` for the cookie and `hono/csrf` for
  the form check.
- Only erasable TypeScript. Code, comments and tests in English. Words that
  visitors see in Czech.
- All text from the data goes into the page through Hono's `html` template,
  so it is escaped.
- The store runs on `http://localhost`, with no hosting. So the cookie has no
  `Secure` flag.

## Approaches

| Way | Gives | Costs |
|:--|:--|:--|
| **A — the items in the cookie** (chosen) | No new table, no clean-up job, nothing in backups. No data about visitors on the server | A visitor can edit the cookie, but only their own basket changes. The server checks every line |
| B — a basket id in the cookie, lines in SQLite | The server knows every basket | New tables, a job to delete old baskets, baskets in the owners' backups |

Dropped before the choice:

- **A signed cookie.** It stops edits, but edits do no harm here. It needs a
  secret key in `data/` that the owners must not lose.
- **`localStorage`.** It needs JavaScript in the browser. It also falls under
  the same consent rule.

**Picked: A**, by the owners on 2026-12-01. B pays off only if the owners
want to see baskets that nobody ordered, and the note does not ask for that.
With the 2-hour rule, almost every row in B is dead after 2 hours.

## The basket

The 9 rules, as the owners approved them:

1. Every item in stock gets a `Do košíku` button that adds 1 piece. Items
   out of stock get no button.
2. After a click, the visitor stays on the store page at the same item, and
   the card shows `V košíku: 2 ks`.
3. The header shows `Košík (3)` on every page. 3 is the number of pieces. It
   links to the basket page.
4. Basket page: each line has an amount field with `Změnit`, and an
   `Odebrat` button. An amount of 0 also removes the line. The total is the
   sum of the lines, marked `bez dopravy`.
5. The amount cannot go above the stock. The basket lowers it and says
   `Máme jen 3 ks.` This is the only place where the count shows.
6. Name, price and stock always come from the database, never from the
   cookie. A new price shows at once.
7. If an item sells out while it is in a basket, its line stays and is marked
   `Není skladem`. It is not in the total, and it has only `Odebrat`.
8. The basket keeps no stock for the visitor. The order in 003 takes the
   stock.
9. An empty basket sets no cookie. There is no `Do pokladny` button yet: 003
   adds it.

### The store page

The stock counts in the two sketches show the rules. They are not the
sample data.

```
KETTLEBIRD                                   Košík (3)
Sypané čaje, konvice a šálky
Zelené · Černé · Oolongy · Bylinné · Konvice a šálky

ZELENÉ ČAJE
[foto]  Sencha Kagoshima                   100 g · 220 Kč
        Svěží a travnatá, z jihu Japonska.        Skladem
        [Do košíku]                         V košíku: 2 ks
[foto]  Gyokuro  (photo dimmed)             50 g · 390 Kč
        Sladká, stíněná před sklizní.        Není skladem
[foto]  Gunpowder                          100 g · 150 Kč
        Lístky stočené do kuliček. …              Skladem
        [Do košíku] (disabled)   V košíku: 20 ks · víc nemáme
```

- `Košík (3)` sits in the header of every page: the store page, the basket
  page and the 404 page. It is not inside the `<nav>` of the group links.
  Two 001 tests count those links, and an empty store has no `<nav>`.
- `V košíku: N ks` shows on a card in stock when N is more than 0.
- When N equals the stock, the button is disabled and the card adds
  `· víc nemáme`.
- A card out of stock looks as in 001: no button, no `V košíku`.

### The basket page

`GET /kosik`, page title `Košík — Kettlebird`:

```
KETTLEBIRD                                   Košík (7)

KOŠÍK
Sencha Kagoshima    100 g · 220 Kč   [ 2 ] [Změnit]     440 Kč  [Odebrat]
Earl Grey           100 g · 160 Kč   [ 3 ] [Změnit]     480 Kč  [Odebrat]
                    Máme jen 3 ks.
Gyokuro              50 g · 390 Kč   Není skladem               [Odebrat]
Litinová konvice 0,8 l    1 290 Kč   [ 1 ] [Změnit]   1 290 Kč  [Odebrat]

                                   Celkem bez dopravy:  2 210 Kč
Zpět do obchodu
```

- Each line: the name, the price line from 001 (`priceLine`), the amount
  field, `Změnit`, the line total, `Odebrat`.
- The amount field is a number field with `min="0"` and `max` set to the
  stock. It has a label for screen readers (`Množství`).
- `Máme jen N ks.` shows under a line when its amount equals its stock. N is
  the stock.
- A line out of stock shows `Není skladem` in place of the amount field and
  the line total. It has only `Odebrat`.
- `Celkem bez dopravy` is the sum of the line totals of the lines in stock.
- With no lines, the page shows `Košík je prázdný.` and the link
  `Zpět do obchodu`.
- On a phone, each line wraps onto more rows. The look follows 001: calm,
  warm, one green accent, the same CSS file.

### Forms and addresses

| Request | Form fields | What it does | Answer |
|:--|:--|:--|:--|
| `GET /kosik` | — | Shows the basket page | 200 |
| `POST /kosik/pridat` | `slug` | Adds 1 piece, if the item exists, is in stock, and the basket has less than the stock | `303` to `/#<slug>` |
| `POST /kosik/zmenit` | `slug`, `amount` | Sets the amount. 0 removes the line. Above the stock: set to the stock | `303` to `/kosik` |
| `POST /kosik/odebrat` | `slug` | Removes the line | `303` to `/kosik` |

- `303` after every form, so a reload does not send the form again.
- A form with an unknown slug, a slug not in the basket (for `zmenit` and
  `odebrat`), or an amount that is not a whole number from 0 to 999 changes
  nothing. It still answers with a `303`.
- `pridat` with an unknown slug answers `303` to `/`, not to `/#<slug>`. So
  only slugs from the database ever go into the `Location` header.
- `pridat` for an item out of stock, or at its stock limit, changes nothing.
  This can happen from an old page in another tab.
- `zmenit` for a line that is out of stock changes nothing, unless the
  amount is 0, which removes the line. So rule 7 holds: the line stays, and
  comes back if the owners restock.
- Every `POST` goes through Hono's `csrf()` middleware. A form from another
  website gets `403`. Why: the cookie is `SameSite=Lax`, so a foreign form
  arrives without it. Without the check, the answer to that form would set a
  new basket over the visitor's basket.

## The cookie

| Property | Value |
|:--|:--|
| Name | `basket` |
| Value | Slugs and amounts only, in the order added. For example `sencha-kagoshima:2,earl-grey:3`. The exact format is the builder's call |
| `Max-Age` | `7200` (2 hours) |
| `Path` | `/` |
| `HttpOnly` | yes |
| `SameSite` | `Lax` |
| `Secure` | no (the store runs on `http://localhost`) |

Rules:

- **Every page restarts the 2 hours.** Every HTML answer (`GET /`,
  `GET /kosik`, the 404 page, and the `303` after a form) sends the cookie
  again with `Max-Age=7200`, when the basket has lines. Photos and the CSS
  file do not.
- **An empty basket has no cookie.** When the last line goes, the answer
  deletes the cookie (`Max-Age=0`). A visitor who never adds anything never
  gets a cookie.
- **The server cleans what it reads.** On every request, it parses the
  cookie and:
  - drops a line with an unknown slug (also a slug of an item that 006 later
    deletes)
  - drops a line with an amount that is not a whole number from 1 to 999
  - merges two lines with the same slug into one: the amounts add up, and
    then the next rule applies
  - lowers an amount above the limit to the limit, when the stock is more
    than 0. The limit is the stock, or 999 when the stock is higher
  - keeps a line with stock 0 as it is, so it comes back if the owners
    restock
  - treats a cookie that does not parse at all as an empty basket
- If the cleaned basket differs from the cookie, the answer writes the
  cleaned one (or deletes the cookie when nothing is left).

## The basket module

One module, for example `src/basket.ts`, does all basket work. The routes,
the views and later 003 use it, and nothing else reads the cookie value.
It gives:

- **Parse and write** the cookie value: from text to a list of
  `{ slug, amount }`, and back.
- **Price a basket:** from the list and the products in the database, to the
  lines that the page shows. Each line has the product, the amount, the line
  total in haléře, and two flags: in stock, and at the stock limit. The
  result also has the count of pieces and the total in haléře.
- **Change a basket:** add 1, set an amount, remove a line. Each one takes
  the stock into account.

Money stays in whole haléře. The line total is the price times the amount.
Every amount on the page goes through `formatPrice` from 001.

## Later specs

- **003 (checkout)** reads the basket through the basket module. It must
  check the stock again when the order is placed, because the basket keeps
  no stock. Lines out of stock do not go into the order.
- **007 (hide an item)** must make a hidden item count as unknown for the
  basket, so it drops out of every basket.
- **009 (sizes)** changes what a basket line is: a product and a size. The
  cookie format must then change. Old 2-hour cookies can simply be dropped.

## Running it

Nothing changes for the owners: `npm start`, `Ctrl+C` and `npm run backup`
work as in 001. The basket adds no file to `data/`.

The README gets a short part for the owners:

- Customers can now put items in a basket and see the total.
- The basket lives only in the customer's browser, for 2 hours after their
  last page. The store keeps no baskets, so there is nothing to back up.
- There is no checkout yet. Customers still send their order by email or
  phone.

## Tests

`npm test` runs all checks, as in 001. All 001 tests must still pass.

Unit tests for the basket module:

- Parse and write give back the same list.
- A cookie that does not parse gives an empty basket.
- An unknown slug is dropped. Two lines with the same slug merge.
- An amount of 0, a negative amount, a decimal and an amount above 999 drop
  the line.
- An amount above the stock is lowered to the stock.
- A line with stock 0 stays, is marked as not in stock, and is not in the
  total.
- The total and the line totals are right in haléře, also for a price with
  haléře, for example `21950` × 3 = `65850`.
- Add stops at the stock. Add does nothing for an item with stock 0.
- Set amount 0 removes the line.

Unit tests for the app (`app.request`, with an `Origin` header that matches
the request):

- `POST /kosik/pridat` answers `303` to `/#<slug>`, and sets the cookie with
  `Max-Age=7200`, `HttpOnly`, `SameSite=Lax` and `Path=/`.
- A `POST` from another origin answers `403` and does not touch the basket.
- `GET /` with no cookie sets no cookie.
- `GET /` and `GET /kosik` with a basket send the cookie again.
- Removing the last line deletes the cookie.
- A cookie with a price in it does not change the price on the page.
- A product name with `<b>` shows as text on the basket page.
- The 404 page shows `Košík (N)`.

Page tests (Playwright, on the test server with the sample data). Each test
gets a new browser context, so baskets do not leak between tests:

- Add Sencha Kagoshima twice and the cast-iron teapot once: the cards show
  `V košíku: 2 ks` and `V košíku: 1 ks`, the header shows `Košík (3)`, and
  the page stays at the item.
- An item out of stock has no `Do košíku` button.
- The basket page shows the lines, the line totals and
  `Celkem bez dopravy`, with the right sum.
- Change an amount, and the total changes. Set it to 0, and the line goes.
- `Odebrat` removes a line. With no lines left, the page shows
  `Košík je prázdný.`
- Add the cast-iron teapot (`litinova-konvice`, stock 3 in the sample data)
  3 times: the button turns disabled, the card shows `víc nemáme`, and the
  basket shows `Máme jen 3 ks.`
- The cookie expires about 2 hours from now.
- The basket page shows one column on a phone.

## Left to the builder

- The file layout. A suggestion: `src/basket.ts` (the module),
  `src/views/basket-page.ts`, the header link in `src/views/layout.ts`, the
  routes in `src/app.ts`.
- The exact cookie format, inside the rules above.
- How the request gets its basket: for example, a middleware that reads and
  cleans the basket once and puts it on the Hono context.
- The CSS for the button, the basket page and the header link, inside the
  001 look.
- The exact Czech words for the screen-reader labels.
