# Kettlebird online store

A small online shop for loose-leaf tea, teapots and cups, with a private back office for the two
owners. Server-rendered Django, SQLite, Stripe Checkout for payment.

## Where things are
- What and why: [`specs/001-kettlebird-store/spec.md`](specs/001-kettlebird-store/spec.md)
- Technical plan and decisions: [`plan.md`](specs/001-kettlebird-store/plan.md),
  [`research.md`](specs/001-kettlebird-store/research.md)
- Data and routes: [`data-model.md`](specs/001-kettlebird-store/data-model.md),
  [`contracts/`](specs/001-kettlebird-store/contracts/)
- **Set up locally and check it works:** [`quickstart.md`](specs/001-kettlebird-store/quickstart.md)
- **Running the shop (for the owners):** [`docs/runbooks/`](docs/runbooks/)
  — [start](docs/runbooks/start.md), [deploy](docs/runbooks/deploy.md),
  [backup](docs/runbooks/backup.md), [restore](docs/runbooks/restore.md),
  [recover access](docs/runbooks/recover-access.md)

## Quick start (development)
```
python3.12 -m venv .venv && . .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env            # then fill in values; never commit .env
export DEBUG=1 SECRET_KEY=dev   # local only
python manage.py migrate
python manage.py create_owner you@example.com
python manage.py seed_demo      # optional demo products, local use only
python manage.py runserver
```
Settings are read from environment variables (see `.env.example`).

## Tests
```
pytest tests/unit tests/integration     # fast; Stripe is stubbed at shop/services/payments.py
playwright install chromium             # once
pytest tests/e2e                        # critical path, desktop and phone viewport
ruff check .
```

## Before launch: confirm the shipping charge
The flat shipping charge starts at **5.00** in the shop currency. It is a **placeholder** chosen
during planning, not a business decision. The owners must confirm it (back office → *Settings*)
before opening the shop. Also write the **Terms** and **Privacy** texts there.

## Layout
`kettlebird/` project settings · `shop/` storefront (catalogue, basket, checkout, holds, payments) ·
`office/` back office · `accounts/` owner accounts · `deploy/` Dockerfile, host config, backup ·
`tests/` unit, integration, e2e.
