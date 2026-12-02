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

## Run the checks

You need [uv](https://docs.astral.sh/uv/) and Node.js 22 or newer.

```sh
./check.sh
```
