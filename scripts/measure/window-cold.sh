#!/bin/sh
# Phase 10b's second, short window (D288): B3's heap gate on the scale app — a store of 50 pages'
# data, CPU ×4, 5 min idle, cold against not (about 12 minutes). Run nothing else meanwhile.
#   sh scripts/measure/window-cold.sh
set -e
REPO=$(cd "$(dirname "$0")/../.." && pwd)
cd "$REPO/benchmarks/scale"
[ -d app/src/pages ] || node generate.js
cd "$REPO"
node scripts/measure/cold.mjs --idle 300 --after 60000 --label head
echo "window done"
