#!/bin/bash
# Kettlebird store launcher. The owners double-click this file.
# It starts the store in this Terminal window. Close the window to stop it.
# Steps and texts: specs/001-store-catalog/contracts/operator.md → "The launcher".
#
# The texts below are copies of src/messages.ts (no-node, install-failed,
# getting ready, press Return). tests/process/launcher.test.ts keeps them equal.

cd "$(dirname "$0")" || exit 1

wait_for_return() {
  echo "Press Return to close this window."
  read -r _
}

if ! command -v node >/dev/null 2>&1; then
  echo "The store cannot start, because Node.js is not installed. Install Node.js 26 LTS from https://nodejs.org and start the store again."
  wait_for_return
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "Getting the store ready. This happens only once and needs the internet."
  if ! npm ci --omit=dev; then
    echo "The store cannot get ready, because it could not download its parts. Check the internet connection and start the store again."
    wait_for_return
    exit 1
  fi
fi

# Run the store, and pass each stop signal on to it, so that the store
# always stops cleanly. Not exec: this script must see the exit code.
node bin/start.mjs &
store_pid=$!
trap 'kill -INT "$store_pid" 2>/dev/null' INT
trap 'kill -TERM "$store_pid" 2>/dev/null' TERM
trap 'kill -HUP "$store_pid" 2>/dev/null' HUP

while :; do
  wait "$store_pid"
  code=$?
  # A signal ends the wait early, with a code above 128. Then wait again.
  if ! kill -0 "$store_pid" 2>/dev/null; then
    break
  fi
done
# The store can end just after a signal ended the wait. Then ask for its real code.
if [ "$code" -gt 128 ]; then
  wait "$store_pid" 2>/dev/null
  real_code=$?
  if [ "$real_code" -ne 127 ]; then
    code=$real_code
  fi
fi

if [ "$code" -ne 0 ]; then
  wait_for_return
fi
exit "$code"
