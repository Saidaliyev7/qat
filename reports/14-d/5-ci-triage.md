# 14-D.5: CI triage (main red since 2026-11-01)

Written for: the owner, before Part A.

The full matrix (`ci.yml`) had failed on every run since 2026-11-01 (run 41326219255), on
Linux and on Windows, while the suite passed locally. Triaged on the branch `ci-triage`, from
main at 87da462, by dispatching `ci.yml` there:

| run | tree | result |
|---|---|---|
| 42376136803 | the branch as created | the table below |
| 42403143694 | the fixes below | every check job stopped at the typecheck (a new test's typing, then fixed); minimum Node and shop e2e ran |
| 42404366095 | the fixes above | Windows past the typecheck for the first time: a second layer, below |
| 42406260689 | the second layer | a third: a crashing server, a race between tests, a Windows import |
| 42408347174 | all of it but the live retry | ubuntu, macOS, minimum Node, shop e2e green; Windows: 5,562 tests pass, the two carry-overs above |
| (run 6) | everything | the merge gate |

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

### The second layer (run 42404366095, Windows)

| test | class | first bad commit | fix |
|---|---|---|---|
| test golden, ui-golden › every state (all 18 components) | environment | — | 5b45785: the nodes golden() reads were registered under the raw `src\\x.qx` while the ids are `/` paths, so no state dimension was found |
| toolchain upgrade › moved copies; the shop template | environment | — | 5b45785: a copy counted as reached only when its path began with `dir + '/'` (`relativeUnder`) |
| ui virtual-list › two cases | environment | — | 5b45785: the test wrote a Windows path into a JS string |
| ui elements › one element per component | environment | — | 5b45785: the test filtered `readdirSync`'s names by `/` |
| toolchain devtools-build (cleanup) | environment | — | 5b45785, then below: its cleanup went into its junctions |
| toolchain templates › qatjs check (all OS) | mine | 7255cfa (QX-I18N-UNTRANSLATED meets D252's az TODOs) | ef6958c: the test expects one warning per az key, at its line (see D324) |

### The third layer (run 42406260689)

| test | jobs | class | first bad commit | fix |
|---|---|---|---|---|
| admin e2e › scenario.spec (three) | shop e2e | real | f39fe60 (the SQLite adapter's poll) | 46311ec: a locked database is read again at the next tick; the server had died of `database is locked` in its timer |
| vault sync › locked, then unlocked again (timeout) and an unhandled `location` error | minimum Node, Windows, ubuntu | real (test isolation) | — (since the file's first version) | 8e48032: a test's devices are locked after it; with every device named `a`, a document reconnecting after its test joined the next one's relay |
| toolchain docs-testing › the shop's cart test | windows | environment | — | fac8ee4: `qatjs test` imported the toolchain's locale compiler by a raw Windows path; the catch made the catalogs none |
| toolchain devtools-build (cleanup EPERM) | windows | environment | — | see the merge gate's list: the folder left on Windows |

## Verified locally before the third run

- `npx vitest run`: 270 files, 5,773 tests, all pass (Node 22).
- `pnpm typecheck`, `pnpm lint`, `pnpm size` pass; frozen packages: none grew.
- Node 22.12: the hubs and devtools-build pass.
- TypeScript 7 (`scripts/ci/use-typescript.mjs 7`): surface passes.
- examples/admin: the CI step passes (`qatjs add …` with `form`, `qatjs check`, 9 e2e).

## The merge gate (owner): skipped, platform-only, retried, timeout raised

| change | where | reason | carry-over |
|---|---|---|---|
| no test skipped, no test retried; three Windows-only entries below, each carried over | | | |
| `timeout-minutes: 8` added | ci.yml, the smoke job's LSP step | a ceiling where there was none: a hang fails the step | — |
| `cancel-in-progress` off on main | branch.yml | stricter: every push to main checked to the end | — |
| `linux@node22.12` rows calibrated | ci.budgets.json | the rows did not exist (calibrate.yml run 42377860741); not a raise | — |
| **platform-only:** on Windows, a cleanup that fails leaves the folder and logs it | devtools-build.test.ts's `afterAll` | EPERM in runs 42406260689 and 42408347174, with `rmSync`'s retries too (they were tried, then removed: in run 42409941542 they ran past the 10 s hook timeout): a process the tests start keeps a handle (likely `qatjs replay --to-test`'s Playwright run). No assertion is affected; every test of the file runs and passes on Windows | **Part E, Windows:** find the process holding the handle |
| **platform-only:** the 50 ms check of the CRDT merge is skipped on a Windows CI runner | packages/qat/test/sync.test.ts | measured 57 ms there twice (runs 42404366095, 42408347174); the merge's correctness checks (either order, the same document; every operation applied) run on every OS | **Part E, Windows:** the merge's time on the runner (Part A's measure-14.yml measures it; ≤ 50 ms is the gate) |
| **timeout raised, Windows only:** 5 s → 30 s | dev-firstpage.test.ts, `qatjs dev --https` | the first certificate comes from Git's openssl on the runner, past 5 s twice (runs 42404366095, 42409941542, node 24 · ts 7); the test's checks are unchanged | **Part E, Windows:** the certificate's time (or a certificate made without openssl) |
| the new Q14 test's `120_000` | i18n-toolchain.test.ts | a new test, at its file's own timeout | — |



## The gate run, and CI stopping

Run 42408347174 (all fixes but the live retry) and run 42409941542 (`c37b590`, all of them):
ubuntu (4 jobs), macOS, minimum Node 22.12, shop e2e, smoke, deterministic and vsix green; on
Windows 5,561–5,562 tests passed in each job, and two Windows-only causes were left. Their fixes
are in `5c01388`.

Run 42411814354 was not started: GitHub refused every job ("recent account payments have failed
or your spending limit needs to be increased"). The owner's decision (2026-11-08): no wait for CI;
the branch is merged on run 42409941542 and on local verification (below), and what needs CI is
listed in [needs-ci.md](needs-ci.md).

**Windows fixes 5c01388 (devtools-build's cleanup; dev --https's 30 s on Windows) unverified in CI
as of 2026-11-08; verify on first CI run after billing.** (Both were made in one commit; the owner's
note named two.)

## Local verification before the merge (owner, 2026-11-08)

On `6541211`, this machine (Apple M3 Pro, macOS, Node 22.22.0), 2026-11-08. It was not idle: the
owner's Chrome, Spotlight's indexer and other daemons kept the load average near 8 before any
step, and the suite drove it to 20–46.

| step | result |
|---|---|
| `pnpm build` | exit 0 |
| `npx vitest run` | 271 files: **5,784 passed, 1 failed, 1 skipped** of 5,786 |
| (again) | 5,783 passed, 2 failed (the same, and `deferred.test`'s render, 3 of 3 alone) |
| (again, `--maxWorkers=6`) | 5,784 passed, 1 failed, 1 skipped |
| `pnpm typecheck` | exit 0 |
| `pnpm lint` | exit 0 |
| `pnpm size` | exit 0; frozen packages: none grew (14 checked) |
| shop e2e (`node build.js && npx playwright test`) | **29 passed**, 45 skipped (the specs of other modes) |
| `sh scripts/14/measure.sh --smoke` | exit 0: 15 steps, 461 s; its outputs moved out of the repository |
| pre-push size guard | ran on the push |

**The one skipped test** is `packages/compiler/test/corpus/diagnostics.test.ts` › "without the safety
net (Node 22.12), what the compiler does not erase is reported, not miscompiled": `it.skipIf(stripper)`,
conditional on the Node version, not the platform. It runs where Node has no TypeScript stripper
(22.12) and its pair, "class field modifiers are erased by the safety net", runs everywhere else, so
each run executes one of the two. It predates the triage (e51edf8, 2026-10-20) and run 42409941542's
minimum-Node job ran and passed it. Not a merge-gate entry.

**The one failure is a timing gate under load, not a behaviour:** the CRDT merge's 50 ms
(`packages/qat/test/sync.test.ts`) measured 98.9, 78.9 and 67.2 ms inside the full suite, and passed
5 of 5 alone. It is the gate [needs-ci.md](needs-ci.md) #2 holds for the Windows runner and Part A's
gate 11 measures on the idle machine; nothing in `@qatjs/core/sync` changed in this phase. The
owner's decision to merge on run 42409941542 stands on this record.
