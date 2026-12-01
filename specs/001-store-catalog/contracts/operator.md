# Contract: running the store (operator interface)

This contract fixes how a person starts, stops, and backs up the store, and
every message they can see. The two owners are not developers (spec user
story 3). Research R10, R11 and R12 give the reasons.

---

## Ways to start

| Who | Step | Runs |
|:--|:--|:--|
| Owner | Double-click `Start Kettlebird.command` in the store folder | the launcher, then `node bin/start.mjs` |
| Developer | `npm start` in the store folder | `node bin/start.mjs` |

### The launcher: `Start Kettlebird.command`

A shell script at the repo root, with the execute bit set. In this order:

1. Go to the folder of the script.
2. If `node` is not found: print message `no-node`, wait for Return, exit 1.
3. If `node_modules/` is not there: print `Getting the store ready. This
   happens only once and needs the internet.`, then run
   `npm ci --omit=dev`. If that fails: print message `install-failed`, wait for
   Return, exit 1.
4. Run `node bin/start.mjs`.
5. If it ends with a code other than 0: print `Press Return to close this
   window.` and wait.

### The entry: `bin/start.mjs`

Plain JavaScript, so it runs on any Node version.

1. If the Node major version is below 26: print message `old-node`, exit 1.
2. Change the working folder to the store folder (the parent of `bin/`).
3. Load `src/main.ts`.

### Start-up order in `src/main.ts`

1. Read the settings (table below).
2. Make the `data` folder if it is missing. Open the database.
3. If `user_version` is 0: check the samples, then create the tables and load
   the samples in one transaction (`data-model.md`).
4. Listen on `HOST`:`PORT`.
5. Print message `running`.

## Way to stop

| Step | Signal |
|:--|:--|
| Close the Terminal window | `SIGHUP` |
| Press Control-C in the window | `SIGINT` |
| `kill` from another program | `SIGTERM` |

On each of these, the store stops taking new requests, closes the database,
prints message `stopped`, and exits with code 0.

## Settings

All settings have a default. The owners never set them.

| Variable | Default | Use |
|:--|:--|:--|
| `PORT` | `4545` | Port to listen on. |
| `HOST` | `127.0.0.1` | Address to listen on. Only this computer can open the store. |
| `KETTLEBIRD_DB` | `data/kettlebird.db` | The data file. Tests use a file in a temp folder. |
| `KETTLEBIRD_SAMPLES` | `samples` | Folder with `products.json` and `photos/`. Tests use their own. |

The address in the messages is `http://localhost:{PORT}`.

## Exit codes

| Code | Meaning |
|:--|:--|
| 0 | The store ran and was stopped. |
| 1 | The store could not start, or stopped because of an error. |

## Messages

Each failure message has 3 parts, in this order:

1. What is wrong, in plain words.
2. What to do next.
3. Only when there is a technical error: an empty line, `Details for a
   developer:`, and the error with its stack.

`{url}` is `http://localhost:{PORT}`. `{db}` and `{samples}` are the paths from
the settings, relative to the store folder.

| Id | When | Plain text (parts 1 and 2) |
|:--|:--|:--|
| `running` | The store listens | `The store is running. Open {url} in your browser. To stop the store, close this window or press Control-C.` |
| `first-start` | Samples loaded on the first start (printed before `running`) | `This is the first start. The store now has {n} sample products.` |
| `stopped` | After a clean stop | `The store has stopped.` |
| `port-busy` | `EADDRINUSE` | `The store cannot start, because another program already uses {url}. Maybe the store already runs in another window. If so, use that window. If not, close the other program and start the store again.` |
| `port-denied` | `EACCES` | `The store cannot start, because this computer does not allow it to use {url}. Ask your developer to pick another port.` |
| `sample-errors` | Sample check failed | `The store cannot start, because some sample products have errors. Nothing was saved. Ask your developer to fix these in {samples}/products.json:` then one line for each error (format in `data-model.md`). |
| `samples-unreadable` | `products.json` missing or not valid JSON | `The store cannot start, because it cannot read the sample products in {samples}/products.json. Ask your developer to check that file.` |
| `db-unreadable` | The data file cannot be opened or read at start | `The store cannot start, because it cannot open its data file {db}. If you just put back a copy, check that the copy is complete and has the name kettlebird.db. If that does not help, ask your developer.` |
| `db-not-writable` | The data folder or file is read-only | `The store cannot start, because it cannot write to {db}. Check that this computer lets you change files in the data folder.` |
| `newer-data` | `user_version` is higher than this code knows | `The store cannot start, because its data file was made by a newer version of the store. Start that newer version, or put back an older copy of the data folder.` |
| `old-node` | Node below 26 | `The store cannot start, because it needs Node.js 26 or newer, and this computer has Node.js {version}. Install Node.js 26 LTS from https://nodejs.org and start the store again.` |
| `no-node` | Launcher: `node` not found | `The store cannot start, because Node.js is not installed. Install Node.js 26 LTS from https://nodejs.org and start the store again.` |
| `install-failed` | Launcher: `npm ci` failed | `The store cannot get ready, because it could not download its parts. Check the internet connection and start the store again.` |
| `unexpected` | Any other error at start, or a crash | `The store stopped because of an error it did not expect. Start it again. If this happens again, send the text in this window to your developer.` |

A read error while the store runs does not stop the store. The visitor sees
the closed page (`store-page.md`). The Terminal window gets one line,
`The store could not read its data for a page. Details for a developer:`, and
the error.

## The owners' guide: `OWNERS-GUIDE.md`

A file at the repo root, in plain words, for a person who is not a developer.
It must have these parts, each as numbered steps:

1. **Before the first start (once)**: install Node.js 26 LTS from nodejs.org.
   Where the store folder is.
2. **Start the store**: double-click `Start Kettlebird.command`. Then open
   `http://localhost:4545` in the browser (FR-019).
3. **Stop the store**: close the Terminal window, or press Control-C in it.
4. **Make a copy of the store data**: stop the store. Copy the whole `data`
   folder to a safe place, for example a USB stick. Give the copy the date in
   its name. Start the store again (FR-020).
5. **Put a copy back**: stop the store. Rename the `data` folder to
   `data-old`. Copy the backup into the store folder, and name it `data`. Start
   the store. Check that the products are there. Then delete `data-old`
   (FR-020).
6. **If something goes wrong**: the store prints what is wrong and what to do.
   A short list of the messages `port-busy`, `db-unreadable`, and `old-node`,
   with what each one means.

Rules for the guide:

- Every step is one action.
- No terminal commands for the owners to type.
- Never copy the `data` folder while the store runs. The guide says this as a
  warning, before the copy step.
