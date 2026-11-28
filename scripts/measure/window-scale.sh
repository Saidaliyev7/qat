#!/bin/sh
# Phase 10a's idle-machine window (D282): every timed row, in one run. Run nothing else meanwhile.
#   sh scripts/measure/window-scale.sh <dir with the worktrees 16d0899 810ddd5 7c6f363>
# (each worktree: `git worktree add --detach <dir>/<commit> <commit>`, pnpm install --offline
# --ignore-scripts, pnpm -r --filter "./packages/*" --filter "!@qatjs/toolchain" build)
set -e
WT=$1
REPO=$(cd "$(dirname "$0")/../.." && pwd)
cd "$REPO/benchmarks/js-framework-benchmark"
# (c) select-row and (d) create 1k/10k, run-memory: qat-qx against the same app with 10a off
node build.js
node bench.js --runs 15 --only qat,qat-qx,qat-qx-10a-off,qat-tsx,solid --op-runs 03:30
cd "$REPO"
# the scale app: (c) a 10k-row selection, before it and now; (f)+(b) create and memory, and the
# plan's compress cost, before (f), with (f), with (b) (HEAD)
node scripts/measure/scale.mjs --tree "$WT/16d0899" --label before-c --only select
node scripts/measure/scale.mjs --tree "$WT/810ddd5" --label before-f
node scripts/measure/scale.mjs --tree "$WT/7c6f363" --label with-f --only create
node scripts/measure/scale.mjs --label head
# qatjs check --explore per component (D262's CI-runner gate, ≤ 15 s; here on this machine)
for app in shop admin; do
  /usr/bin/time -p node packages/toolchain/bin/qatjs.js check "examples/$app" --explore > "benchmarks/scale/results/10a-explore-$app.txt" 2>&1 || true
done
echo "window done"
