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
Checkout asks for name, address and email, ships only inside Czechia, and adds a flat
shipping fee of 99 CZK. Prices include VAT. The country and the fee are set in `src/config.ts`.

Payment is a local fake: no real payment account or key is used, and nothing leaves your machine.
It succeeds by default. To make every payment fail (to try the failure path), start the store with
`KB_FAKE_PAYMENT=fail npm start`. When a payment succeeds, the order is saved, the stock goes down
and the customer sees the order number. When it fails, no order is saved and the basket stays.

## Run the tests

```
npm test
```

`npm run typecheck` checks the types.

## Sample products

`npm run seed` puts sample products of every kind in the database. It is safe to run twice.
