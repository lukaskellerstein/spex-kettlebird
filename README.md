# Kettlebird

The online store of Kettlebird: loose-leaf tea, teapots and cups.
A React web UI, an API in Python (FastAPI) and a SQLite database.

## Run the store (Docker)

**First, once:** make a file `.env` next to `compose.yaml` with these two lines, using the
two owners' emails and a long secret code that nobody can guess:

    KETTLEBIRD_OWNER_EMAILS=first.owner@example.com,second.owner@example.com
    KETTLEBIRD_SETUP_CODE=put-a-long-random-text-here

`openssl rand -hex 16` makes a good code. Keep the file private and do not commit it. The
store does not start without these two (`docker compose logs` says which is missing).

Then build and start it:

    docker compose up --build -d

Then open <http://localhost:8000>. It is reachable from this computer only.
For another port: `KETTLEBIRD_PORT=9000 docker compose up --build -d`.

To put it on a server with Kubernetes, see the [deployment guide](DEPLOY.md).

A new store starts with made-up sample products and placeholder photos.

Shipping is one flat charge of 99 CZK for each order. To change it:
`KETTLEBIRD_SHIPPING_CZK=120 docker compose up -d` (keep it set for every later start,
for example in your shell or hosting settings).

- Stop it: `docker compose down`
- See what it does: `docker compose logs -f`
- The database and photos are kept in the Docker volume `data`, so they are still
  there after the next start. `docker compose down --volumes` **deletes them**.

## Owner accounts

The back office has two accounts, one for each owner. Nobody else can make one.

**First setup.** The emails and the setup code come from `.env` (see above). Each owner
opens <http://localhost:8000/office/setup>, enters their email, the setup code and a new
password of at least 12 characters. This works once for each owner.

**Sign in** at <http://localhost:8000/office>. You stay signed in for 12 hours, or until you
press *Sign out*.

**Forgot a password?** Run this on the computer of the store. It asks for the new password
twice and signs that owner out everywhere:

    docker compose exec store /app/venv/bin/python -m kettlebird.reset_password first.owner@example.com

## Handle orders

1. Sign in. **New orders** lists the paid orders that are not shipped yet, the longest
   waiting first. Unpaid orders are not shown. Reload the page to see newer orders; no email
   is sent to the owners.
2. Open an order to see the customer's name, address and email, the goods, shipping and total.
3. Pack it and send it, then press **Mark as shipped**. The time is recorded and the order
   leaves the list. This cannot be undone.

## Handle products

Sign in and open **Products**. It lists every product, also the hidden ones.

- **Add a product:** press *Add a product* and fill in the name, kind, text, photo, price and
  stock. The photo must be a JPEG, PNG or WebP of at most 5 MB. The kind cannot be changed
  later.
- **Sizes:** a tea is sold as 50 g, 100 g and 250 g, each with its own price and stock. A size
  with no price is not offered; empty the price to stop selling that size. Teapots and cups
  have one price and stock. A store set up before sizes may already hold a 50 g or 250 g
  price, which is now on sale: check these for each tea.
- **Change it:** open the product. *Name, text and photo* and each *Price and stock* are saved
  separately. Orders already placed keep their old names and prices.
- **Stock** is what can still be ordered. Goods in orders, paid or awaiting payment, are
  already taken out of it. If it changed while you were editing, nothing is saved: check the
  new number and save again.
- **Stop selling:** press **Hide**. The product leaves the shop and cannot be ordered.
  **Show** brings it back. Products cannot be deleted.

## Back up the data

Everything the store keeps is in its data: the database (`kettlebird.db`, with orders and
owner accounts), the product `photos` and the `mail` folder. To copy it all to your computer:

    docker compose stop
    docker compose cp store:/data "./backup-$(date +%F-%H%M)"
    docker compose start

The store is down for that moment, which makes sure the database is copied whole. The copy
holds customers' names and addresses: move it somewhere safe, such as a disk that is not this computer's.

To bring a backup back (this **replaces** the current data; use your backup's folder name):

    docker compose stop
    docker compose run --rm --user root -v "$PWD/backup-2026-12-02-1830:/backup:ro" store \
      sh -c 'rm -rf /data/* && cp -R /backup/. /data/ && chown -R kettlebird:kettlebird /data'
    docker compose start

## Orders and payment

An order reserves its stock. It is released if the payment fails or is cancelled, or if
the order is not paid within 30 minutes.

Each paid order gets one confirmation email, saved as an `.eml` file in the `mail` folder
of the data. In Docker:

    docker compose exec store ls /data/mail
    docker compose cp store:/data/mail ./mail-copy

These files hold customers' names and addresses. If an email cannot be saved, the order
stays paid, `docker compose logs` names the order number, and it is not sent again.

## Before the store opens

- **Payment is fake.** After ordering, the customer gets a test-mode page with Pay, Fail and
  Cancel. No money is taken, so anyone can "pay" for free.
- **Email is fake.** Nothing is sent. Each confirmation is saved as a file (see below).
- Do not open the store to the public until both are replaced with real ones.
- **The privacy, terms and withdrawal pages are drafts.** Fill in everything in
  [brackets] (`frontend/src/LegalPages.tsx`) and have the text checked by a lawyer.

## Work on the code

You need [uv](https://docs.astral.sh/uv/) and Node.js 24 or newer. The checks also need
`kubectl`, which renders the Kubernetes files without a cluster.

    (cd backend && uv sync)
    (cd frontend && npm ci && npm run build)

Run the app from the built web UI, with its data in `./data`. It needs the two settings
(`.env` is read by Docker Compose only):

    (cd backend && KETTLEBIRD_OWNER_EMAILS=a@example.com,b@example.com \
      KETTLEBIRD_SETUP_CODE=local-code uv run uvicorn kettlebird.main:create_app --factory)

The password reset is then
`(cd backend && uv run python -m kettlebird.reset_password <email>)`.

While changing the web UI, keep that running and start `npm run dev` in `frontend/`.

## Checks

    ./check.sh                 # tests, type check and lint for Python and React
    ./scripts/test-docker.sh   # builds and restarts the store in Docker (port 18765)
