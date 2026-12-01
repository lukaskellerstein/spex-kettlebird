# 004 Back office orders

Epic: kb-12c

## Why
The two owners see the new orders and mark an order as shipped. They have no developer,
so they must be able to run the store and back it up on their own.

## What
- An order list and an order page in the back office.
- Mark an order as shipped.
- A settings page: shipping charge, free-shipping limit, terms text, privacy text, sender
  address of the mails.
- A backup: one click downloads a copy of the data file.
- A README in plain words for the two owners: start, add an account, back up, restore.

## Not this
- A mail to the customer when the order ships: not in the words.
- A mail to the owners about a new order: not in the words. The order list shows new
  orders.
- Cancel and refund: not in the words.
- Orders by phone or email, typed in by hand: IDEA.md says the store comes "instead".
- Hosting the store on the internet: not in the words. The README covers one computer.
- The outbox folder in the backup: it holds only copies of sent mails.

## Acceptance
- A1 The order list shows only paid orders, with order number, date, name, total and
  state. New orders come first, newest first. Shipped orders follow.
- A2 The order page shows each item with amount and price, the shipping charge, the total,
  and the name, address and email of the customer.
- A3 "Odesláno" (mark as shipped) moves an order from new to shipped and keeps the date.
  It works once. A shipped order stays in the list.
- A4 The settings page changes the shipping charge (whole koruny, 0 or more), the
  free-shipping limit (whole koruny, or empty for no free shipping), the terms text, the
  privacy text, and the sender address of the mails. Basket, checkout, the terms page,
  the privacy page and the next mail use a change at once.
- A5 "Záloha" (backup) downloads a full copy of the data file while the store runs. The
  file name has the date. The copy opens as a working data file.
- A6 A test puts a backup copy in place of the data file, starts the store, and finds the
  same products and orders.
- A7 The README tells the two owners, in plain words, how to start the store, add an
  account, set a new password, make a backup, and restore one. It also tells how the
  shipping charge and the free-shipping limit work.
- A8 Every page of this spec needs sign-in (003).

## Your words
> Technology: one small web app in TypeScript on Node, with SQLite, because one process and one data file is the least that two people must run and back up.

> The owners write: "From now on, shipping is free for orders above 1 000 Kč."

- IDEA.md lines 16–17: "We see the new orders, and we mark an order as shipped."
- IDEA.md lines 26–27: "Whatever you build, two people must be able to run it."

## Decisions
- D1 2026-12-01 Only paid orders show. An order is "new", then "shipped".
- D2 2026-12-01 The backup uses SQLite's own backup, so the copy is whole while the store
  runs.
- D3 2026-12-01 Restore: stop the store, put the backup file in place of the data file,
  start the store.
- D4 2026-12-01 The shipping charge stays a setting with the start value 99 Kč (answer
  3.3), so the owners can change it without a developer.
- D5 2026-12-01 The date of an order in the back office is the date it was paid, in Prague
  time. Shipped orders are also newest first, by that date. (kb-iq4)
- D6 2026-12-01 Settings: the owners type the sender as a plain address, for example
  `obchod@kettlebird.cz`, and the mail shows it as `Kettlebird <obchod@kettlebird.cz>`. The
  start value stays `obchod@kettlebird.invalid` (002, D12). Each of the two texts has at
  most 100 000 characters. The shipping charge has at most 6 digits. (kb-6xa)
- D7 2026-12-01 Backup: "Záloha" is a link in the back office header. The file is named
  `kettlebird-YYYY-MM-DD-HHMM.sqlite`, in Prague time, so two backups of one day keep apart.
  SQLite writes the copy into a hidden temp folder beside the data file. The store removes
  that folder before it sends the copy. (kb-abh)
- D8 2026-12-01 The free-shipping limit is a setting next to the shipping charge (answer
  2: ok). It starts at 1 000 Kč (002, D20). It takes whole koruny with at most 6 digits,
  like the charge. An empty field turns free shipping off.

## Changes
- 2026-12-01 written from IDEA.md and the answers of 2026-12-01 · "Build the whole Kettlebird store described in IDEA.md." · kb-12c
- 2026-12-01 the settings page and the README get the free-shipping limit: What, A4, A7, D8
  · "From now on, shipping is free for orders above 1 000 Kč." · kb-12c kb-12c.1
