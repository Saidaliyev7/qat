#!/bin/sh
# Phase 14's measurement day: every open gate, measured once, on an idle machine.
#
# Before running it (the owner):
#   1. restart the machine; open nothing but one terminal (no editor, no browser, no build);
#   2. keep the repository out of Spotlight (System Settings → Siri & Spotlight → Spotlight Privacy);
#   3. plug in the power; wait until `uptime` shows a load under 1.
#
#   sh scripts/measure/gates.sh            all steps (a few hours), → benchmarks/gates/results.json
#   sh scripts/measure/gates.sh --smoke    each step once, shortest settings: that it runs (not results)
#   sh scripts/measure/gates.sh --only crdt-merge,explore
set -e
REPO=$(cd "$(dirname "$0")/../.." && pwd)
cd "$REPO"
echo "load before: $(uptime)"
pnpm build > /dev/null
node scripts/measure/gates.mjs "$@"
echo "load after: $(uptime)"
