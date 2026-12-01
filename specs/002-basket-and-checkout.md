# 002 Basket and checkout

Epic: kb-n11

## Why
People put teas in a basket and pay online. They do not need an account. They give a
name, an address and an email, and they get an email that confirms the order. Kettlebird
ships only inside Czechia.

## What
- A basket for each visitor, with no account.
- The basket stays until its order is paid, in the same browser: the next day, after the
  browser closes, and after a restart of the store.
- A checkout: name, address, email, the items, a shipping charge, and the total. Shipping
  is one flat charge for each order, and it is free for an order above a limit.
- Payment goes through one payment interface. The only provider now is a fake in test
  mode that runs offline.
- After a paid payment, the order is saved, stock goes down, and the basket empties. A
  confirmation mail is written as a file into a local outbox folder.
- A terms page and a privacy page. Checkout needs a tick that accepts the terms.

## Not this
- A real payment provider or a real payment account: a later spec, after the owners pick
  one (answer 2).
- A real mail server: the mail goes only into the outbox folder (answer 2).
- Customer accounts: IDEA.md says people do not need one.
- A basket that follows the customer to another phone or computer, or lives through a
  private window or cleared cookies: it needs an account or a basket link by mail (D15).
- Removing old baskets from the data file: kb-54d, deferred (D17).
- Shipping outside Czechia.
- A hint of how much more to buy for free shipping: not in the words.
- Seeing orders, and changing the shipping charge, the free-shipping limit and the terms
  text: 004.
- Sizes: 005.

## Acceptance
- A1 A visitor adds a product from the store page to the basket, changes the amount, and
  removes it. The basket stays for that visitor from page to page, with no account.
- A2 The basket never holds more of a product than its stock. A sold-out or hidden product
  cannot go into the basket.
- A3 Basket and checkout show each line, the subtotal, the shipping charge, and the total.
  Shipping is one flat charge for each order. It is a setting with the start value 99 Kč.
  Shipping is free (0 Kč) when the subtotal is more than the free-shipping limit. The limit
  is a setting with the start value 1 000 Kč: a subtotal of 1 000 Kč pays the charge, and
  one of 1 001 Kč ships free. An empty limit means no free shipping. The saved order, the
  payment amount and the mail use the same shipping as the checkout.
- A4 Checkout asks for name, street and number, city, postal code (5 digits) and email. It
  has no country field and says that Kettlebird ships only inside Czechia. A missing or
  wrong field shows a message next to it and keeps what the person typed.
- A5 Checkout needs the tick "Souhlasím s obchodními podmínkami", with links to the terms
  page and the privacy page. With no tick, the payment does not start.
- A6 Payment goes through one interface. The fake provider runs offline in test mode and
  makes no network call. Its page lets the person pay or cancel.
- A7 Just before the payment starts, the store checks the stock again. If an item is sold
  out or hidden now, the payment does not start, and the person sees which item.
- A8 When the payment succeeds, the order is saved as paid with an order number. Stock
  goes down by the ordered amounts and never below 0. The basket empties. The person sees
  a thank-you page with the order number.
- A9 An order keeps a copy of each product name and price, so a later change to a product
  does not change the order.
- A10 When the payment is cancelled or fails, no order is paid, stock does not change, and
  the basket stays.
- A11 After a paid payment, one confirmation mail goes through one mail interface. The
  local mailer writes it as one `.eml` file into the outbox folder. The mail has the order
  number, the items, the shipping charge, the total, and the address.
- A12 If the same payment result comes twice, there is still one paid order and one mail.
- A13 The terms page and the privacy page show the text from the settings. Until the
  owners write it, each page says that the text is still missing.
- A14 Tests and runs use no real payment account, no real mail server, and no network.
- A15 A basket stays until its order is paid. Only a paid order, the visitor, or a product
  that sells out or is hidden takes a line out. The same browser finds the same basket the
  next day, after the browser closes, and after a restart of the store.
- A16 Each visit to a store page renews the basket cookie for 400 days. A basket ends only
  after 400 days with no visit.
- A17 Basket and checkout show the rule "Doprava zdarma pro objednávky nad 1 000 Kč", with
  the limit from the settings. With an empty limit, they show no rule.
- A18 The upgrade gives a running store the limit 1 000 Kč at once. Paid orders, and
  pending orders saved before the upgrade, keep the shipping charge they saved.

## Your words
> 2: Online payment: no real provider and no real account. Use a fake payment provider in test mode that runs offline, behind one interface, so a real one can replace it later. Order email: no real mail server. Write each email as a file into a local outbox folder.

> 3.2: Country: Czechia.

> 3.3: Shipping: one flat charge of 99 CZK per order.

> The owners write: "A customer put three teas in the basket, came back the next morning, and the basket was empty. We want the basket to stay until the order is placed."

> The owners write: "From now on, shipping is free for orders above 1 000 Kč."

- IDEA.md lines 11–13, from "People put teas": basket, pay online, no account, name,
  address, email, confirmation email, ship only inside the country.
- IDEA.md lines 25–26: "We do not know how online payment works, or what to charge for
  shipping."

## Decisions
- D1 2026-12-01 Payment: a fake provider in test mode that runs offline, behind one
  interface, so a real one can replace it later (answer 2).
- D2 2026-12-01 Mail: each mail is one `.eml` file in the outbox folder, `data/outbox/` by
  default. Any mail app opens an `.eml` file (answer 2).
- D3 2026-12-01 Shipping: one flat charge of 99 Kč for each order (answer 3.3). It is a
  setting, so the back office can change it (004). Free above a limit: D19 to D23.
- D4 2026-12-01 Country: Czechia only (answer 3.2). Checkout has no country field.
- D5 2026-12-01 Stock goes down only when the payment succeeds. The store checks the stock
  again just before the payment starts.
- D6 2026-12-01 Law: the owners write the text of the terms and the privacy page (004).
  The app ships no legal text. Checkout needs a tick that accepts the terms.
- D7 2026-12-01 The basket lives in the data file, under a random id in a cookie.
- D8 2026-12-01 Basket details: the cookie `kb_basket` holds a random id of 128 bits. It
  is HttpOnly and SameSite=Lax, and it lasts 30 days (changed by D14). "Do košíku" adds one piece and opens
  the basket page. The lines show in the order they were added. The amount is a whole
  number, and 0 removes the line. If the stock drops below a line, or the product is
  hidden, the basket page cuts or removes that line and says which one.
- D9 2026-12-01 Checkout form: the settings live in one row of the data file, and the
  shipping charge starts at 99 Kč there. The postal code takes "11000" or "110 00" and
  keeps it as "110 00". The street must have a house number (a digit). Each field holds
  200 characters at most. The email needs one "@" and a dot after it. A wrong form comes
  back with status 422.
- D10 2026-12-01 Payment flow: a good checkout saves the order as "pending", with the
  address and a copy of each line. Then it starts the payment for the total and sends the
  person to the provider's page. The provider sends the person back to
  `/payment/return/<order token>`, and the store asks the provider for the result. The
  store never takes the result from the browser. The fake provider's page is
  `/fake-pay/<id>`, in the app. It keeps its payments in memory, so a restart forgets a
  payment that is not finished: that order stays pending, and the basket stays. If the
  stock changed just before the payment starts, the checkout page comes back with status
  409 and names the items.
- D11 2026-12-01 Paid order: the order number is the year and a count of the paid orders
  in that year, for example `2026-0001`. The year is the year in Prague. Only a pending
  order can become paid. The whole basket empties, also a line added after the payment
  started. A cancelled or failed payment sends the person back to the basket with a
  message.
- D12 2026-12-01 Mail: `KETTLEBIRD_OUTBOX` is the path of the outbox folder, by default
  `data/outbox/`. Each file is named by its time and a random part. The mail is plain
  text in UTF-8. The sender is `Kettlebird <obchod@kettlebird.invalid>` until the owners
  set their own address in the back office (004). The `.invalid` domain can reach nobody.
  If the mail file cannot be written, the order stays paid, the person still sees the
  thank-you page, and the error goes to the log.
- D13 2026-12-01 Terms and privacy: the pages are `/terms` and `/privacy`. The texts are
  two settings, empty at the start. They are plain text, and a blank line starts a new
  paragraph. At checkout, the links open in a new tab, so the form keeps what the person
  typed.
- D14 2026-12-01 Basket life: each visit to a store page (not /admin, not photos) sets the
  basket cookie again for 400 days, the most that Chrome keeps a cookie. This is the
  closest to "until the order is placed". A basket holds only product ids and amounts,
  and it reads prices fresh, so an old basket shows no old price.
- D15 2026-12-01 The basket lives in one browser. Another device, a private window or
  cleared cookies start an empty basket. To follow the customer, it needs an account or a
  basket link by mail, and IDEA.md says people need no account. The README says so.
- D16 2026-12-01 Law: the basket cannot work without its cookie, so the cookie needs no
  consent and no cookie banner. The owners name it in their privacy text (004).
- D17 2026-12-01 kb-54d (remove old baskets) stays deferred. It now counts 400 days from
  the last visit. kb-fzy (Secure on HTTPS) stays deferred.
- D18 2026-12-01 "A store page" for D14 is every answer of the app outside `/admin` and
  `/photos`: also the basket forms, the payment return, the fake payment page and a "not
  found" page. Only a valid basket id is renewed. A visitor with no basket gets no cookie.
- D19 2026-12-01 "Above 1 000 Kč" means more than 1 000 Kč. An order of exactly 1 000 Kč
  pays the shipping charge, and the text "nad 1 000 Kč" says the same (answer 1: ok).
- D20 2026-12-01 The limit is a setting next to the shipping charge, so the owners change
  it without a developer (004, D8). It starts at 1 000 Kč. An empty limit turns free
  shipping off (answer 2: ok).
- D21 2026-12-01 Only the goods count toward the limit: the subtotal, after the basket cut
  lines to the stock. The shipping charge does not count.
- D22 2026-12-01 "From now on": the upgrade turns the rule on at once, at 1 000 Kč, also
  on a running store. An order keeps the shipping it saved at checkout, so paid orders
  and pending orders from before the upgrade do not change.
- D23 2026-12-01 A free shipping line shows `0 Kč`, as it does now with a charge of 0.
- D24 2026-12-01 The rule of A17 is one line just under the totals of the basket table, on
  the basket page and on the checkout page. An empty basket shows no table, so no rule.

## Changes
- 2026-12-01 written from IDEA.md and the answers of 2026-12-01 · "Build the whole Kettlebird store described in IDEA.md." · kb-n11
- 2026-12-01 the basket stays until its order is paid, and each visit renews its cookie for
  400 days: What, Not this, A15, A16, D8, D14 to D17 · "A customer put three teas in the
  basket, came back the next morning, and the basket was empty. We want the basket to stay
  until the order is placed." · kb-n11 kb-n11.1 kb-n11.2 kb-54d
- 2026-12-01 shipping is free for an order above a limit, a setting that starts at 1 000 Kč:
  What, Not this, A3, A17, A18, D3, D19 to D23 · "From now on, shipping is free for orders
  above 1 000 Kč." · kb-n11 kb-n11.3 kb-n11.4 kb-12c.1
