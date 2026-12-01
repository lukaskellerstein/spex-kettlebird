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

## The data file

All data is in one file: `data/kettlebird.sqlite`. The store makes this file the first time
it starts. To back up the store, stop it and copy this one file.

Settings, if you need them:

| Setting | What it does | Default |
|:--|:--|:--|
| `KETTLEBIRD_DATA` | The path of the data file | `data/kettlebird.sqlite` |
| `PORT` | The port of the store | `3000` |

For example: `PORT=8080 npm start`.

## For developers

```sh
npm install        # only the type check needs it
npm test           # all tests, offline
npm run typecheck  # TypeScript check
```

Node runs the TypeScript files directly. There is no build step.
