#!/bin/sh
# Checks the store in real Docker: one command builds and starts it, one container
# serves the web UI and the API (A6), and the database and photos are still there
# after the container is removed and started again (A7).
# It uses its own Compose project and volume, and removes only those.
set -eu
cd "$(dirname "$0")/.."

PROJECT="kettlebird-test-$$"
export KETTLEBIRD_PORT="${KETTLEBIRD_TEST_PORT:-18765}"
URL="http://127.0.0.1:$KETTLEBIRD_PORT"
# Made-up settings; they win over any .env file.
export KETTLEBIRD_OWNER_EMAILS="first@example.com,second@example.com"
export KETTLEBIRD_SETUP_CODE="test-setup-code"

compose() { docker compose -p "$PROJECT" "$@"; }
get() { curl -fsS --max-time 5 "$URL$1"; }
fail() { echo "FAIL: $1" >&2; exit 1; }
wait_for_store() {
    tries=0
    until get /api/health >/dev/null 2>&1; do
        tries=$((tries + 1))
        [ "$tries" -lt 60 ] || { compose logs; fail "the store did not answer"; }
        sleep 1
    done
}
trap 'compose down --volumes --rmi local >/dev/null 2>&1' EXIT

compose up --build -d
wait_for_store
[ "$(compose ps -q | wc -l | tr -d ' ')" = 1 ] || fail "expected one container"
get / | grep -q '<div id="root">' || fail "the web UI is not served"
get /api/products | grep -q 'Misty Hill Sencha' || fail "the API has no sample products"
echo "ok A6: one command; web UI and API from one container"

compose exec -T store /app/venv/bin/python - <<'PY'
import sqlite3
from pathlib import Path

db = sqlite3.connect("/data/kettlebird.db")
db.execute("UPDATE products SET name = 'Kept across restarts' WHERE id = 1")
db.commit()
(photo,) = db.execute("SELECT photo FROM products WHERE id = 1").fetchone()
Path("/data/photos", photo).write_text("<svg><!-- the owners' photo --></svg>")
PY
before="$(get /api/products)"
first="$(compose ps -q)"

compose down
compose up -d
wait_for_store
[ "$(compose ps -q)" != "$first" ] || fail "the container was not replaced"
[ "$(get /api/products)" = "$before" ] || fail "the data changed"
get /api/products/1 | grep -q 'Kept across restarts' || fail "the database was lost"
get /photos/misty-hill-sencha.svg | grep -q "the owners' photo" || fail "the photo was lost"
echo "ok A7: database and photos survive a removed and recreated container"
