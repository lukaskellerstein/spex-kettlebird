# Running the Kettlebird store

This guide is for the two owners. You type the commands in a terminal, in the folder of the store.
You need Docker installed and running.

**The store is not ready for real sales.** Payment is a test page that moves no money, and no
email leaves your computer. See "Before real sales" at the end.

## Start and stop

Start:

```sh
docker compose up --build -d
```

The store is at <http://localhost:8000>. It starts again by itself when Docker restarts.

Stop:

```sh
docker compose down
```

Your data stays. Never add `-v` to this command: that deletes all your data.

## First setup (once)

1. Choose a long setup code. Type these two lines, and type the code after the first one
   (it does not show on the screen):

   ```sh
   read -rs KETTLEBIRD_SETUP_CODE && export KETTLEBIRD_SETUP_CODE
   docker compose up --build -d
   ```

2. Open <http://localhost:8000/admin>, enter the code, and choose a user name and a password
   (at least 10 characters) for each of you.

Setup then closes for good. **Write your passwords down in a safe place: there is no way to
reset a forgotten one.**

## Daily use

Sign in at <http://localhost:8000/admin>. Sign out when you are done.

**Orders.** Open "Orders". It lists the paid orders that you have not shipped, the newest
first, with the address and the items. After you send a parcel, press "Mark shipped".
An order that is not paid within 30 minutes expires, and its goods go back into stock.

**Products.** Open "Products".

- "Add a product" adds a tea or teaware. Add a photo (JPEG, PNG or WebP, up to 5 MB).
- Click a name to change the text, price, stock or photo.
- A tea has its own price and stock for 50 g, 100 g and 250 g. Teaware has one of each.
- A price left empty means that it is not sold.
- "Hide" removes a product from the store, for a tea you stopped selling. "Show" brings it back.

Stock is the number you can still sell. Goods in orders that wait for payment are already
taken off, and come back if the payment fails or expires. Keep that in mind when you count
your shelves.

The first start loads made-up sample products with made-up prices and plain photos. Change
them or hide them.

**Confirmation emails** are not sent. Each one is a file in the store's outbox. To copy them
to your computer:

```sh
docker compose cp store:/data/outbox ./outbox-copy
```

## Backup

Do this often, for example every day after work. The store can stay on.

```sh
./backup.sh
```

The file appears in `backups/`. Copy it to another place, such as a USB drive. It holds your
customers' names and addresses, so keep it private.

## Restore

This **replaces everything** in the store with what is in the backup. Orders made after the
backup are lost. If in doubt, run `./backup.sh` first.

```sh
./restore.sh backups/kettlebird-YYYYMMDD-HHMMSS.tar.gz
```

## If something is wrong

- `docker compose ps` shows whether the store runs.
- `docker compose logs --tail 100` shows its latest messages.
- Port 8000 already used: start with `KETTLEBIRD_PORT=8010 docker compose up -d`.

## Kubernetes (later)

The folder `k8s/` has files for a single copy of the store with its own storage. Nothing here
applies them. Someone who knows your cluster needs to:

1. Build the image, put it in a registry, and name it in `k8s/deployment.yaml`.
2. Create the secret `kettlebird-setup` with the key `code`, for the first setup.
3. Check the files with `kubectl kustomize k8s`, then apply them.
4. Add https and a domain in front of the service. Sign-in expects https there.

Keep it at one copy. For backups there:
`kubectl exec deploy/kettlebird -- python -m app.backup create > backup.tar.gz`

## Before real sales

Each of these is missing today:

- **Hosting**: a server that is always on, with https.
- **A domain** for the store.
- **A real payment provider**: an account, and a developer to connect it. This includes
  refunds, also for a payment that arrives after its order expired.
- **A real mail server** or mail service, so that customers get their confirmation.
- **Legal review**: the privacy, terms and returns pages are unchecked drafts. Someone
  qualified must also check what else the law asks of you, such as invoices, VAT, food
  labelling and your company details on the site.
- **Your own products**, photos, prices and a sender email address.
- **Protection of sign-in** against many guesses, before the store is open to the internet.
- **Backups kept somewhere else**, made on a schedule.
