#!/bin/sh
# Tests, type checks and lint for the backend and the frontend. Needs uv and npm.
set -eu
cd "$(dirname "$0")"

cd backend
uv sync --quiet
uv run pytest -q
uv run mypy
uv run ruff check .

cd ../frontend
[ -d node_modules ] || npm ci
npm test
npm run typecheck
npm run lint

echo "All checks passed."
