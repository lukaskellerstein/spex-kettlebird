# Kettlebird

The online store of Kettlebird: a React web UI, a FastAPI API and SQLite, in one Docker image.

## Start the store

You need Docker.

```sh
docker compose up --build
```

Then open <http://localhost:8000>. For another port: `KETTLEBIRD_PORT=8010 docker compose up --build`.

The data is kept in a Docker volume, so it survives a restart. An empty store gets made-up
sample products; replace them with your own.

## The back office

It is at <http://localhost:8000/admin>. For the first setup, start the store with a one-time
setup code that you choose, then open the back office and create both owner accounts:

```sh
read -rs KETTLEBIRD_SETUP_CODE && export KETTLEBIRD_SETUP_CODE   # type a long code
docker compose up --build
```

Setup closes once the two accounts exist. After that the code is not needed.

## Running the store

The guide for the owners, with backup, restore, Kubernetes and what is missing before real
sales: [docs/running.md](docs/running.md).

## Run the checks

You need [uv](https://docs.astral.sh/uv/) and Node.js 22 or newer.

```sh
./check.sh
```
