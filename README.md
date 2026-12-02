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

## Run the tests

```
npm test
```

`npm run typecheck` checks the types.

## Sample products

`npm run seed` puts sample products of every kind in the database. It is safe to run twice.
