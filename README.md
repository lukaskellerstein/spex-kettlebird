# Kettlebird

The online store of Kettlebird: loose-leaf tea, teapots and cups.
A React web UI, an API in Python (FastAPI) and a SQLite database.

## Run the store (Docker)

    docker compose up --build -d

Then open <http://localhost:8000>. It is reachable from this computer only.
For another port: `KETTLEBIRD_PORT=9000 docker compose up --build -d`.

A new store starts with made-up sample products and placeholder photos.

Shipping is one flat charge of 99 CZK for each order. To change it:
`KETTLEBIRD_SHIPPING_CZK=120 docker compose up -d` (keep it set for every later start,
for example in your shell or hosting settings).

- Stop it: `docker compose down`
- See what it does: `docker compose logs -f`
- The database and photos are kept in the Docker volume `data`, so they are still
  there after the next start. `docker compose down --volumes` **deletes them**.

## Before the store opens

- **It cannot take payments yet.** Customers can place orders, which are saved as awaiting
  payment and reserve their stock. Until payment is built, nothing releases that stock.
- **The privacy, terms and withdrawal pages are drafts.** Fill in everything in
  [brackets] (`frontend/src/LegalPages.tsx`) and have the text checked by a lawyer.

## Work on the code

You need [uv](https://docs.astral.sh/uv/) and Node.js 24 or newer.

    (cd backend && uv sync)
    (cd frontend && npm ci && npm run build)

Run the app from the built web UI, with its data in `./data`:

    (cd backend && uv run uvicorn kettlebird.main:create_app --factory)

While changing the web UI, keep that running and start `npm run dev` in `frontend/`.

## Checks

    ./check.sh                 # tests, type check and lint for Python and React
    ./scripts/test-docker.sh   # builds and restarts the store in Docker (port 18765)
