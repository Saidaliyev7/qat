# Needs CI (carried over, 2026-11-08)

Written for: the owner. Kept in one place until it is empty.

GitHub Actions stopped starting jobs on 2026-11-07: "recent account payments have failed or your
spending limit needs to be increased" (run 42411814354). The owner's decision (2026-11-08): the
phase goes on locally. Every item below waits for CI. The first run after billing is restored
closes as many as it can. **The `1.0.0-rc.1` tag is not cut until this list is empty.**

The last CI run is 42409941542 (`c37b590`, 2026-11-07). It passed on ubuntu (4 jobs), macOS,
minimum Node 22.12, shop e2e, smoke, deterministic and vsix. On Windows, 5,561–5,562 tests passed
in each job.

| # | what | how to verify | blocks |
|---|---|---|---|
| 1 | **The Windows fixes of `5c01388`** (the CI run never saw them): devtools-build's cleanup without the retries that ran past its 10 s hook timeout; `qatjs dev --https` given 30 s on Windows | a full `ci.yml` run, its four Windows check jobs green | the merge gate's last Windows line (reports/14-d/5-ci-triage.md); the tag |
| 2 | **The CRDT merge on the Windows runner:** 1,000 concurrent operations in 57 ms there, twice, against 50 ms. The 50 ms check is skipped on Windows CI (the document checks run) | `measure-14.yml` on windows-latest, the merge's median; then either the check runs on Windows again or the gate is settled by the owner | Part A's gate 11 on the runner; Part E's Windows line |
| 3 | **`qatjs dev --https` on Windows:** the first certificate, from Git's openssl, takes past 5 s on the runner; the test has 30 s there | time the certificate in CI (two runs); or make it without openssl, then the 5 s limit again | Part E's Windows line |
| 4 | **devtools-build's folder on Windows:** a process the tests start keeps a handle, and the folder is left (EPERM) | on windows-latest, list the handle's owner (handle64 or `Get-Process`) after the file; fix the process's exit; the cleanup fails the file again | Part E's Windows line |
| 5 | **Watch: timing tests that fail only under load.** `program-graph.test.ts` › "a one-file build after an edit is byte-identical" timed out at 5 s once (run 42409941542, node 22 · ts 6 · Windows); `compiler/test/corpus/deferred.test.ts` › "renders once its module is here; props stay live, events reach the parent" failed once inside the full local suite at load ~46 (2026-11-08, 3 of 3 alone). Not changed | they pass in the next two CI runs, every job; **and Part A, on the idle machine, shows all of them passing in one full-suite run** — any that still fails there goes into the Part A report's "not measured cleanly" section | the tag, if one recurs |
| 6 | **The LSP step's 8-minute limit** (c0d005d): never reached, so its behaviour is not seen | a run where the step passes within it; a branch with a deliberate hang shows the step failing at 8 min, not the job's 30 | CI's robustness (the owner's item of 2026-11-07) |
| 7 | **The minimum Node's calibrated rows** (`linux@node22.12`): from one calibration run (42377860741), where the other platforms have five | `calibrate.yml` `all` (five runs), its rows recorded | the minimum-Node gates' limits |
| 8 | **The full three-OS matrix for Part E:** `ci.yml` (Node 22/24 × TS 6/7 × Linux/Windows, the e2e, minimum Node, vsix, deterministic) and `measure-14.yml` (dev's cold start on each OS — Windows ≤ 100 ms with a profile when over —, the CRDT merge and `--explore` per component on the runner, the explorer's twenty races under load on three OS) | both workflows green, their rows recorded | Part E's three-OS line (marked "blocked: CI") |
| 9 | **Regression numbers against Phase 1 on macOS, Linux and Windows** that Part E requires | `measure-14.yml` and the benchmarks on each runner OS; this machine's macOS numbers come from Part A | Part E's regression line on Linux and Windows |
| 10 | **Everything since D351** (2026-11-27 … 28: D351–D358) has run on one macOS machine only: no CI run, no Windows. Among it, code that names files — `qatjs check`'s QX-FILE-CASE and QX-I18N-LOCALE-NAME, `env.d.ts` from the `.env` files in their order, compress's cache keyed by `bridges`, a file's own `?` in a dev import | `ci.yml` on the three OSes; on Windows, `packages/toolchain/test/{dev-names,env,bridges,i18n-toolchain}.test.ts` first | nothing, until CI runs again |
| 11 | **Watch, with #5:** `sync.test.ts` › "1,000 concurrent operations merge in ≤ 50 ms" measured 51.1 ms once in a full run on a busy machine (2026-11-28, D358); alone it is 14–16 ms, three runs | a full run on an idle machine; if it comes again, the gate is measured apart from the suite, as the timed gates are | nothing |
