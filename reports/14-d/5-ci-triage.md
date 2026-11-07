# 14-D.5: CI triage (main red since 2026-11-01)

Written for: the owner, before Part A.

The full matrix (`ci.yml`) had failed on every run since 2026-11-01 (run 41326219255), on
Linux and on Windows, while the suite passed locally. Triaged on the branch `ci-triage`, from
main at 87da462, by dispatching `ci.yml` there:

| run | tree | result |
|---|---|---|
| 42376136803 | the branch as created | the table below |
| 42403143694 | the fixes below | every check job stopped at the typecheck (a new test's typing, then fixed); minimum Node and shop e2e ran |
| 42404366095 | all fixes | see the last section |

Classes: **real** (the code or a test was wrong; first bad commit by `git bisect` or by the line's
history), **environment** (an OS, a tool or a version: path separators, a missing tool, a
version's printing), **mine** (a change of this phase committed without the full suite).

## The failures and their fixes

| test (file › case) | jobs | class | first bad commit | fix |
|---|---|---|---|---|
| compiler diagnostics-templates › every code, en and az | all | mine | bd8cbe3 (QX-HTML's `{name}`) | ddff308: snapshot updated |
| server seeds › QX-RESUME-LARGE-SEED reports | all | mine | 4b3f05e (`then: 'user'`) | bf9bae3: the test follows |
| toolchain surface › surface.json is current | all | mine | 41caf77 (@qatjs/language/styles) | ddff308 |
| qat secret-arrays (typecheck) | all check jobs (run 2) | mine | 03c7470 | 8960bff: untyped run-time cases |
| toolchain mcp › migrate_audit and docs_search | all | real | 57deb0e (bisected: migrate.md's section grew past the 1,500-char excerpt) | fbe7f86: the excerpt starts at the match. Locally a stale, git-ignored `packages/toolchain/docs` copy (prepack's) hid it |
| report-cases e2e › a click handler's error (dev) | shop e2e | real | 47397c8 (H1: the attachment is opt-in) | 2c29eef: the example opts in |
| admin e2e step (`qatjs check` after `qatjs add`) | shop e2e | real | 797c2fe (`<Form>` in admin's orders page) | 9fe07fc: `form` in the add list |
| toolchain devtools-build › replay (Node 22.12) | minimum Node | real | f39fe60 (the shop's live hub on `node:sqlite`, unflagged from 22.13) | 05f9229: without it, values in memory |
| toolchain compress, dev › the timed gates (Node 22.12) | minimum Node | environment | — (the row was never calibrated) | 27a3d01: calibrate.yml run 42377860741 |
| toolchain surface › surface-types.json is current (`@qatjs/ui/virtual#Virtual`) | ts 7, ubuntu and windows | environment | e822067 (signatures from the checker) | 3e3862d: `__@iterator@82` → `[Symbol.iterator]` |
| test render › a failure lists … graph ids | windows | environment | — | 5645a5f: a recording build's path is `/` (compile, compileRoutes) |
| toolchain qat-test, docs-testing, explore › graph ids in output | windows | environment | — | 5645a5f (the same) |
| test explore › 06-session-expiry, 12-toast-timer, Q10's rename | windows | environment | — | 5645a5f: the explorer finds its own frame in a Windows stack (`D:/…`); the app's timers had been taken for its own |
| toolchain add › three cases | windows | environment | — | 5645a5f: listed and logged with `/` |
| toolchain upgrade › three cases | windows | environment | — | 5645a5f: changed/review files with `/` |
| toolchain auto-mode › three cases | windows | environment | — | 5645a5f: the compiler's file keys with `/` (no route table was found) |
| toolchain static-props › two cases | windows | environment | — | 5645a5f: the test's `relative()` keys |
| toolchain bridges › two Angular cases; schemas-emitted | windows | environment | — | 5645a5f: TypeScript's `/` names and the bundler's `\` as one key |
| toolchain devtools-build › replay | windows | environment | — | 5645a5f: the examples' live hubs used a URL's pathname as a file (`D:\D:\…`) |
| qat secret-types › two cases | windows | environment | — | 5645a5f: the test's file names as TypeScript names them |
| toolchain migrate › M2 | windows | environment | — | 5645a5f: the test's Unix `find` replaced by Node |

The Windows smoke's LSP step did not hang: on 2026-11-01 it failed two tests in 81 s, and it
passes now. It has a hard limit of 8 minutes (c0d005d), so a hang would fail the step.

## Verified locally before the third run

- `npx vitest run`: 270 files, 5,773 tests, all pass (Node 22).
- `pnpm typecheck`, `pnpm lint`, `pnpm size` pass; frozen packages: none grew.
- Node 22.12: the hubs and devtools-build pass.
- TypeScript 7 (`scripts/ci/use-typescript.mjs 7`): surface passes.
- examples/admin: the CI step passes (`qatjs add …` with `form`, `qatjs check`, 9 e2e).

## The third run

(filled in below when it completes)
