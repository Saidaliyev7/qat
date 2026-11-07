#!/usr/bin/env bash
# Drive Claude Code over a batch (METHOD.md). Run it yourself, in a terminal:
#
#   scripts/drive.sh <model> [--ablation] [--jobs 8] [--budget 3] [--minutes 15] [--tasks <ids,…>]
#
#   scripts/drive.sh sonnet             main batch: every task, React and Qat     → results/sonnet.json
#   scripts/drive.sh sonnet --ablation  the 20 ablation tasks, Qat, no AGENTS.md  → results/sonnet-no-agents-md.json
#
# Each run is one fresh headless session started in its run folder, with the METHOD.md prompt:
# --restricted (file tools confined to the folder, user/project settings files ignored, no MCP,
# no skills), edits accepted, shell commands allowed, a cost cap and a wall-clock cap per session.
# Transcripts go to <batch>/logs/. Then the audit, the scoring and the report. Rerunning resumes:
# sessions with a transcript are not started again, scored runs are not scored again, and tasks
# added since the last run join the batch (so it can start before every task is written).
# CLAUDE_BIN picks the binary (default: `claude` on PATH, else the newest VS Code extension's).
set -euo pipefail
cd "$(dirname "$0")"

model="${1:?usage: scripts/drive.sh <model> [--ablation] [--jobs N] [--budget USD] [--minutes M] [--tasks ids]}"; shift
ablation=0; jobs=8; budget=3; minutes=15; tasks=all
while [ $# -gt 0 ]; do
  case "$1" in
    --ablation) ablation=1 ;;
    --jobs) jobs="$2"; shift ;;
    --budget) budget="$2"; shift ;;
    --minutes) minutes="$2"; shift ;;
    --tasks) tasks="$2"; shift ;;
    *) echo "unknown option $1" >&2; exit 1 ;;
  esac
  shift
done

if [ -z "${CLAUDE_BIN:-}" ]; then
  if command -v claude >/dev/null; then CLAUDE_BIN=claude
  else CLAUDE_BIN="$(ls -d "$HOME"/.vscode/extensions/anthropic.claude-code-*/resources/native-binary/claude 2>/dev/null | sort -V | tail -1)"; fi
fi
[ -x "$CLAUDE_BIN" ] || command -v "$CLAUDE_BIN" >/dev/null || { echo "no claude binary (set CLAUDE_BIN)" >&2; exit 1; }

runs="${QAT_BENCH_RUNS:-${TMPDIR:-/tmp}/qat-agent-bench}"
if [ "$ablation" = 1 ]; then
  label="$model-no-agents-md"
  node run.mjs prepare --label "$label" --model "$model" --fw qatjs --tasks ablation --no-agents-md --runs "$runs"
else
  label="$model"
  node run.mjs prepare --label "$label" --model "$model" --tasks "$tasks" --runs "$runs"
fi
batch="$runs/$label"
mkdir -p "$batch/logs"
prompt="$(node -e "import('./run.mjs').then((m) => process.stdout.write(m.PROMPT))")"
echo "$label: $CLAUDE_BIN ($("$CLAUDE_BIN" --version)), $jobs at a time, \$$budget and ${minutes} min per session"

one() {
  local dir="$1" name log pid
  name="$(basename "$dir")"
  log="$batch/logs/$name.jsonl"
  [ -s "$log" ] && return 0
  ( cd "$dir" && exec "$CLAUDE_BIN" -p "$prompt" --model "$model" --output-format stream-json --verbose \
      --no-session-persistence --restricted --tools Read,Edit,Write,Glob,Grep,Bash \
      --permission-mode acceptEdits --allowedTools Bash --strict-mcp-config --disable-slash-commands \
      --max-budget-usd "$budget" ) > "$log.part" 2>&1 < /dev/null &
  pid=$!
  ( sleep $((minutes * 60)) && kill "$pid" 2>/dev/null ) & local watchdog=$!
  wait "$pid" || true
  kill "$watchdog" 2>/dev/null || true
  # the session's own dev servers: anything still listening from inside the folder
  pkill -f "$dir" 2>/dev/null || true
  mv "$log.part" "$log"
  echo "done $name ($(grep -o '"total_cost_usd":[0-9.]*' "$log" | tail -1 | cut -d: -f2 || echo '?'))"
}
export -f one
export CLAUDE_BIN prompt model budget minutes batch

node -e "for (const r of require('$batch/manifest.json').runs) console.log(r.dir)" | xargs -P "$jobs" -I{} bash -c 'one "$@"' _ {}

node audit.mjs "$batch"
node run.mjs score --label "$label" --model "$model" --runs "$runs" --meta "$batch/meta.json"
node report.mjs
