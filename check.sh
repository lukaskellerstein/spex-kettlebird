#!/bin/sh
# Tests, type check and lint for the API (Python) and the web UI (React).
set -eu
cd "$(dirname "$0")"

(cd backend && uv run pytest -q && uv run mypy && uv run ruff check)
(cd frontend && npm test && npm run typecheck && npm run lint && npm run build)
