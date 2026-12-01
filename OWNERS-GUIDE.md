# Kettlebird store: the owners' guide

This guide tells you how to start the store, stop it, and keep a copy of its
data. You do not need a developer for these steps. You never type commands.

The store runs on this computer only. Other computers cannot open it.

In this guide, **the store folder** is the folder where your developer put the
store. It holds the file `Start Kettlebird.command` and this guide.

---

## 1. Before the first start (once)

The store needs a program called Node.js. You install it once.

1. Open https://nodejs.org in your browser.
2. Download the **LTS** version for macOS. Its number must be 26 or higher.
3. Open the file that you downloaded.
4. Follow the steps of the installer until it says that the installation is
   complete.
5. Ask your developer where the store folder is, if you do not know yet.

---

## 2. Start the store

1. Open the store folder in Finder.
2. Double-click `Start Kettlebird.command`. A Terminal window opens.
3. Wait until the window says `The store is running.`
4. Open http://localhost:4545 in your browser. You see the store.

Keep the Terminal window open while the store runs. You can move it aside.

**The very first time**, the window first says `Getting the store ready. This
happens only once and needs the internet.` This takes a minute or two. The
computer must be on the internet for this.

**On the first start with no data**, the window also says `This is the first
start.` The store then has its sample products.

---

## 3. Stop the store

1. Close the Terminal window of the store. If macOS asks if you want to end
   the running process, click **Terminate**.

Or, if you prefer:

1. Click into the Terminal window of the store.
2. Press Control-C. The window says `The store has stopped.`

---

## 4. Make a copy of the store data

All store data lives in one folder: the `data` folder in the store folder.
A copy of this folder is a full backup.

> **Warning:** Never copy the `data` folder while the store runs. A copy made
> while the store runs can be broken. Always stop the store first.

1. Stop the store (part 3).
2. Open the store folder in Finder.
3. Click the `data` folder once to select it.
4. In the Finder menu, choose **Edit → Copy "data"**.
5. Open a safe place, for example a USB stick.
6. In the Finder menu, choose **Edit → Paste Item**.
7. Rename the copy so that its name has today's date, for example
   `data 2026-12-01`.
8. Start the store again (part 2).

---

## 5. Put a copy back

Do this only if the store data is lost or wrong.

1. Stop the store (part 3).
2. Open the store folder in Finder.
3. Rename the `data` folder to `data-old`.
4. Open the place where your copy is, for example your USB stick.
5. Click the copy once to select it, for example `data 2026-12-01`.
6. In the Finder menu, choose **Edit → Copy**.
7. Go back to the store folder.
8. In the Finder menu, choose **Edit → Paste Item**.
9. Rename the pasted folder to `data`.
10. Start the store (part 2).
11. Open http://localhost:4545 and check that your products are there.
12. If they are there, delete the `data-old` folder. The store does not use it.

If the products are not there, do not delete `data-old`. Ask your developer.

---

## 6. If something goes wrong

When the store cannot start, the Terminal window says what is wrong and what
to do. Below that, it can show `Details for a developer:` and technical text.
You can ignore that part, or send it to your developer.

The messages you are most likely to see:

| The window says                                                                                 | What it means                                                                                | What to do                                                                                                                         |
| :---------------------------------------------------------------------------------------------- | :------------------------------------------------------------------------------------------- | :--------------------------------------------------------------------------------------------------------------------------------- |
| `The store cannot start, because another program already uses http://localhost:4545.`           | The store already runs in another Terminal window, or another program uses the same address. | Look for another Terminal window of the store, and use that one. If there is none, restart the computer and start the store again. |
| `The store cannot start, because it cannot open its data file data/kettlebird.db.`              | The data file is broken or incomplete. This can happen after you put back a copy.            | Check that the `data` folder holds a file named `kettlebird.db`. Put back another copy (part 5), or ask your developer.            |
| `The store cannot start, because it needs Node.js 26 or newer, and this computer has Node.js …` | The Node.js on this computer is too old.                                                     | Install the newest Node.js LTS version (part 1), then start the store again.                                                       |

**If macOS does not open `Start Kettlebird.command`** (for example, it says
that the file is from an unknown developer), do not change any security
settings yourself. Ask your developer.

**For anything else**, take a photo of the Terminal window, or copy its text,
and send it to your developer.

---

## 7. The basket

Visitors can put products in a basket and see the total. This is what you
need to know about it.

- The basket lives in the visitor's own browser. The store does not keep it.
- You cannot see the baskets of visitors. You see an order only after the
  checkout, which comes later.
- The basket adds nothing to the `data` folder. Your copies (part 4) do not
  change.
- A visitor who uses Safari and does not visit the store for 7 days can find
  an empty basket. Safari deletes the data of a site after 7 days with no
  visit. The products are still in the store.
- A visitor who turned off JavaScript in the browser sees the products, but
  cannot use the basket. The basket page tells the visitor what to do.
- The basket always shows the price and stock of now. If you change a price,
  the baskets show the new price.
