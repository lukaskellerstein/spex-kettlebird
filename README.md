# Kettlebird

The online store of Kettlebird: loose-leaf tea, teapots and cups. The store is in Czech,
and prices are in Czech koruna (CZK).

It is one small program. All its data, the photos too, lives in one file.

## What you need

- Node.js 26 or newer. Check with `node --version`.

## Start the store

```sh
npm start
```

The store prints its address, for example `http://localhost:3000/`. Open it in a browser.
To stop the store, press `Ctrl+C`.

## Sample products

A new store is empty. To fill it with sample teas, teapots and cups:

```sh
npm run seed
```

This works only on an empty data file. If the store already has products, the command
stops and changes nothing.

## The back office

The back office is at `/admin`, for example `http://localhost:3000/admin`. It is in Czech.
Only an owner with an account gets in. There is no sign-up page and no "forgot password"
mail.

**Add an account, or set a new password.** Run this on the store's computer:

```sh
npm run account -- jana@kettlebird.cz
```

The command asks for the password twice. What you type does not show. The password needs
12 characters or more. For an email that already has an account, the command sets the new
password, and every open sign-in of that account ends. Never put the password in the
command itself.

**What you can do there:**

- See every product, the hidden ones too, with its kind, price and stock.
- Add a product: name, kind, short text, price, stock and a photo. Change any of them
  later. The store shows the change at once.
- Photos: JPEG, PNG or WebP, up to 5 MB. If you pick no new file, the old photo stays.
- Hide ("Skrýt") a product that you stopped selling. It leaves the store page, and nobody
  can put it in a basket or pay for it. "Zobrazit" puts it back. There is no delete: old orders keep
  their own copy of each product.

**Sign-in rules.** A sign-in lasts 7 days after its last use. After 5 wrong passwords for
one email in 15 minutes, sign-in for that email stops for 15 minutes, also with the right
password. Wait 15 minutes, then try again.

## Orders, payment and mail

People put teas in a basket and order at the checkout. They need no account. The store
ships only inside Czechia, with one shipping charge of 99 Kč for each order.

- **The basket stays until the order is paid.** It stays in the same browser: the next
  day, after the browser closes, and after you restart the store. Each visit gives it 400
  more days, so it ends only after 400 days with no visit. A sold-out or hidden product
  leaves the basket, and the basket says which one.
- **The basket lives in one browser.** Another phone or computer, a private window, or
  cleared cookies start with an empty basket. The customer has no account, so the store
  cannot find their basket anywhere else.

- **Payment is a test, for now.** The checkout opens a test payment page with two
  buttons: pay or cancel. No real money moves, and the store needs no payment account. A
  real payment provider comes later.
- **Mail goes into a folder, for now.** After a paid order, the store writes the
  confirmation mail for the customer as one `.eml` file into `data/outbox/`. It sends
  nothing. Open the file in any mail app to read it.
- **Terms and privacy texts are still missing.** The pages `/terms` and `/privacy` say so
  until you write the texts. Checkout asks each customer to accept the terms.
- **Stock goes down when an order is paid.** A cancelled payment changes nothing, and the
  basket stays.

## The data file

All data is in one file: `data/kettlebird.sqlite`: products, photos, baskets, orders,
settings and the owner accounts. The store makes this file the first time it starts. To
back up the store, stop it and copy this one file. The outbox folder holds only copies of
the mails.

The file keeps no password, only a salted scrypt hash of each one. But it holds the
customers' addresses, so keep each copy as safe as the store itself.

Settings, if you need them:

| Setting | What it does | Default |
|:--|:--|:--|
| `KETTLEBIRD_DATA` | The path of the data file | `data/kettlebird.sqlite` |
| `KETTLEBIRD_OUTBOX` | The folder for the mails | `data/outbox` |
| `PORT` | The port of the store | `3000` |

For example: `PORT=8080 npm start`.

## For developers

```sh
npm install        # only the type check needs it
npm test           # all tests, offline
npm run typecheck  # TypeScript check
```

Node runs the TypeScript files directly. There is no build step.
