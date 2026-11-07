---
'@qatjs/toolchain': minor
'@qatjs/schemas': minor
---

Breaking: `qatjs check --json` prints `{ $schema, version: 1, diagnostics }` instead of the bare array (D176). `--json=0` prints the old array until 0.10.0. The first entry of the `qatjs upgrade` ledger (`upgrade-ledger.json`, schema `upgrade-ledger` v1 in `@qatjs/schemas`) records it, with a codemod id reserved for Phase 11.
