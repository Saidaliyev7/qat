#!/usr/bin/env bash
# The measured run of the official js-framework-benchmark, in one command (see METHOD.md):
#   bash benchmarks/official/run.sh            [run.mjs options, e.g. --smoke, --dir <path>]
# run.mjs needs Node >= 24.15 (or >= 22.22.3) for the Angular CLI; with nvm, Node 24 is used.
set -e
here=$(cd "$(dirname "$0")" && pwd)
node=node
if [ -s "${NVM_DIR:-$HOME/.nvm}/nvm.sh" ]; then
  . "${NVM_DIR:-$HOME/.nvm}/nvm.sh" --no-use
  node=$(nvm which 24)
fi
exec "$node" "$here/run.mjs" "$@"
