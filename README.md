# Kettlebird

The online store of Kettlebird: loose-leaf tea, teapots and cups.

## You need

Node.js 26 or newer. Nothing else: the database is one file.

## Start the store

```
npm install
npm start
```

The store runs on http://localhost:3000. To use another port: `PORT=4000 npm start`.
The data is in `data/kettlebird.db` (set `KETTLEBIRD_DB` to use another file).

## Basket and checkout

Customers need no account. A basket belongs to the browser (a cookie) and survives a reload.
A tea is bought in one of its sizes; a basket line holds the size, and the order and the email show it.
Checkout asks for name, address and email, ships only inside Czechia, and adds a flat
shipping fee of 99 CZK. Prices include VAT. The country and the fee are set in `src/config.ts`.

Payment is a local fake: no real payment account or key is used, and nothing leaves your machine.
It succeeds by default. To make every payment fail (to try the failure path), start the store with
`KB_FAKE_PAYMENT=fail npm start`. When a payment succeeds, the order is saved, the stock goes down
and the customer sees the order number. When it fails, no order is saved and the basket stays.

## Confirmation email

After a paid order the customer gets a plain-text email in English with the order number, the
lines, the total and the address. Mail is a local fake: it sends nothing out and needs no account.
Each email is written as a file in `data/mail` (set `KETTLEBIRD_MAIL` to use another folder).
No email is made for a failed payment.

If sending fails, the order is kept and the email waits in a queue. The store tries again at
start and every minute. To send the waiting emails by hand: `npm run send-mail`.

## Back office

The back office is at http://localhost:3000/admin. Every page in it sends you to the sign-in
page until you sign in with an email and a password. There is no sign-up page: the two of us
make our accounts with a command, one for each person:

```
npm run create-account -- you@example.com
```

It asks for a password (at least 10 characters). To give the password without being asked, set
`KB_PASSWORD` for that one command. A second account with the same email is refused. Passwords
are stored hashed, never as text.

Once signed in, the list shows every product, hidden ones too. There you can:

- **Add a product**: name, kind, text, price in CZK, stock and a photo (PNG, JPEG or WebP, up to 2 MB).
  Uploaded photos are kept in `data/uploads` (set `KETTLEBIRD_UPLOADS` to use another folder).
- **Edit** the text, price and stock of a product. The change shows in the store at once.
  A tea has three sizes (50 g, 100 g, 250 g), and each size has its own price and stock, so the
  edit page of a tea has one row for each size. Teapots and cups have one price and one stock.
  A new tea starts with the 100 g size at the price and stock you give, and 50 g and 250 g at the
  same price per gram with stock 0. A store made before sizes is moved the same way when it starts.
- **Hide** a product we stopped selling, and **Show** it again. A hidden product is not in the
  store and its page is gone, but it stays in the back-office list.

Click **Orders** to see the orders, newest first, with number, date, name, total and status.
Filter them to **New** or **Shipped**. Click an order number to see its lines, address, email
and total. There, **Mark as shipped** sets the status to shipped and keeps the date; once an
order is shipped the button is gone and nothing more changes.

The sign-in cookie is signed with a key. Set `KETTLEBIRD_SESSION_SECRET` to a long random text
to stay signed in across restarts; without it a new key is made at each start.

## Run the tests

```
npm test
```

`npm run typecheck` checks the types.

## Sample products

`npm run seed` puts sample products of every kind in the database. It is safe to run twice.
