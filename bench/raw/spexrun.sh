#!/bin/bash
# spexrun.sh <label> <main|wt:NAME|resume:ID> <prompt...>
#   main       : a session on the main folder of spex-ecommerce (CLAUDE_NO_WORKTREE=1)
#   wt:NAME    : a new session in the worktree NAME (claude -w NAME)
#   resume:ID  : continue session ID with the prompt as the next message
# Saves the raw JSON to $RUN/<label>.json and prints a short summary + the reply.
set -u
RUN=/private/tmp/claude-501/-Users-lukaskellerstein-Projects-Github-lukaskellerstein-claude-my-marketplace/87b5110a-215c-4f03-aacc-f8e18946b3b4/scratchpad/run-2026-12-01
PLUGIN=/Users/lukaskellerstein/Projects/Github/lukaskellerstein/claude-my-marketplace/plugins/spex
REPO=/Users/lukaskellerstein/Projects/Github/lukaskellerstein/spex-ecommerce
label=$1; mode=$2; shift 2; prompt="$*"
cd "$REPO"
common=(--output-format json --permission-mode auto --disallowedTools "Bash(ps:*)" "ScheduleWakeup")
[ "${NOPLUGIN-}" = 1 ] || common+=(--plugin-dir "$PLUGIN")
case "$mode" in
  main)     CLAUDE_NO_WORKTREE=1 command claude -p "$prompt" "${common[@]}" ;;
  wt:*)     command claude -w "${mode#wt:}" -p "$prompt" "${common[@]}" ;;
  resume:*) id=${mode#resume:}
            if [ -f "$RUN/cwd-$id" ]; then cd "$(cat "$RUN/cwd-$id")"; command claude -p --resume "$id" "$prompt" "${common[@]}"
            else CLAUDE_NO_WORKTREE=1 command claude -p --resume "$id" "$prompt" "${common[@]}"; fi ;;
esac < /dev/null > "$RUN/$label.json" 2> "$RUN/$label.err"
echo "exit $? · $(date '+%H:%M:%S')"
python3 - "$RUN/$label.json" "$RUN" <<'PY'
import json, sys, glob
p, run = sys.argv[1], sys.argv[2]
try:
    d = json.load(open(p))
except Exception as e:
    print("no JSON:", e); print(open(p).read()[:2000]); sys.exit()
sid = d.get("session_id")
print(f"session {sid} · {d.get('total_cost_usd',0):.2f} USD · {d.get('duration_ms',0)/60000:.1f} min · turns {d.get('num_turns')} · denials {len(d.get('permission_denials',[]))}")
for x in d.get("permission_denials", []): print("  denied:", json.dumps(x)[:300])
print("----"); print(d.get("result", ""))
PY
[ -s "$RUN/$label.err" ] && { echo "---- stderr"; head -c 1500 "$RUN/$label.err"; }
exit 0
