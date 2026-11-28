#!/bin/sh
# Phase 10b's idle-machine window: every timed row of 10b, in one run. Run nothing else meanwhile
# (no browser, no build, no Spotlight indexing); the results go to benchmarks/scale/results/.
#   sh scripts/measure/window.sh
# Not in it:
#   - the js-framework-benchmark: its five bundles are byte-identical to the 10a window's (10b
#     changes no output it compiles), so 10a's rows stand;
#   - B3's heap gate: B3 is stopped (D288) until the owner picks an option.
set -e
REPO=$(cd "$(dirname "$0")/../.." && pwd)
cd "$REPO/benchmarks/scale"
[ -d app/src/pages ] || node generate.js
cd "$REPO"
# B6 (D291): one price change in a 10k-row report, delta mode against the chain as written; the
# first computation; the graph's build; the heap
node scripts/measure/collections.mjs --runs 7 --label head
# B5 (D290): admin /orders, server against island — resume script time, the longest interaction, JS
node scripts/measure/island.mjs --runs 7 --label head
# 10a's open row (D283): the one-file compress gate (≤ 0.5 s) under (f), on a quiet machine
node benchmarks/scale/compress.mjs --label 10b
echo "window done"
