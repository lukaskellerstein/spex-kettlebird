---
depends_on: [001-store-catalog]
source: ["IDEA.md#what-we-want"]
---
# 002 Basket

## Why

- A customer often wants more than one tea in one order.
- Today they list the teas in an email or on the phone.
- The checkout (003) needs a basket to take its teas from.

## What

- A visitor puts teas in a basket.
- The visitor sees what is in the basket.
- Teas, teapots and cups all go in the basket; a product with a stock of 0 does not (D3).
- A line holds at most the stock of its product, and the basket page says "Only 10 in stock" next to a line that has reached it (D4, D10).
- On the basket page, the visitor changes the amount of a line, or takes the line out (D5).
- The basket page shows each line with its price, its amount and its sum, and the total of all lines in CZK, with no shipping (D6).
- The browser keeps the basket in one cookie, with no account; the store reads the products, prices and stock from the data file at every request (D1, D2, D7); the cookie lives 2 hours from its last change, with no consent banner (D11).

```mermaid
flowchart TD
  page["A visitor opens the store page"] --> stock{"Is the product in stock?"}
  stock -- "stock 0" --> none["Out of stock, and no Add to basket button"]
  stock -- "stock 1 or more" --> add["The visitor presses Add to basket"]
  add --> cookie["The store adds 1 piece to the basket cookie, up to the stock"]
  cookie --> basket["The basket page: each line with its price, amount and sum, and the total in CZK"]
  basket --> change["The visitor changes an amount, or takes a line out"]
  change --> cookie
  basket --> back["Back to the store page, where the basket link shows the pieces in the basket"]
  back --> add
```

## Not this

- No checkout and no payment: 003 and 004. The basket page has no button that places an order; 003 adds it.
- No account: the store has none.
- No sizes: 009.
- No shipping charge: 003 sets it; the total of the basket is the sum of its lines (D6).
- 002 never empties a basket by itself, but for the 2 hours of D11: the spec that places the order empties it (003 or 004), and the 004 note sends a visitor whose payment fails back to the basket with its teas (specs/004-online-payment/spec.md:37) (by agent).
- No hidden products: 007 hides a tea, and its note sends a hidden tea that is in a basket to the checkout (specs/007-back-office-teas/spec.md:39) (by agent).

## From your idea

- People put teas in a basket ← IDEA.md#L11 (you) → REQ-002-001, REQ-002-002, REQ-002-004, REQ-002-005, REQ-002-014

## Who

- **A visitor**: a customer of Kettlebird, in a web browser, with no account and no sign-in. They use the store page (the Add to basket button of each product, and the link to the basket) and the basket page.
- **The checkout (003)**: reads the basket of a request, its lines and its total, to save the order "with its teas, the shipping charge and the total" (specs/003-checkout/spec.md:19).
- **The sizes (009)**: later, a basket line also keeps its size (specs/009-tea-sizes-store/spec.md:19).
- Surfaces: the store page of 001 (UI, "/"), and a new basket page with its forms (UI, "/basket").

## Constraints

- The server answers only GET and HEAD; any other method gets 404 (src/server.ts:51-54). A form that changes the basket needs the server to take POST on the basket addresses; every other address keeps its 404 (001 D19).
- The server has the routes "/" and "/photos/" only, and reads no cookie (src/server.ts:56-64). createStoreServer takes only listProducts and photosDir (src/server.ts:11-16).
- The store page comes whole from the server, with no script (src/page.ts:1-2, 001 D8). 001's tasks never add a script that runs in the browser or an npm package (specs/001-store-catalog/tasks.yaml:15), and package.json has no dependency but @playwright/test (package.json:10-12).
- Script tests use HTTP only; a check that needs a browser is a session test (.claude/rules/browser-tests.md:19-24). The basket is named among what is tested by HTTP (.claude/rules/browser-tests.md:21).
- The store page contract allows other markup, as long as its parts hold, and GET / needs no cookie (specs/001-store-catalog/contracts/store-page.md).
- 001's record of the 404 answers names "/basket" among the addresses the store does not have (specs/001-store-catalog/requirements.yaml, REQ-001-017 AC-1); this spec gives "/basket" a page, so a new record replaces it.
- Stock is a whole number, 0 or more (Product.stock, src/catalog.ts:14); a stock of 0 shows "Out of stock", 1 or more "In stock", and the store page shows no count (001 D4, src/page.ts:37).
- Prices are whole CZK (Product.priceCzk, 001 E1), and formatPrice writes them as "189 CZK" (src/page.ts:9, 001 D16).
- Each product has a whole number id, the INTEGER PRIMARY KEY of the products table (001 E1, E3).
- Node v26.1.0 has URLSearchParams built in, which reads a form body (checked with node -e on this machine, 2026-12-01).
- One cookie may take 4096 bytes for its whole Set-Cookie line, name, value and attributes (Chrome, the strictest; RFC 6265 §6.1); Node takes 16 KiB of request headers by default (research.md#u2). Product ids are SQLite integers (src/datafile.ts:19), and a line of id and amount takes about 6 to 10 bytes, so 400 to 650 lines fit, and the basket has one line per product.
- A first-party cookie that holds only the basket, set when the visitor presses a button, needs no consent and no banner (WP194 §3.1 criterion B; Czech act 127/2005 Coll. §89(3)), but only for a session cookie or one that lives "a couple of hours" (WP194 §2.3); nothing there allows 30 days (research.md#u1).

## Success

- With the seed data, a visitor adds Sencha (189 CZK) twice and the Cast-iron teapot (1290 CZK) once: the basket page shows 2 lines, Sencha with the amount 2 and the sum 378 CZK, the Cast-iron teapot with 1 and 1290 CZK, and the total 1668 CZK.
- Da Hong Pao (stock 0) has no Add to basket button on the store page, and a request that adds it leaves the basket as it was; each of the other 9 products has 1 Add to basket button.
- A visitor who sets the amount of Sencha to 11, with a stock of 10, has 10 in the basket, and the basket page says "Only 10 in stock" next to Sencha (D4, D10).
- A cookie that holds 2 pieces of Da Hong Pao (stock 0) and 1 Sencha shows Da Hong Pao as "Out of stock" with the sum 0 CZK, and the total 189 CZK (D4).
- Setting an amount to 0, or taking a line out, removes the line; a basket with no line shows "Your basket is empty" and a link to the store page.
- After a stop and a start of the store, a request with the same cookie shows the same basket.
- Each response that changes the basket and leaves a line in it sets the cookie with Max-Age 7200, Path /, HttpOnly and SameSite Lax (D7, D11); one that leaves no line sets Max-Age 0; the store sets no other cookie; a basket with all 10 seed products, each at its stock, gives a Set-Cookie line under 4096 bytes.
- A basket form that the store page or the basket page sends answers 303 to "/basket"; a request with the id 999 or the amount -1 answers 400, and one with a body of 1025 bytes answers 413, each with the basket as it was (D1, D9).
- With no basket cookie, the store page shows the same 5 groups and 10 products as in 001, and the basket link shows 0 pieces.
- Each check above is an HTTP request with a cookie, so a script test runs it with no browser.

## Alternatives

- The basket in the browser's local storage, kept by a script. Why not: the store page has no script (001 D8), script tests use HTTP only, and only a session test could check a basket the server never sees (.claude/rules/browser-tests.md:19-24).
- The basket in the data file, in a table keyed by a basket id in a cookie. Why not: it needs a new table and a change to a data file that exists, which the 003 note plans with PRAGMA user_version (specs/003-checkout/spec.md, Open questions), and it keeps a row of every basket nobody orders in the owners' one file.
- A basket service from another site. Why not: 001 loads nothing from another site (specs/001-store-catalog/tasks.yaml), and it is one more account and fee for two people to run.
- Pick: one cookie that holds the product ids and amounts, read by the server, with plain HTML forms (D1, D2).

## Open questions

- None. Question 1, more pieces than the stock, is answered: the basket holds at most the stock, and the page says "Only 10 in stock" (D10). Question 2, the life of the cookie, is answered: 2 hours from the last change, with no consent banner (D11). The draft settled the rest (D1 to D9).

## Decisions

- D1 The browser keeps the basket in one cookie, named basket, that holds only the product id and the amount of each line; the store changes it with plain HTML forms that POST, and answers each with a redirect (303) to a page (by agent, high). Why: the store page has no script (001 D8), and a request with a cookie is what a script test sends (.claude/rules/browser-tests.md:19-21); the Alternatives say why not local storage or a table.
- D2 The cookie holds no price, no name and no stock: at every request the store reads each product from the data file, and the basket shows the price and the stock of now. A line whose product id is not in the data file is left out, and a cookie the store cannot read counts as an empty basket (by agent, high). Why: a visitor can change their own cookie, so a price in it could be lowered; the owners change prices later (007), and the order must charge the price the shop sets.
- D3 Every product of the store page goes in the basket: teas, teapots and cups. A product with a stock of 0 shows no Add to basket button, and a request that adds it leaves the basket as it was (by agent, medium). Why: you sell teapots and cups (IDEA.md#L3-L4, 001 D3); the shop cannot ship what it does not have (the pick of the note).
- D4 Each line holds at most the stock of its product: Add to basket adds 1 piece, and an amount above the stock becomes the stock. When the stock has gone down since, the basket page lowers the line to the stock, and a line whose stock is now 0 shows "Out of stock" and adds 0 CZK to the total, until the visitor takes it out (by agent, medium). Why: the shop cannot ship more than it has; a line that goes away by itself would hide why.
- D5 On the basket page, each line has a form for its amount, a whole number from 0 to its stock, and a button that takes it out; the amount 0 takes it out too (by agent, high). Why: without them a wrong click costs a new order (the pick of the note).
- D6 The basket page shows each line with the product name, its price, its amount and its sum (price × amount), and below them the total, the sum of the lines, each written as formatPrice writes it: 378 CZK. No shipping charge (by agent, high). Why: 003 sets the shipping charge (the pick of the note), and every price is whole CZK (001 D16).
- D7 The basket cookie goes only to this store (Path /, HttpOnly, SameSite Lax), holds nothing but the basket, and is the only cookie the store sets; a response that leaves the basket with no line sets it with Max-Age 0 (by agent, high). Why: a cookie with a second purpose loses the consent exemption (WP194 §2.4, research.md#u1); SameSite Lax keeps a form of another site from changing the basket; HttpOnly keeps a script of the page from reading it.
- D8 The basket page is at "/basket". The store page gets a link to it at the top, "Basket (3)", with the number of pieces in the basket, and an Add to basket button in each article of a product in stock; Add to basket leads to the basket page (by agent, medium). Why: with no script, a page loads after each press, and the basket page shows what the press did; the store page contract allows other markup (specs/001-store-catalog/contracts/store-page.md).
- D9 A basket request that names no product of the data file, or an amount that is not a whole number of 0 or more, answers 400 with a short page and a link to the store, and leaves the basket as it was; a request body over 1024 bytes answers 413 (by agent, medium). Why: a form of the store never sends them, so only a broken or forged request does, and the visitor must see that nothing changed. The basket has no cap on its lines: it has one line per product, and 4096 bytes hold 400 to 650 lines (research.md#u2).
- D10 When a visitor asks for more pieces than the stock, by Add to basket or by the amount, the line holds the stock, and the basket page shows "Only 10 in stock", with the real count, next to each line whose amount equals its stock of 1 or more (you, question 1: the pick, and you said ok). Why: a visitor who asks for 12 learns how many they can order; 001 D4 hides the count only on the store page.
- D11 The basket cookie lasts 2 hours from its last change (Max-Age 7200), and the store shows no consent banner (you, question 2: the pick, and you said ok). Why: a first-party cookie for the basket alone, set by a button press, needs no consent only while it lives a session or "a couple of hours" (WP194 §2.3, §3.1; act 127/2005 Coll. §89(3); research.md#u1); 2 hours keeps a basket through a browser closed by mistake, and a visitor who comes back the next day finds it empty.
