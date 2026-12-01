# Kettlebird

The online store of Kettlebird: loose-leaf tea, teapots and cups. The store is in Czech,
and prices are in Czech koruna (CZK).

It is one small program. All its data, the photos too, lives in one file. This README is
for the two owners: how to start the store, run it, back it up, and restore a backup.

## No real money yet

The store does not take real money yet, and it sends no mail yet.

- **Payment is a test payment.** The checkout opens a test payment page with two buttons:
  pay or cancel. No real money moves, and the store needs no payment account. A real
  payment provider comes later.
- **Mail goes into a folder.** After a paid order, the store writes the confirmation mail
  for the customer as one `.eml` file into the folder `data/outbox/`. It sends nothing.
  Open the file in any mail app to read it.

## What you need

Node.js 26 or newer. Do this once:

1. Download the installer from https://nodejs.org and run it.
2. Open a terminal in the store's folder, and check the version: `node --version`.

## Start the store

```sh
npm start
```

The store prints its address, for example `http://localhost:3000/`. Open it in a browser.
To stop the store, press `Ctrl+C` in the terminal.

The first start makes the data file `data/kettlebird.sqlite`. A new store is empty. To fill
it with sample teas, teapots and cups, run this once:

```sh
npm run seed
```

The sample teas have a price only for 100 g. Set the prices of 50 g and 250 g in the back
office when you want to sell them.

This works only on an empty data file. If the store already has products, the command
stops and changes nothing.

## Accounts and passwords

The back office is at `/admin`, for example `http://localhost:3000/admin`. It is in Czech.
Only an owner with an account gets in. There is no sign-up page and no "forgot password"
mail.

**Add an account, or set a new password.** Run this on the store's computer, with your own
email:

```sh
npm run account -- jana@kettlebird.cz
```

The command asks for the password twice. What you type does not show. The password needs
12 characters or more. For an email that already has an account, the command sets the new
password, and every open sign-in of that account ends. Never put the password in the
command itself.

**Sign-in rules.** A sign-in lasts 7 days after its last use. After 5 wrong passwords for
one email in 15 minutes, sign-in for that email stops for 15 minutes, also with the right
password. Wait 15 minutes, then try again.

## The back office

The header of the back office has four links: Zboží, Objednávky, Nastavení and Záloha.

**Zboží (products).**

- See every product, the hidden ones too, with its kind, price and stock. A tea shows the
  price and stock of each size.
- Add a product: name, kind, short text, price, stock and a photo. Change any of them
  later. The store shows the change at once.
- **Sizes.** Each tea is sold in 50 g, 100 g and 250 g. Each size has its own price and its
  own stock: fill them in under "Čaje" in the form. Leave the price of a size empty, and the
  store does not show that size. A tea with no price for any size does not show at all.
  Teapots and cups have one price and one stock: fill them in under "Konvice a šálky". The
  kind that you pick decides which of the two groups is saved.
- When you update a store from before sizes, the old price and stock of each tea become its
  100 g size. Nothing else changes, and old orders look the same.
- Photos: JPEG, PNG or WebP, up to 5 MB. If you pick no new file, the old photo stays.
- Hide ("Skrýt") a product that you stopped selling. It leaves the store page, and nobody
  can put it in a basket or pay for it. "Zobrazit" puts it back. There is no delete: old
  orders keep their own copy of each product.

**Objednávky (orders).**

- The list shows only paid orders: number, date of payment, name, total and state. New
  orders come first, the newest at the top. Shipped orders come after them.
- Click an order number to see the order: each item with amount and price, the shipping
  charge, the total, and the customer's name, address and email.
- When you have sent the parcel, click "Odesláno" on the order page. The order becomes
  shipped and keeps the date. It stays in the list, after the new orders.

**Nastavení (settings).** One page for five things. A change works at once, for the next
customer and the next mail.

- The shipping charge, in whole koruny. It starts at 99 Kč. Each order pays it once. 0
  means free shipping for every order.
- The free-shipping limit, in whole koruny. It starts at 1 000 Kč. When the goods in an
  order cost more than the limit, shipping is free. Only the goods count, not the shipping
  charge, so an order of exactly 1 000 Kč still pays. Leave the field empty to turn free
  shipping off: then every order pays the shipping charge.
- The text of the terms ("Obchodní podmínky") and of the privacy page ("Ochrana osobních
  údajů"). A blank line starts a new paragraph. Until you write a text, its page says that
  the text is still missing. Checkout asks each customer to accept the terms.
- The sender address of the confirmation mails, for example `obchod@kettlebird.cz`. It
  starts as `obchod@kettlebird.invalid`, an address that reaches nobody.

**Záloha (backup).** See the next part.

## Make a backup

Click "Záloha" in the back office. The browser downloads a full copy of the data file,
for example `kettlebird-2026-12-01-1405.sqlite`, with the date and time in the name. The
store keeps running while it makes the copy.

Make a backup often, for example once a day, and keep the copies on another disk or in
the cloud. A copy holds the customers' addresses, so keep each copy as safe as the store
itself.

## Restore a backup

The copy replaces all data. Orders and changes made after that backup are gone.

1. Stop the store: press `Ctrl+C` in its terminal.
2. Put the backup in place of the data file, with one command in the store's folder. Use
   the name of your backup file:

   ```sh
   cp ~/Downloads/kettlebird-2026-12-01-1405.sqlite data/kettlebird.sqlite
   ```

3. Start the store: `npm start`.

## Customers, basket and checkout

People put teas in a basket and order at the checkout. They need no account. The store
ships only inside Czechia, with one shipping charge for each order (see Nastavení).

- **Shipping is free when the goods cost more than the free-shipping limit** (1 000 Kč at
  the start, see Nastavení). An order of exactly 1 000 Kč pays the shipping charge. The
  shipping charge itself does not count. Basket and checkout show the rule "Doprava zdarma
  pro objednávky nad 1 000 Kč", with the limit of the day. With an empty limit they show no
  rule. An order keeps the shipping it had at checkout, so older orders do not change.

- **The basket stays until the order is paid.** It stays in the same browser: the next
  day, after the browser closes, and after you restart the store. Each visit gives it 400
  more days, so it ends only after 400 days with no visit. A sold-out or hidden product
  leaves the basket, and the basket says which one.
- **The basket lives in one browser.** Another phone or computer, a private window, or
  cleared cookies start with an empty basket. The customer has no account, so the store
  cannot find their basket anywhere else.
- **Stock goes down when an order is paid**, for each size of a tea on its own. A cancelled
  payment changes nothing, and the basket stays.

## The data file

All data is in one file, `data/kettlebird.sqlite`: products, photos, baskets, orders,
settings and the owner accounts. The outbox folder holds only copies of the mails.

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
