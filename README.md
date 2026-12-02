# Kettlebird — online tea store

A store for customers and a back office for the two owners. The store and its
emails are in Czech, prices are in CZK, shipping is 99 Kč per order, and delivery
is inside Czechia only.

**Payments are fake.** No money moves. Do not open the store to the public like this.

## Run it on your computer

You need Docker Desktop. In this folder:

```sh
docker compose up -d --build                          # start (first time takes a few minutes)
docker compose exec app kettlebird setup-owners       # once: create the two owner accounts
docker compose exec app kettlebird seed-demo          # optional: made-up sample goods
```

- Store: <http://localhost:8000>
- Back office: <http://localhost:8000/admin>
- Order emails: the `outbox/` folder, one `.eml` file each (they open in a mail program)
- Stop: `docker compose down`. Your data stays. (`down -v` **deletes** it.)

Port 8000 taken? Use another: `KETTLEBIRD_PORT=8080 docker compose up -d`.

The sample goods are for trying out. The store has no "delete", only "hide", so
load them into a test installation and not into the real one.

## Day to day

| You want to | In the back office |
| --- | --- |
| Add a tea | **Zboží → Přidat zboží**: kind, name, text, price and stock for 50 / 100 / 250 g, photo |
| Change text, price or stock | **Zboží**, click the name, **Uložit** |
| Stop selling something | **Zboží → Skrýt** |
| See new orders | **Objednávky** (opens on paid, not yet shipped) |
| Mark one as shipped | **Označit jako odeslanou** |

A forgotten password: `docker compose exec app kettlebird set-password you@example.cz`

An order reserves the goods while the customer pays. If they do not pay within
30 minutes, the goods go back on sale.

## Backup and restore

```sh
docker compose exec app kettlebird backup     # database and photos into one file
docker compose cp app:/data/backups/. backups  # copy them out, then keep them somewhere else
```

Nothing backs up on its own. A backup holds customers' names and addresses.

To restore one (this replaces the current data):

```sh
docker compose stop app
docker compose run --rm -v "$PWD/backups:/restore:ro" app \
  sh -c 'rm -f /data/kettlebird.db* && rm -rf /data/photos && tar -xzf /restore/FILE.tar.gz -C /data'
docker compose start app
```

## Kubernetes

The files are in `deploy/k8s/`. Nothing has been deployed to a cluster.

1. Build the image for your cluster's processor and push it to your registry:
   `docker build --platform linux/amd64 -t YOUR_REGISTRY/kettlebird:0.1.0 .`
2. Set the registry in `kustomization.yaml`, and the address and the ingress
   controller's network in `configmap.yaml`.
3. `kubectl apply -k deploy/k8s`
4. `kubectl -n kettlebird exec -it deploy/kettlebird -- kettlebird setup-owners`

Before the ingress is on, reach it with
`kubectl -n kettlebird port-forward svc/kettlebird 8000:80`. For that, set
`KETTLEBIRD_PUBLIC_URL` to `http://localhost:8000`: with an `https` address the
sign-in cookie works only over https.

Run one copy only (SQLite). A backup is made with
`kubectl -n kettlebird exec deploy/kettlebird -- kettlebird backup`, then
`kubectl cp` the file out of `/data/backups`. Order emails are in `/data/outbox`.

## Before real customers

- **Payment provider.** Write a class like `backend/kettlebird/payments/fake.py`
  that implements `payments/base.py`, and choose it in `payments/__init__.py`.
- **Mail.** Emails are only written to the outbox. Nothing is sent.
- **Legal pages.** There are none: no terms, no privacy notice, no withdrawal or
  complaint information, no company details. Czech and EU rules require them.
- **Tax.** Prices are shown as entered. There is no VAT breakdown and no invoice.
  Ask your accountant.
- **Hosting, domain, https, automatic backups.**
- **Abuse.** Nothing limits how many unpaid orders someone places, so a prankster
  could keep stock reserved for 30 minutes at a time.
- **Old data.** Orders are kept forever; decide how long you may keep them.

## For a developer

```
backend/    FastAPI + SQLite (Python 3.13+, uv)
frontend/   React + TypeScript (Vite)
deploy/k8s/ Kubernetes manifests (kustomize)
```

```sh
cd backend && uv run pytest                 # tests
cd backend && uv run uvicorn kettlebird.app:create_app --factory --reload   # API on :8000
cd frontend && npm install && npm run dev   # web UI on :5173
cd frontend && npm run build                # type check and build
```

When developing this way, set `KETTLEBIRD_PUBLIC_URL=http://localhost:5173` for the API.

Settings (environment): `KETTLEBIRD_PUBLIC_URL`, `KETTLEBIRD_DATA_DIR`,
`KETTLEBIRD_OUTBOX_DIR`, `KETTLEBIRD_STATIC_DIR`, `KETTLEBIRD_PAYMENT_PROVIDER`,
`KETTLEBIRD_RESERVATION_MINUTES`, `KETTLEBIRD_SHOP_EMAIL`.

The database has a schema version but no migrations yet: a change to the tables
needs a migration step in `backend/kettlebird/db.py`.
