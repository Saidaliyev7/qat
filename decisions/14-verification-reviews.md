# Decisions · Phase 14 and after — verification and reviews

Part of the record that [DECISIONS.md](../DECISIONS.md) indexes: measurement, the outside review, the package review, what 1.0 promises, examples/market, D329. Oldest first; every
entry is as it was written.

## Phase 14 and after — verification and reviews

- **D321 (2026-11-01) — Phase 14 Part A, prepared: the measurement day, the run-memory share, the graph gate's method.**
  - **The measurement day is scripted, not yet run** (it waits for the owner's idle machine):
    - `scripts/14/measure.sh` runs `measure.mjs`: every gate a phase left open, each step 5 runs
      (median), the load before and after each step kept in its record, collected into
      `benchmarks/14/results.json` (schema 1);
    - `--smoke` ran every step once: all 14 run (their numbers are not results).
    - The rows only CI gives are `.github/workflows/measure-14.yml`'s (by hand):
      - `qat dev`'s cold start on each OS (Windows ≤ 100 ms, a `--cpu-prof` profile when over);
      - the CRDT merge and `--explore` per component on the runner;
      - the explorer's twenty races under load on three OS.
    - Node 22.12's calibrated gates stay `calibrate.yml`'s (`all`).
    - bench.js gains `--mem-runs`: the prompt's 45 samples of every row, the memory rows included.
  - **run-memory: 1.107× Solid on Chrome 156, above the standing 1.10 gate.**
    - Phase 10a measured 1.072 on an older Chrome. Both frameworks fell; Solid fell more:
      3.137 → 2.815 MB against 2.920 → 2.544 MB.
    - `heap-split.mjs` splits a row's bytes: owner (a list Row and one Computation per binding),
      signals, residue (closures, arrays, contexts). Proxy has no share: the rows are `shallow`
      with explicit signals, so the prompt's first candidate (object-field signals on first read)
      does not apply.
    - **The owner's choice: compiler-only, record the rest.**
      - A `{for}` row's cheap-read bindings are one render effect (Solid's rows are the same),
        each value written through its own binder only when it changed.
      - Whole elements only, so each element's attributes are first written in source order (the
        golden snapshots caught the first version, which moved `class`). A class toggle hosts the
        effect only as its element's last binding.
      - A row's element IIFE becomes its arrow's block.
      - Zero runtime bytes. 2.815 → 2.747 MB: **1.080×** (measured on this machine, not on the
        idle day).
    - The 1.03 target needs the core to allocate less: the signal's three closures, the
      selector's per-key signal. That is not zero net core bytes: **raised, as measured** on the
      day, a known limitation in the release notes.
  - **The graph store gate's method.** Phase 8 compared against a checkout from before the graph;
    thirteen phases later that would measure everything since. The gate is now the graph's
    critical-path share of a build, with the same toolchain: compress's own `QAT_GRAPH_TIMES`
    (the main thread's part, the wait for the worker) against the build's time.
  - **CI had been red since 2026-10-23.** Every push and tag run stopped at
    `pnpm install --frozen-lockfile`: `ERR_PNPM_IGNORED_BUILDS`, for vue-demi under the Vue
    bridge's date picker. Local installs use `--ignore-scripts` and never saw it.
    - vue-demi's script only picks its Vue 2 or 3 build; the default it ships is Vue 3's.
    - It is denied in `allowBuilds`, and CI is green again (branch smoke).
    - The reports since then that said CI was green relied on the local gates; this one does not.
- **D322 (2026-11-01) — Phase 14 Parts B and C: what verification found, fixed and left open.**
  - **The phase's rule, as applied.** A finding is fixed when the fix costs zero bytes in a frozen
    package and the model-equivalence gate passes; otherwise it is a known limitation in the
    release notes. Every fix below has a test that fails without it.
  - **B — the CRDT fuzz** (`packages/qat/test/sync-fuzz.test.ts`, its corpus of 12 cases):
    - Seeded events: op, deliver, time, offline, online, crash, reload, upgrade. Fake timers; a
      failing run is minimized into the corpus. 10,000 runs pass (`QAT_FUZZ`).
    - Found and fixed (3e2dbea):
      - a migration lost when two replicas migrated at once;
      - a divergence after a crash;
      - `reset()` dropping the ops still waiting;
      - the join's echo moving the cursor;
      - waiting ops lost on reload;
      - the server's waiting list growing until the heap ran out.
    - The protocol for this: a migration marker (op kind 4) that the relay accepts once per
      version, one migrator per version (reassigned when it leaves), and a room epoch (a whole-log
      resend the relay confirms).
  - **B — Secret<T>:**
    - a mutation test replaces each sink's `report()`; 40 of 40 are killed;
    - it found an assignment to a `query()` signal that was not a URL sink (db1fd31). The corpus
      is now 91 flows.
  - **B — the vault (security, 3622c15):**
    - a server copy older than the version the device agreed on is refused (`'rolled-back'`,
      reported), never merged;
    - stress: 10⁷ nonces under one key, none repeated; a truncated blob, a replayed blob and the
      rollback all fail closed; two devices through 1,000 rounds of sync hold one document.
    - Its message was shortened later to keep @qat/vault within 3 kB (2,995 B).
  - **B — determinism:** the explorer's twenty races, seeded, give the same results on Linux, macOS
    and Windows (CI's `deterministic` job, linux = macos = windows).
  - **B — load flakes, recorded, not hidden:**
    - sync.test failed in about one run in five after the heavy suites, and passed 5 of 5 when the
      machine was quiet;
    - the version-switch stress (`QAT_VERSION_JITTER`, ×50) passed 236 of 250 while builds ran
      beside it, and 20 of 20 when quiet.
  - **C — examples/everything** (every part at once: a federation shell with Qat, Angular and Vue
    remotes, the vault notes on their own origin, az/en, three roles, a scenario, live status, shared
    comments, `static()`, a cold store, an incremental report, a virtual log, the live version
    transition, a Secret token):
    - `qat check` 0;
    - e2e 11 of 11 in server and island, 10 + 1 skipped in client;
    - static refused, as the compiler says why;
    - resume creates 0 nodes on all four pages measured;
    - `--explore` finds nothing;
    - first load 53.6 kB, against 60 kB;
      - correction (2026-11-07, D324): 53.6 kB (method not preserved) → 41.4 kB by
        scripts/14/first-load.mjs (41,443 B at 1c7722a, the tree before the @qatjs rename); D322
        acceptance stands on the new number.
    - a deploy mid-session switches in place, or is kept with its reason;
    - Lighthouse: a measurement-day step. Its first run, on a busy machine, gave performance 97
      light and 99 dark, and 100 in the other three categories.
  - **C — found and fixed:**
    - **Explore ran out of heap** (8b290fe), from three holders:
      - its search was one job, so each `WeakRef` kept each run's DOM;
      - qat/live held a load whose session could not open;
      - the devtools log held each event's target strongly.
      - Peak 3.7 → 0.94 GB.
    - **Resume** (7de7ab7): a `{for}` whose rows are a branch made every row from the third on
      again. Part B's corpus case had folded the branch away (a state never written). Frozen budgets
      were lowered, not raised: @qat/resume 2,500 → 2,494 B.
    - **A live build's server** folded a never-written state into text where the client kept a hole,
      so a whole section was made again (610c2ff).
    - **The Vue bridge** (owner's choice, 26a0714):
      - federate() imported @qat/bridge-vue on every page of a shell, and with it 52 kB of Vue;
      - `vue()` moved to `@qat/bridge-vue/island`, as React and Angular have it;
      - @qat/bridge-vue is the shell side (777 B);
      - the ledger's `bridge-vue-island` entry ships a codemod (0.9.0-rc.2 → 1.0.0-rc.1).
    - **A live federation shell never switched** (b91eda1): hashed chunk names marked main.js
      changed on any deploy. A shell compares by code, as a remote did.
    - **A fresh build's ENOENT** for a module sheet's fonts (b91eda1).
    - **The shell's nav** was rebuilt by each i18n message file arriving after resume. It is now
      items made once, with getter labels.
    - **remotes.d.ts** is sorted; the resume-claims script tells moved server nodes from new ones.
  - **CI.** Two of today's commits broke CI, and the local gates hid it:
    - @qat/resume's declaration step failed (its output was hidden);
    - @qat/vault measured 13 B over against a stale dist.
    - Both were fixed (4850e6a). Of the full run's six failures, four were environment-bound and
      are fixed (958efa3: a timezone, tags missing from a shallow clone, gitignored ui copies, the
      docs search's ranking); surface-types.json is current. sync-ssr passes locally and waits for
      the next full run.
  - **Known limitations so far, for the release notes:**
    - run-memory 1.080× Solid (D321);
    - resume still makes nodes in four places:
      - admin `/orders`, the four "Cancel order" buttons (the `{if}` after a Button in row
        actions; not reproduced in the happy-dom harness);
      - the docs home's three code panels;
      - the shop's pending bar (the router's first navigation);
      - virtual rows;
    - `--explore` covers a policy page in its default role only;
    - a message file arriving re-runs every `t()` reader: an unkeyed `{for}` over objects built
      from `t()` makes its rows again (key the rows, or use getter labels).
  - **For the docs audit (D):**
    - a shell declares `@qat/load`;
    - `remote` is imported from `@qat/federate`;
    - layouts render through `<qat-outlet>`;
    - `qat check` does not flag a missing export in plain-JS routes.
- **D323 (2026-11-01) — Before Part D: the owner's two items; Part D started.**
  - **`--explore` under every role** (6e70b75; the owner: a gap, not a limitation).
    - A component whose module graph imports @qat/policy is explored once per role of
      policy.json, with that role's permissions (`#Orders as clerk`).
    - A finding names its role, and its generated test replays as that role.
    - examples/everything's Orders reaches 2 states as a viewer and 19 as a clerk or admin. The
      shop's Checkout reaches 25 as each of its three roles. Each depth-5 search completes; there
      is no finding.
  - **The two resume cases, reproduced in Chrome and fixed** (e7a6a76; the owner: reproduce them
    before they become limitations).
    - **admin's "Cancel order" buttons:**
      - the server compile lacked the app's `secrets`, so its static-props plan made the Button's
        iconEnd static: no range in the HTML;
      - the browser's reveal() kept it dynamic, and its range took the next branch's marker.
      - The server compile now takes `secrets` as the client does: the same rule as the live
        build's optimizations (610c2ff).
    - **The docs home's code panels:**
      - highlight.js's `&#x27;` and `&quot;` differ from the browser's serialization, so the
        claim set the innerHTML again;
      - the site's code blocks now hold the quotes plain.
    - The happy-dom harness compiles without the static-props plan, so it could not reproduce
      the first case: Chrome, on an unminified build, did.
  - **Resume claims now:** 10 of 27 pages make content, all of them the shop's: the pending bar
    (the router's first navigation) and the virtual rows. These two remain known limitations
    unless a later pass finds a cause.
  - **CI:** the full `ci.yml` was dispatched once (run 41326219255, the owner's go).
  - **Part D:** a fresh agent in its own worktree, given the repository and docs only (not the
    prompts, DECISIONS, HANDOFF or the reports), writes four reports and ten races under
    `reports/14-d/`. Docs bugs it finds are fixed here, after its reports. Part A waits for the
    owner's "start", and not while Part D runs.
- **D324 (2026-11-07) — Phase 14 Part D: what the outside review found, what was fixed, the owner's decisions on it.**
  - **The review** (a fresh agent in its own worktree, D323) wrote `reports/14-d/`: 1 a quick start
    from nothing (15 findings, Q1–Q15), 2 and 2b migrations (a sample, then three ≥ 10k-line apps),
    3 a security review (H1–H4, M1–M5), 4 a docs audit (113 rows over 32 pages). Every finding
    was fixed or stated; the resolution of 4 is `reports/14-d/4-docs-audit-resolution.md`.
  - **Security (the review's H and M rows):**
    - H1 (47397c8): `report()` keeps out what docs/debug.md says it does; @qatjs/report-sentry
      attaches it only with `report: true` (the page's state a third party then holds). The
      devtools' limits went 7 → 7.15 kB, 7 → 7.2 kB and 8 → 8.05 kB for it (a security fix in
      a package outside the frozen set).
    - H2 (d4a3a80): a remote can no longer replace the shell's runtime; the shell's files carry
      SRI. Signatures stayed toolchain-only, zero runtime bytes (owner).
    - H3 (f58d75b): a hostile participant can no longer stop a room; the relay's version defaults
      to its own build's (owner: no unbounded case). Ledger entry `1.0/sync-relay-join`.
    - H4 (228f841): a second escrow write is refused, revealing nothing of the record.
    - M1 (590d431): the URL sinks a browser fetches (an element's `src` set in code, XHR, a
      cross-origin form, a style's `url()`, `xlink:href`, `document.title`) are secret sinks.
    - M2–M5 (57deb0e): migrate run twice converts nothing; the sample checks clean.
  - **Migration, the claim (owner):** HospitalRun, ng-matero and jhipster, each ≥ 10k lines,
    migrate and pass `qatjs compress` with no edit by hand (2b-migration-large.md; the fixes
    362ddd7…1040939).
  - **Names (owner, after Part D).**
    - The packages are `@qatjs/*`: the runtime `@qatjs/core` (each entry beside it,
      `@qatjs/core/deep`, `/i18n`, `/sync`, …), every other package `@qatjs/<name>`, the scaffold
      `create-qatjs`, the command `qatjs` (and `qatjs-sync-server`). The bare `qat` name on npm and
      the `@qat` scope belong to others, and a scaffold must never depend on a name not reserved.
    - `qat` still runs the command for one release and says it is deprecated (bin/qat.js);
      `qat-sync-server` had never shipped and has no alias.
    - The product's own words stay: `package.json#qat`, `qat.federate.js`, `qat.json`, `.qat/`,
      `TODO:qat`, `Symbol.for('qat')`, the language id.
    - History is left as written: DECISIONS, HANDOFF, reports, CHANGELOG, measured benchmark JSON,
      the phase-9 upgrade fixtures, ROADMAP (written from the prompts).
    - **The codemod is `0.9/scoped-packages`**, from 0.9.0-rc.1 to 0.9.0-rc.2 (it replaced
      `0.9/core-package`, which never shipped). 0.9.0-rc.2, not 1.0: today's compiler and qat/ui
      already import `@qatjs/*`, so a project brought to this toolchain must move with them, or it
      gets `@qatjs` imports while it depends on `qat`. It runs for any project that still names
      `qat`, `@qat/*` or `create-qat`, whatever its version (a project made by 0.9.0-rc.2 before the
      scope). It rewrites the imports under src/ (the qat/ui copies too) and the root modules and
      index.html, package.json's dependencies and its scripts' command, tsconfig's
      jsxImportSource, a `shared: [...]` list, the command in .github/workflows. On the three
      migrated apps its dry run changed 76 (HospitalRun), 40 (ng-matero) and 76 (jhipster) files,
      left nothing for review, and each then built with `qatjs compress`, no edit by hand.
    - `qatjs check --impact` builds a ref from before the scope: when the ref's runtime has
      another name, its packages are built at the ref (not linked from the checkout's dist), both
      names are linked in its worktree, and the output resolves the app's and the toolchain's
      packages.
  - **Size, measured name-independently (owner).** size-limit keeps an external's specifier in
    its output, so a package's number grew by its dependencies' name lengths (2–8 B per frozen
    package after `@qat/core`), which no built app ships. `pnpm size` now runs
    `scripts/size/size.mjs`: size-limit's checks as its CLI reads them, each ignored package
    imported by a fixed id in the measured bundle — `qa`, `qb`, … in the order of first import —
    never a name. `q` and a letter, not a letter alone: with `a`, `b`, … gzip weighs
    @qatjs/load 1 B more than the names did, on the tree before the rename and after alike; with
    the prefix, no frozen package weighs more than its baseline. A future rename moves no number.
    - Every frozen package, measured by size.mjs on the tree before the rename (1c7722a) and on
      HEAD: equal, @qatjs/federate 8 B less. frozen.json lowered to these numbers (`--update`),
      none raised; 62 of 62 checks within the limits they had before the rename.
  - **Federation keys (owner, variant 2).** A federated build imports each shared `@qatjs`
    package by an import-map key derived from its specifier: `@qatjs/core` → `#q`,
    `@qatjs/core/<entry>` → `#q/<entry>`, `@qatjs/<pkg>[/<entry>]` → `#<pkg>[/<entry>]`; any other
    shared package keeps its name. Derived, so a shell and its remotes, built apart, agree; `#`
    begins no package name and no URL; every key is shorter than the pre-rename name it stands for.
    qat.json lists `keys` (key → name) for tools; the boot reads `imports` alone. `qatjs dev` maps
    the key and the name to one URL and serves its modules with keyed imports (one key, dev and
    prod). The runtime changed by two constants, no code path: checkUnits reads `#q` — and the
    shell's shared core by its name, which it had read as `.qat` since the first rename, so the
    trimmed-core check had not run.
  - **Measurements name their script (owner).** First load is scripts/14/first-load.mjs: the JS
    and CSS Chrome fetches to open '/', each body gzipped (level 9), summed; examples/everything
    as its e2e serves it, examples/shop built and previewed.
    - The relay's binary is `qatjs-sync-server`, with no alias (152c119: it never shipped).
  - **Federation keys (owner, variant 2), the bytes:** examples/everything's first load is
    41,445 B (scripts/14/first-load.mjs), against the gate of 41,449 B and the pre-rename tree's
    41,443 B: the rename costs 2 B, accepted (owner). The keys commit (2ecfb5b) left
    @qatjs/federate 2 B over its frozen 1,940 B; 8945038 brought it to 1,939 B (`new URL(x,
    location)` resolves as `location.href` does).
  - **The size guard's gap (owner's item 2).** branch.yml's `pnpm size` caught the +2 B on its
    first push (run 42371965797, red from 12:21) and on every push after it. It did not block it:
    it runs after the push to main, nobody read its result, nothing ran it before the push, and
    `cancel-in-progress` hid intermediate runs. Now (261c090): `scripts/hooks/pre-push` (installed
    by `pnpm install`'s prepare, or `pnpm hooks`) runs `scripts/size/guard.mjs` — the frozen
    packages built, then frozen.mjs reading frozen.json, about 3 s — and refuses the push when one
    grew (checked with a baseline lowered by 1 B); on main, branch.yml no longer cancels a run.
    Both read frozen.json.
  - **CSRF on server forms (owner's item 3; 1ac0229, bf9bae3).** `Origin: null` or none from
    another site was accepted. Now `Sec-Fetch-Site`, when the browser sends it, decides:
    `same-origin` only (a page's own post under `Referrer-Policy: no-referrer` says `Origin:
    null` and `same-origin`). Without it (Safari before 16.4, a client that is not a browser) the
    Origin, else the Referer's origin, must be the app's; `null`, or neither header, is refused.
    13 cases, the owner's four among them; @qatjs/server 7,966 B, 0 B added.
  - **Secret arrays (owner's item 4; 03c7470).** Measured trap by trap on the proxy: `map`,
    `filter` and `forEach` ask `has` for each index, then `get`; spread, for-of, `Array.from` and
    destructuring go through `get` and the iterator alone; `JSON.stringify` and an object spread
    reach the wrapper's own keys. No remedy of 0 net bytes was found. The `has` trap is the
    remedy: @qatjs/core/secret 198 → 211 B, its limit 200 → 211 B — **a security exception, byte
    debt of 13 B: the first 13 B Part A's compress work frees repay it before any other use.**
    Each of the eight operations is tested at run time and refused at the sink by the compiler
    (QX-SECRET-TO-SERVER). Not done, the owner's to decide: making every element read through
    `get` a secret at run time too (the second line of defense; the compiler is the first) costs
    +43 B (241 B).
  - **Head (owner's item 5):** two canonical links with different `href`s are both kept: stated in
    docs/head.md, carried over after 1.0 (an authoring error, low impact).
  - **CI red on main (owner's item 1).** The full matrix had failed since 2026-11-01. Triaged on
    the branch `ci-triage` (runs 42376136803, 42403143694, 42404366095); the table is
    `reports/14-d/5-ci-triage.md`. In short:
    - real regressions, each with its first bad commit: report-cases' Sentry attachment
      (47397c8, H1's opt-in; the example now opts in), docs_search's excerpt (57deb0e; the excerpt
      starts at the match), the shop's live hub on Node 22.12 (f39fe60: node:sqlite is unflagged
      from 22.13; the hubs keep values in memory without it), the admin e2e's `qatjs add` list
      (797c2fe; `form` added), and four of this phase's own (bd8cbe3's message template, 4b3f05e's
      test, 41caf77's surface entry, 03c7470's test typing);
    - environment: Windows paths (graph ids, Angular AOT's keys, auto modes' file keys, the
      explorer's own stack frames, URL pathnames as file paths, add and upgrade lists, tests'
      `relative()` keys and Unix `find`), TypeScript 7's numbered symbol names in signatures, the
      minimum Node's uncalibrated gates (calibrate.yml run 42377860741 recorded them), and a
      stale `packages/toolchain/docs` copy that hid the docs_search failure locally;
    - the Windows smoke's LSP step did not hang (it failed on two tests in 81 s); it now has an
      8-minute limit.
  - **Quick start Q1–Q15:** Q1 by the rename; Q3 by `qatjs init`'s packages (c320505) and
    QX-DEP-MISSING; Q2 by dev's start message; Q10, Q11 (4936ffe); Q12 (replay takes a JSON
    sequence); Q14 QX-I18N-UNTRANSLATED; Q5 by a getter message, read at each check, with no byte
    in the frozen @qatjs/form; Q4, Q6, Q7, Q8, Q9, Q13, Q15 in the docs.
  - **Recorded slips:** bf9bae3's message names the earlier seeds commit 9a2e0fd; it is 4b3f05e.
    Several commits went to main without the full suite (main's branch.yml runs no tests): the
    four "this phase's own" CI failures above. From now on the full suite and the typecheck run
    before a push that touches code.
  - **The owner's decisions on the triage report:**
    - **Secret arrays +43 B: declined; measured first.** In the corpus (111 flows) 6 iterate a
      secret array, and all 6 reach a sink the compiler sees; 6 reach a sink it cannot see, and
      none of those iterates first; the three migrated apps hold no secret: zero flows. So the
      boundary is written in docs/threat-model.md (element secrecy after a spread is enforced at
      compile time; a sink the compiler cannot see is out of scope), and the warning the owner
      asked for is the existing QX-SECRET-ESCAPES-UNCHECKED (one name for one concept), extended
      (e68f709) to the calls it missed for any secret: a function from a module `import()` loads,
      a global's value held in a variable, a function passed in. 5 flows and 2 clean cases added.
    - **Q15** (aria-label, placeholder, alt not checked by QX-I18N-BARE-TEXT): a documented
      limitation, carried over to Part E's accessibility work, target Phase 15.
    - **Head canonical:** carried over after 1.0 (above).
  - **For the owner (open):** QX-I18N-UNTRANSLATED meets D252: the templates' `az` catalogs are
    every value TODO (the owner's choice then), so a new template app now reports one warning per
    key (69, 43, 15). The templates' test expects exactly those (ef6958c). Translated catalogs are
    ready to replace them if the owner prefers a template that checks clean.
  - **CI, the later layers** (runs 42404366095, 42406260689; reports/14-d/5-ci-triage.md): golden's
    graph keys on Windows, upgrade's reach, three tests' Windows paths; examples/admin's server
    killed by `database is locked` in the SQLite adapter's poll (46311ec, real since f39fe60);
    vault/sync's tests leaking a reconnecting document into the next test (8e48032); `qatjs test`
    importing by a raw Windows path, so its catalogs were none (fac8ee4).
  - **The merge gate's list** (owner): no test skipped, marked platform-only or retried, and no test
    timeout raised. One cleanup uses Node's own `rmSync` retry on Windows (devtools-build's
    `afterAll`, EPERM/EBUSY while a just-closed process holds a handle). Two Windows timings were
    seen once and left unchanged (the CRDT merge at 57 ms against 50; `dev --https` at 5 s);
    either failing in the gate run is carried over to Part E, Windows named.
  - **Next:** main green on ubuntu and windows (the triage branch merged once its run passes),
    then the owner's "start" for Part A.
- **D325 (2026-11-13) — A code review of the packages on the owner's request: what it found and fixed, what waits for the owner.**
  - **Method.** The sources of the core, router, load, store, form, the server's node adapter,
    handler, document, live and form, the sync relay, the dev and preview servers and the small
    packages were read; each suspicion was reproduced by a test before its fix, and each fix has a
    test. The compiler was probed with snippets, not read. Not read: the rest of the toolchain,
    qat/ui, the vault's cryptography (the external audit's), the devtools, the language tools.
  - **Fixed, each with its test:**
    - **`qatjs dev`** served any file of the machine: `/@deps/..%2F..%2F…` and `/@modules/<pkg>/..%2F…`
      left their folders, and the answers allow every origin, so any page open in the developer's
      browser could read it. A malformed %-escape (`/%E0%A4%A`) ended the dev server (and
      `qatjs preview`): it is a 400; a request that throws is a 500.
    - **`@qatjs/server/node`**: `serveStatic` excluded `/server/` by the request's spelling, so
      `//server/entry.mjs`, `/%2Fserver/…` and `/x%2F..%2Fserver/…` served the server bundle. The
      exclusion goes by the file. `listen()` read a request body without a limit and waited
      forever on a request cut short: 10 MiB (`{ maxBody }`), 413.
    - **The compiler**: an assignment to state used as a value was `undefined` (`a = b = 0` made
      `a` undefined; `if ((x = x - 1) > 0)` was always false). It is the state after the write,
      read untracked. Left as it was, on purpose: what a function hands back — an arrow's whole
      body, a `return`'s argument — the handler idiom, and `.tsx` compiles alike.
    - **Core**: a `{for}` row that throws left holes in the list, and every later update threw;
      `key in x` on deep state missed a key added or deleted with the value `undefined`; a deep Map
      or Set yielded a copy of a value that is an array (a write to it was lost, `has()` missed
      it); a Portal left in its target what its content became after mount; a custom element
      removed and put back lost its children and slots.
    - **`@qatjs/load`**: a retry that waits ran after its load was disposed or superseded.
    - **`@qatjs/form`**: an invalid field that left the page kept the form invalid; submit did nothing.
    - **`@qatjs/store`**: a saved state that does not parse threw at the store's creation.
    - **`@qatjs/server`**: a `$` in `<Head>` was a replacement pattern (`$$100` → `$100`, `$'` put
      the rest of the page in the title); the pages a `'static'` route with params renders on
      request are kept up to 10,000; the server router took a malformed %-escape as a 500 and a
      path's `.` as any character; a closed live session was retried without end.
    - **`@qatjs/sync-server`**: a store whose load rejects was an unhandled rejection (it ends a
      Node process) and the room stayed broken: its clients are closed with 1011, the next one
      loads it again. A message is 8 MB at most.
    - **`@qatjs/policy`**: on a server, `can()` outside the owner tree used the last resolver
      provided — another request's. There it says no.
  - **Sizes.** No frozen package grew; each fix was paid for in its package: core 4131 → 4128 B,
    the qat package 6486 → 6482, load 1369 → 1367, form 1201 → 1194, server 7966 → 7955, store
    588 (frozen.json lowered).
  - **The owner's decisions (2026-11-13):** the router's four fixes and i18n's guard go in, their
    sizes raised for them — `@qatjs/router` 2871 → 2909 B (its limit and frozen size 2909),
    `qat/i18n` 600 → 601 B. The two entries below are closed by it; the race in `setLocale` is
    reproduced by a test (`packages/qat/test/i18n-race.test.ts`).
  - **For the owner (as reported, before the decisions above):**
    - **The router's four fixes are not on main** (branch `fix/router-review`): `query().set`
      inside an effect loops; a layout that stays loses its data when the page below fails into
      its catch; a malformed %-escape throws instead of the `*` route; a path's `.` matches any
      character. Together +38 B on 2871 (and over the 2,900 B limit). No saving was found in the
      package; D188 says stop and report.
    - **`qat/i18n`** (600/600 B): two `setLocale` calls close together — the older request
      finishing last puts its language's messages over the current one's. The guard is +2 B.
    - Not changed, by reading: a keyed load's cache entry is never released; a sync room is never
      unloaded from the relay's memory; an effect that writes what it reads runs without end (no
      guard in dev).
    - Tests on this machine (Node 24.22.2): `bridge-react` and `bridge-angular`'s
      `island.test.ts` do not load ("Could not resolve @qatjs/core", Vite's optional-peer stub;
      CI's last run passed them); the vault's "a server render reads nothing" fails in the full
      suite and passes alone.
- **D326 (2026-11-13) — After the review: the owner's decisions, what followed from them, and how sizes are measured.**
  - **A frozen package may grow for a bug fix, recorded** (owner: the byte budget must not keep a
    fix out). `node scripts/size/frozen.mjs --raise "<name>" --reason "<the fix>"` raises one
    package's baseline to its size now and lists it under `raised` in frozen.json, with the
    reason and the date. It is for a fix with its test that could not be paid for in its package,
    never for a feature. Raised so far: `@qatjs/router` 2871 → 2909 B (D325's four fixes), the
    core 4128 → 4129 B, `@qatjs/load` 1367 → 1411 B; `qat/i18n`'s limit 600 → 601 B.
  - **`set()` returns the value** (core +1 B). D325 made the compiler write the value of an
    assignment where it is used, and left what a function hands back (`return (x = v)`,
    `() => (x = v)`) undefined. With `set` returning what it was given, an assignment to state is
    an expression everywhere, in `.qx` and in `.tsx` (`x.set(v)`) alike; the compiler's rewrite is
    removed. `defer()`'s collected writes return it too. `Signal['set']` is `(value: T) => T`.
  - **Dev: an effect that keeps writing what it reads** is stopped after a million runs in one
    flush, with an error that says so (it froze the page). `import.meta.env.DEV`: 0 B in a build.
  - **`@qatjs/load`**: a keyed entry no load uses leaves the cache after `stale` ms, five minutes
    when there is none (the timer is unref'd: a prerendering build is not held).
  - **`@qatjs/sync-server`**: a room nobody holds (no connection, no mirror) leaves memory once
    what it has is saved; the next client loads it from the store, under a new epoch, so it is
    sent the whole log as after a restart. `relay.rooms` counts the rooms held.
  - **The size measurement held the core twice.** `scripts/size/first-party.js` names the core's
    `dist/min` entries, and the router, load, form and federate it also names import
    `@qatjs/core`, which resolved to the readable `dist/`: a second, unminified copy of the
    reactive core in the measured bundle. `size.mjs` now resolves a first-party package imported
    by name to `dist/min`, what an app ships. **All first-party runtime packages together are
    13.36 kB, not 14.89** (limit 15 kB). No frozen package's own number moved.
  - **Lint:** in the toolchain's files that answer requests, a URL path is not an argument of
    `join()`/`resolve()`; it becomes a file through `fileOfURL`.
  - **The tests that failed on the review's machine** were not the product's:
    - the bridges' `island.test.ts`: vitest's on-disk cache held "@qatjs/core not found" from a
      run made before the first build (HANDOFF says what to do);
    - the vault's "a server render reads nothing": the test before it left `start()` running, and
      under load its fetch of the keys landed in this test's spy (it awaits `vault.ready()` now);
    - the vault's "the server holds ciphertext only": a recovery word drawn at random, `version`,
      is a field name of every record (the words are looked for among the values).
  - **Not done:** the router's and the core's sources are written for their size (comma
    expressions, `e.type > 'm'`); the review found most of its router defects in such lines. Making
    them plain and leaving the bytes to the minifier is a rewrite with its own measurements, for
    the owner to schedule.
- **D327 (2026-11-13) — What 1.0 promises: stable and experimental pieces; the dev server's doors; the compiler's walk.**
  - **Stability** (owner: the surface is wider than one maintainer can hold to a 1.0 promise).
    Stable: the core, the `.qx` language and its compiler, the router, load, store, form, head,
    and the `qatjs` command's init, dev, check, compress, preview and test. Experimental (works,
    tested, may change in a minor): render modes, federation and the bridges, collaboration, the
    vault until its audit, qat/ui, the devtools, migrate, policy, vitals, the adapters and the
    editor tools. docs/README.md says so; the upgrade ledger's promise is for the stable set.
  - **`qatjs dev` answered any site.** Its answers carried `access-control-allow-origin: *`
    (written for a federation remote loaded by its shell), and it served every file of the
    project, `.env` among them: a page open in the developer's browser read the project's secrets
    and sources from it. Now a dot file is never served (`.well-known` excepted), an answer is
    allowed across origins only to this machine's own pages (localhost, 127.0.0.1, [::1], or the
    host the request names), the HMR socket refuses another site's page, and `--count` takes its
    counters from this machine's pages only. (D325 closed `/@deps/..%2F`; this is the same door's
    other side.)
  - **The compiler's walk.** A settled tree is laid out flat (each node, its parent, where its
    subtree ends) and each node keeps its child list under a symbol: a pass is a loop. The repo's
    266 components compile in 230 ms where they took 265 (0.86 ms a file). The profile after it
    is flat — the transforms 19%, oxc's parse 19%, the printer 11%, control flow 8% — so the next
    gain is not a hot spot but fewer passes, which is the intermediate form below.
  - **An app written from the docs** (`packages/toolchain/test/tasks-app.test.ts`, its source in
    `test/fixtures/tasks-app`): a layout with route data, a persisted store, a keyed list filtered
    through `query()`, a form with a field that comes and goes, a route load that fails into its
    catch page — built by `qatjs compress` and used in Chrome, 8 steps. Writing it found two more:
    - `bind:value={q}` with `let q = query('show', 'all')` assigned the variable instead of
      writing the signal — the filter did nothing, and nothing said so. A `bind:` to a plain
      variable now reads and writes what it holds, a signal or a value;
    - D325's answer to a malformed %-escape, a 400, kept a single-page app's own `*` route from
      showing: `qatjs dev` and `qatjs preview` answer with the page.
    Every defect D325–D327 fixed in the router, the form, the compiler and the store is a step of
    this test, as a user meets it.
  - **Not done, and why:** an intermediate form between the tree and the printer (one path for
    `.qx` and `.tsx`, fewer passes, a compile with no module-level state) and a Rust port after
    it. Both are rewrites of 12,500 lines that 1,968 tests pin today; neither is a fix, and at
    0.86 ms a file neither is what a user waits for (`qatjs dev` starts in ~20 ms, `compress` on
    the shop takes 0.23 s). They are worth doing when a measured project is slow, with that
    project as the benchmark.
- **D328 (2026-11-13) — examples/market: a shop written on Qat to find what an app finds; what it found.**
  - **The app** (owner: write something big on it, with qat/ui and data). 240 products from a seed,
    an API in the page that answers late and can fail, and: a catalog whose search, category,
    brands, price range, stock, sale, sort and page are all in the URL (`query()`); products with
    variants, reviews loaded when their tab opens and related products; a persisted cart with
    coupons, as a page and as a side sheet; a three-step checkout behind a sign-in (`guard`), with
    fields that come and go and a backend that refuses a phone number or a line; orders with
    cancel and undo; an account; a wishlist; a dark theme. Twenty qat/ui components, added by
    `qatjs add`. The front page, the catalog and the product page are rendered on the server and
    resumed; the stores are made per app instance (`store.scoped`, provided by the frame), as
    QX-SERVER-GLOBAL asks. `packages/toolchain/test/market.test.ts` builds it, serves it from its
    own server entry and uses it in Chrome, from the catalog to a placed order.
  - **What it found, each fixed with its test:**
    - **The compiler:** `derived({ … })`, `watch({ … })` and `invariant({ … })` of an object
      literal were written as an arrow whose body is a block — no value with one property, a
      program that does not parse with two, reported as "not supported in .qx files" at 1:1.
    - **The compiler:** a write to a store's field in a handler written beside the JSX
      (`const open = () => (cart.open = true)`) assigned the store's own read-only field — a
      TypeError — where the same line inside the JSX wrote the value. A write through an imported
      name, or through a constant a call gave (`const { cart } = useStores()`), goes to its value
      wherever it is written. **Reads are as they were** (D307: a closure beside the JSX reads the
      signal, `cart.coupon()`): making them values too changed five qat/ui components' output
      against their `.tsx`, and is the owner's to decide.
    - **The compiler:** `ref(x)` of a plain name that may hold a signal (`query()`, an import) is
      the signal itself; it was an error, and inside JSX there was no way to pass one.
    - **`@qatjs/load`:** a keyed load resumed while its value was still streaming spent its
      resumed run on its *next* key: the catalog's second page fetched nothing and showed none.
    - **`@qatjs/resume`:** a branch of an element, a string and a component
      (`<span/> <Badge/>`) made the component's element again and threw NotFoundError: the string
      is made after the component, so the element behind the text that waits is claimed across
      it (+31 B, raised for the fix).
    - **The server router:** a load that failed into its catch page answered 500 whatever the
      error; it answers with the error's own status when it has one (a missing product: 404).
    - **qat/ui:** Checkbox, RadioGroup and Slider use `.ui-field-label`, which only the input
      family's stylesheet defined: added alone they had an unstyled label and failed
      `qatjs check`. The rule is the core's.
    - **`@qatjs/form`:** a `pattern` the browser cannot compile (it uses the `v` flag) is ignored
      by it — the field is valid whatever is typed. In dev it is said, with the field's name.
  - **Seen, not changed:**
    - `{if (routes.pending)}` is always true (a signal not called, a router is not a store):
      nothing says so.
    - a server build ships the whole core to every route (+4.2 kB on the shop's pages): compress
      says so in its report.
    - the server answers 200 for a path of a client-rendered `*` route.
- **D329 (2026-11-13) — A function beside the JSX reads as one inside it (the owner's decision; D307's "a closure as written" is replaced).**
  - **The rule.** In a function written in a component's body, a name that may be a signal or a
    store — imported, or a constant a call gave (`const { cart } = useStores()`,
    `const q = query('q', '')`) — is read as its value (`u(x)`), as inside the JSX; `x.set(v)`,
    `x.update(fn)`, a call `x()` and `ref(x)` are the signal. A plain `let` there is a variable,
    read as it is (so qat/ui's `.qx` and `.tsx` still compile alike: no component's output moved).
    Code that setup runs directly reads an import as written, as before.
  - **Why.** examples/market: a handler moved out of the JSX changed its meaning — `cart.open =
    true` threw, `cart.coupon?.label` read a signal's property, `set(sort, v)` passed a signal
    where the JSX passed a value. D328 fixed the writes; this is the reads.
  - **What it changed in the repo:** one line of examples/shop (`cart.items().map` in a handler →
    `cart.items.map`) and four of examples/market; `qatjs check` named each (TS2349: the type
    shadow follows the compiler). No other example read an import in a function beside the JSX.
  - **For an app:** a store's field or an imported signal called in a named handler
    (`cart.items()`, `count()`) is still right for a signal (`count()` is a call on it) and wrong
    for a store's field, which is now its value: `qatjs check` reports it.
- **D330 (2026-11-13) — One place where a request is read: `@qatjs/server/node`'s `pathOf`, `fileUnder`, `hidden`, `localOrigin`, `bodyOf`.**
  - **Why.** The static server, `listen`, `qatjs dev`, `qatjs preview` and the live/vault endpoints
    each decoded a URL, turned it into a file, read a body and set CORS in their own way, and each
    copy had its own hole (D325, D327): `//server/x`, `..%2F..%2F`, a malformed %-escape that ended
    the server, `.env` served, a body without a limit, `access-control-allow-origin: *`. A lint rule
    caught one shape of it.
  - **What.** `packages/server/src/safe.ts`: the path a URL names (never a throw), the file it may
    be under a folder (null outside, on POSIX and Windows), a dot path, the origin a development
    answer may go to, a body within a limit (10 MiB). The static server and `listen` use them;
    the toolchain's `paths.js` re-exports `inside` and `fileOfURL` from there (one implementation),
    and `dev.js`, `preview.js` and `live-server.js` read a request through them. The live and vault
    endpoints' bodies have the limit now too (a third copy had none), and `qatjs preview` answers a
    request it cannot handle with its status or a 500 instead of ending.
  - **Also:** the static server never serves a dot file of the folder it serves.
- **D331 (2026-11-13) — One route matcher, written plainly, for the browser's router and the server's.**
  - `packages/router/src/match.ts`: `flatten(table)` and `matchPath(routes, star, pathname)`. Both
    routers had the same forty lines, written for their size, and D325's two matching fixes were
    made in each. They import the one now.
  - **Size** (owner: write it plainly and leave the bytes to the minifier, a little growth is
    accepted): `@qatjs/router` 2909 → 2940 B, recorded under `raised` in frozen.json with its reason.
  - **Not rewritten:** the rest of the router (navigation, the commit's focus and scroll, the keep
    cache, link handling) is as it was. Its four defects were fixed in D325 and are held by tests
    and by two apps (tasks-app, market); rewriting 300 working lines for their style alone would
    risk more than it gives. The rule from here: a line that needs a comment to say what it does is
    written out when it is next touched.
- **D332 (2026-11-13) — What throws does not break what follows: the failure paths of each package, probed.**
  - **Method.** For the core, load, form, store and the router: what happens when something throws,
    is removed, is cancelled or comes back — a cleanup, a branch, a dynamic value, a list's source
    and key, an effect, a mount hook, a boundary's retry, a kept branch, a computed, a batch; a
    load that throws, is disposed or reloaded while pending, a key that changes back and forth; a
    form's handler, a field mounted again, a reset while submitting; a storage that refuses a
    write, an action that throws; a page module that does not import, a guard, a load or a setup
    that throws, a router disposed mid-navigation. Thirty cases; twenty-eight held.
  - **Fixed in the core (each with its test):**
    - **A cleanup that throws** skipped every cleanup registered before it and reached the write
      that disposed it — `n.set(1)` threw because a branch's `onCleanup` did. Each cleanup runs
      on its own; one that throws is reported (`onError`, the nearest `{try}`).
    - **A derived that threw was never computed again for its readers.** `derived(JSON.parse(text))`
      with text that does not parse, then text that does: what showed it stayed as it was. A
      reader is linked to a computed also when reading it throws, and a computed that threw (it
      holds itself as its value) passes a change of what it read on to its readers.
  - **Size:** the core 4129 → 4163 B, the qat package 6482 → 6514 B, raised for the two fixes and
    listed under `raised`; `@qatjs/core/events` over the core 400 → 401 B (its file unchanged).
  - **Seen, left:** a page whose setup throws leaves the old page under the new URL (the error is
    reported; `{try}` in a layout is the remedy); `mutate`'s rollback after a later `mutate` puts
    back the older value (`@qatjs/load/optimistic` is the tool for concurrent drafts).
- **D333 (2026-11-13) — Resume is tested in a real browser over generated shapes; a build that resumes makes its content in document order.**
  - **The test** (`packages/toolchain/test/resume-shapes.test.ts`). Eight parts a template is made
    of — an element, a text, a space, a dynamic value, a component, a branch, a branch with an
    else, a list — in every pair and triple, in four places (an element's children, a branch, a
    component's children, a list's row): 2,064 shapes, written into an app whose pages are rendered
    on the server, built by `qatjs compress`, served by its own entry and resumed in Chrome. Each
    shape's text and elements are checked after resume and after a state changes, and nothing may
    be logged as an error. happy-dom, where the resume tests ran, does not throw where Chrome
    does: D328's `NotFoundError` could not be reproduced there.
  - **What it found.** As first run, every shape in a branch or among a component's children that
    held a text or a value beside an element, a component or a block was wrong after resume:
    pieces out of order, an element lost (`{if (n)}txt<b>e</b><b>e</b>{/if}` showed one `<b>`).
    One cause: of several pieces of content, a string and a value were made when the array was
    flattened — after the elements, components and blocks around them — and the browser claims
    the server's nodes in the order it makes its own.
  - **The fix is the compiler's.** In a build that resumes, each string and value among several
    pieces of content is written `toNodes(…)` (exported from `@qatjs/core/dynamic`): made in its
    place. The server's build is compiled the same way, so both sides agree. Other builds are as
    they were.
  - **D328's patch in `@qatjs/resume` is removed** (claiming an element across a text that
    waits): it handled one of these shapes, and with the order right it is not needed. The resume
    package is back at 2,488 B and its raise is taken out of frozen.json. The qat package is
    6,514 → 6,517 B for the export.
- **D334 (2026-11-16) — The small defects left, and the resume test over a boundary, a Portal, a slot, a `<Head>` and islands.**
  - **Fixed, each with its test:**
    - `load.mutate`: a commit that fails put back what was there before it, erasing a later update;
      it puts back only what it showed.
    - A path that is no route's answered 200 when its `*` route is rendered in the browser: 404,
      with the page (`missing()` in `@qatjs/router/server`).
    - `{if (routes.pending)}` — a signal not called, always true — was TS2774 at a place the type
      shadow had no mapping for (the typed unwrap after the block's own `if (`), so it was reported
      nowhere. The unwrap's place is marked; any diagnostic that begins there is reported.
    - A page whose setup throws: the page before it stayed on the screen, dead, under the new
      URL. The navigation goes to the nearest catch page, as for a load that fails; with none,
      nothing is shown and the error is reported (router 2940 → 2996 B).
    - **A Portal in a page that resumes** (found by the test below): the server renders nothing
      for it, and in the browser its markers and elements were claimed from the next server nodes
      there were — its neighbours' — so its content stayed among them and the blocks beside it
      lost theirs. A build that resumes imports `<Portal>` from `@qatjs/resume`, which makes its
      content without claiming (resume 2488 → 2535 B).
  - **The resume test** now has 2,700 shapes on server-rendered pages and 400 more on pages
    rendered as islands: an error boundary and a Portal among the parts, a component's named slot
    among the places, a `<Head>` on every page (the title follows the state).
  - **Kept as it is, with its reason:**
    - Code that a component's setup runs directly reads an import as written
      (`session.user()`): there a value would be a snapshot, taken once — QX-SNAPSHOT is the
      warning for exactly that — and a call says it is read now. The type checker names a field
      used without its call.
    - A build that resumes ships nearly the whole core to each route (the shop: +4.2 kB a page):
      `@qatjs/resume` stands in for the DOM renderer and so keeps every unit of it. Trimming it
      needs the server's markup known at build time; not attempted.
- **D335 (2026-11-16) — Failure paths of the server, the relay, federation and qat/ui; the router written out; what was read.**
  - **Probed and held:** the server's render — a component or a child that throws (500; inside
    `{try}`, its catch), a load that rejects, throws at once or never settles (the page, with its
    error; the timeout), a value that cannot be serialized (500), `</script>` in data and markup
    in text (escaped), an effect, a mount hook and a derived that throw.
  - **Fixed, each with its test:**
    - `@qatjs/sync-server`: one peer whose socket could not be written to left the peers after
      it without the operation. It is closed; the others get what was said.
    - `@qatjs/federate`: a remote that did not answer kept the shell from starting, and one that
      answered with what is not a manifest ended its boot. Unavailable after 5 s (`timeout`), and
      for no `exposes` (1939 → 1988 B).
    - `@qatjs/server/federate`: a remote's server entry was fetched without a limit and imported
      whatever came back, an error page too. Ten seconds, and only an `ok` answer.
    - `qatjs compress --pwa`: the worker kept a load's response the server marked `no-store`.
      It does not; docs/compress.md says to delete `qat-data` on sign-out (the cache is the
      profile's, not a user's).
    - qat/ui `toast()`: a toast pushed out of the three that show stayed in the list and came
      back once the newer ones had gone, with its whole time again. It is dropped, unless it
      still waits for its update.
  - **The router**, the owner's decision: its history, the focus after a page and its link
    handlers are written out — `FIRST`, `PUSH`, `REPLACE` for the modes, a click and a hover each
    its own handler, `shown()` for what follows a page (2996 → 3023 B).
  - **Read in this pass:** `@qatjs/server/federate`, the worker `qatjs compress --pwa` writes,
    `secure.js` (SRI, CSP), qat/ui's toast. **Not read:** `migrate*.js` (3,300 lines), the rest of
    `compress.js` and the bundle plan, the devtools and its panel, the language tools, the
    compiler's passes line by line, the other qat/ui components, the vault's cryptography.
  - **The packages (a proposal, nothing moved).** Thirty-six in one repository, one version:
    - *the framework* — core, compiler, router, load, store, form, head, toolchain, create-qatjs:
      what 1.0 promises;
    - *rendering on a server* — server, resume: with the framework, experimental until an app
      of the owner's runs on it;
    - *its own repository each, released on its own* — vault with sync-server and sync-yjs
      (cryptography and a relay: their audit and their pace); the bridges and federate (they
      follow React's, Vue's and Angular's releases); ui (a design system: copied in, versioned by
      its components); devtools with its panel, the editor, lint and format plugins;
    - *adapters, kept small or dropped* — tanstack-query, report-sentry, report-otel, vitals,
      policy, stack.
    Splitting costs the one-version rule (`fixed` in .changeset) and the layer lint across
    repositories; it buys a 1.0 that nine packages can keep. The owner decides.

- **D336 (2026-11-16) — The record is split: `DECISIONS.md` is the index, `decisions/` holds the
  entries, one file per phase.** One file had grown to 608 kB and 7,900 lines: no editor's search
  was quick in it, no agent could read it whole, and a diff of it was unreadable on the web.
  - **By phase, not by a topic assigned afterwards.** A split by topic was tried first, by the words
    of each title: it put "Async setup is a runtime error" under sync and "Core ≤ 4.15 kB" under the
    vault. An entry's topic is a judgement, and half of the entries (a phase's close, an owner's
    review) cover several. A phase is a topic already — the runtime, the compiler, the server,
    qat/ui — and which phase an entry was made in is a fact. So: fourteen files, `01-runtime` to
    `14-verification-reviews`, each the entries of its phase as they were written, in their order.
  - **Nothing was rewritten.** The 379 entries (345 `D`, Phase 1's 24, the fix prompt's ten) are in
    the files byte for byte, under the headings they had; the phases after 8, which had no heading of
    their own, got one.
  - **`DECISIONS.md` stays the name everything cites.** "DECISIONS.md D171" in a doc, a comment or a
    test name means: find D171 in the index, read it in the file the index names. No citation was
    changed.
  - **A new decision** takes the next number, goes at the end of the last file (a new file when a
    phase opens) and gets its line in the index. HANDOFF.md and CONTRIBUTING.md say so.

- **D337 (2026-11-16) — The examples' Playwright suites, run after the review's changes: what they
  found.** Twelve runs (the shop built, server-rendered, as islands and in `qatjs dev`; admin, ssr,
  router-cases, everything, sync, vault-notes, federation, ui-gallery): 321 tests. Two failed for
  a reason in the product, one for a reason on the machine.
  - **`qatjs dev` no longer served `/.qat/graph.json`** — the rule of D327 that no dot file is
    served took the server's own output with it: the devtools' graph and `explain()`'s ids had
    nothing to read. `.qat/` is served again, and what follows the folder's name is checked as any
    path is: the test written for it found that `/.qat/..%2F.env` answered with the `.env`.
  - **The page being shown was prefetched again after the click that led to it.** Chrome says
    `mouseover` again once a view transition ends, the pointer still on the link; the navigation
    had used up the prefetch, so the router made another: the page's loads ran twice (on a
    server-rendered route, a second delta request). A hover over the link to the page being shown
    prefetches nothing. `@qatjs/router` 3,023 → 3,030 B, raised for the fix (D326).
  - **examples/admin did not build**: its `src/ui` (git-ignored, copied by `qatjs add`) was from
    before the page used `Form`. `npm run ui` first — the example's `build` script does; its
    Playwright config does not. Left as it is: the suite is run through the script in CI.
  - All twelve pass after it.

- **D338 (2026-11-16) — A link to no route is said plainly in `qatjs check`.** TypeScript's
  message for `<a href="/cataloge">` is the type of a link: every route, each again with a query
  and with a fragment — on examples/market, ten routes, 480 characters cut short with "... 20 more
  ...", and the fact itself (this is not a route) nowhere in it. `@qatjs/language`'s `plain()`
  (`src/plain.ts`) gives it as `"/cataloge" is not a route of this app. The nearest is /catalog.
  (routes.d.ts lists them; an external link starts with its scheme: https://…)`: the nearest from
  TypeScript's own "Did you mean" when it has one, else by edit distance over the routes the
  message lists, a parameter matching anything.
  - The code stays TypeScript's (`TS2322`, `TS2820`): what reads `check --json` matches on codes,
    and the message of a code is not part of the compatibility promise (D189).
  - Both checkers go through it (TypeScript 6 in process, TypeScript 7 native).
  - **Not done: the editor.** There the message is the TypeScript service's own, through Volar; it
    is not rewritten. Open.

- **D339 (2026-11-16) — A build that resumes is trimmed like any other: the `dom` renderer used
  directly keeps its methods' units, not the whole core.** The trimmer's rule for `dom` was "the
  reader cannot follow this: everything" (D170). `@qatjs/resume` makes its claim renderer from it
  (`{ ...dom, template, text, … }`), so every server-rendered app shipped the full core whatever it
  used: examples/ssr's `core.json` listed `removed: []`, with `{for}`'s index, transitions, the
  boundary and `keep` each kept "because the `dom` renderer is used directly".
  - **What a method of the renderer can reach is known**: the catalogue (`units.json`) now has
    `renderer`, method → unit, for the seven a flag can remove (`setAttribute`: `attr`, `listen`:
    `events.direct`, `template`: `svg`, …). `dom.setStyle(…)` keeps `style`; `dom.insert(…)` nothing;
    `dom` as a value (an argument, `dom[name]`) keeps those seven units — what could be called
    through it; a renderer made from it, `{ ...dom, … }`, keeps none (a method a flag removed is
    not in the copy either, and what calls it is that flag's unit). The first version counted the
    spread as a value: every remote that resumes then declared all delegated events to its shell,
    and the federation suite's "an event the shell's table lacks is refused" no longer was. No method reaches `{for}`'s reconciliation, a transition or a boundary: those
    are kept by what uses them, as in a client build. A test holds the map to `renderer.ts`.
  - **Measured:** examples/ssr, core 4.09 → 3.73 kB; eleven units
    removed where none was. examples/market is unchanged — it uses every unit.
  - **What this does not change, and why it stays.** A page that resumes ships the reactive core
    (≈ 3.8 kB) and `@qatjs/resume` (≈ 2.5 kB) to run its effects; that is the cost of resuming
    instead of rebuilding, and it is per app, not per page. A page with nothing to run in the
    browser is `mode: 'island'` or a static page, which ship neither — `QX-SERVER-INTERACTIVE`
    says so route by route (the market's three server routes get it for `<Toaster>` and avatars).
    The "+4.2 kB a page" of the review was this, said loosely.

- **D340 (2026-11-16) — A guard and a route load are given the request on the server.**
  examples/market's cart, wishlist, sign-in, checkout, orders and account became server-rendered
  routes (they were the browser's), to find what a whole shop on the server finds. The first thing:
  **a guarded route could not be rendered for someone signed in.** A guard was called with nothing,
  `@qatjs/server`'s `request()` is the render pass's (a guard runs before it), and a route's load
  got `params`, `query`, `signal`, `parent`. So `guard(signedIn, page(…, { mode: 'server' }))`
  said no on the server whoever asked: a signed-in visitor who reloaded `/orders` was sent to the
  login page.
  - `guard(check, …)` calls `check(to)`: `to.path`, `to.params`, `to.url` — in the browser too —
    and on the server `to.request`. A route's `load` is given `request` there as well.
    `resolve(routes, url, signal, missing, request)` carries it; the handler, the delta response
    and a federation fragment pass the request they answer.
  - **The session itself is the app's.** The market keeps a `market-in` cookie beside its
    localStorage session (an effect in the frame), and its guard reads `document.cookie` or the
    request's `cookie` header. That cookie says who to render for, not who may read what: the data
    is the browser's there. An app with a real backend checks its own session in the load.
  - Sizes: `@qatjs/router` 3,030 → 3,029 B (the browser's side passes `to`, which it had);
    `@qatjs/server` +5 B, `/delta` +3 B, server-only, raised for the fix (D326). The upgrade ledger
    has `guard-request` (an addition: a check that takes no argument works as before).
  - `mode: 'auto'` still picks `'client'` behind a guard (D290): rendering a guarded page on the
    server is a choice the app makes by naming the mode, with a guard that can answer there.

- **D341 (2026-11-16) — What the browser knows and the server does not: resume where the two
  disagree, and a delta navigation's rows.** The market's cart is in localStorage: the server
  renders the empty cart, the browser resumes with three lines. The claim test of D333 rendered the
  same value on both sides; it now also runs every pair of parts where the browser starts from
  another value (`n = 2`, the server's page shows 1), each run as a whole arm of a branch the two
  sides disagree on (the arm the browser takes and the server did not render; the arm the server
  rendered and the browser does not take), alone, in a component's children, beside elements and
  under an element — and every server-rendered page a second time, reached by a delta navigation.
  About 5,400 shapes on 71 pages. Four defects, each in `@qatjs/resume`:
  - **A branch that is not the server's, given to a component as its children, showed nothing.**
    `<Box>{if (cart.lines.length)}…{else}…{/if}</Box>`: the branch claims its markers, makes its
    own content between them, and the component's element then clears itself before taking its one
    child — which doomed what had just been made; the range came back, its claimed nodes with it,
    the new ones not. A node made for a claimed range (`q`) comes back with it.
  - **A component in the browser's arm took the server's node of the other arm and stayed
    outside its parent.** `{if (full)}<div><Summary/></div>{else}<Summary/>{/if}`: the new `<div>`
    is the browser's, the `<section>` inside it was claimed from the server's arm — same component,
    same tag — and a claimed node "stays where it is": beside the div, not in it (the checkout's
    form appeared above its own stepper, and the next insert threw `NotFoundError`). A claimed node
    put under another parent than its own is moved there.
  - **After a delta navigation, qat/ui's Breadcrumb was out of order**, its chevron outside its
    item — on every page with one, the same value on both sides. In a delta's pass a claimed
    element's frame ended in a stop (D186: content made in it must not claim past it), and stayed
    open until the element was inserted; a row of several nodes makes its element, then its
    branch, then is inserted: the branch asked for its markers behind the stop, got the row's own
    marker, and every row after it was one off. The stop is a claimed range's only. What it
    guarded against for an element — content claiming a node of the element's siblings — now ends
    right by the rule above: the node is moved to where it is put, and what it was taken from is
    made anew.
  - **And what was in the node it took.** The checkout's `<Field>` took the server's empty state
    (`<div>`, matched by tag: a class is the binding's) and was moved into the form — with the
    empty state's title still in it. When a claimed node is moved, what its frames left unclaimed
    goes: the other arm's content, which nothing here will make.
  - Sizes, raised for the fixes (D326): `@qatjs/resume` 2,535 → 2,647 B, with `/later` 3,081 →
    3,192, with `/delta` 3,074 → 3,193, `/element` 2,534 → 2,645. Server-rendered routes only.
  - The market, all of it rendered by the server: 26 steps in Chrome (a cart added, the pages
    reloaded, sign-in, checkout, sign-out) without an error; before, the checkout threw and showed
    its empty state and its form at once.

- **D342 (2026-11-16) — After the reviews: the whole gate, the examples' suites, the harness against
  Solid, and the "4 kB" of the spec.** Run once, at the end, at `a751f0e4`.
  - **The gate:** `pnpm build && pnpm typecheck && pnpm lint && pnpm size && pnpm test` — all pass;
    280 test files, 6,054 tests, one skipped.
  - **The examples' Playwright suites:** twelve runs, all pass (shop built, server-rendered, as
    islands, in `qatjs dev`; admin; ssr; router-cases; everything; sync; vault-notes; federation;
    ui-gallery).
  - **The in-repo harness against Solid** (`results/review-2026-11-16.txt`), on a machine in use
    — the owner's browser and editor running, load average 3.4–4.0 — so not a gated number:
    - the raw API: every row within budget at 15 runs (time 0.94–1.04× Solid, memory 0.99–1.07×);
    - the `.qx` build: within budget but rows 03, 04 and 08 at 15 runs (1.09, 1.48, 1.05);
      at 30 runs 04 and 08 are 1.02 and 1.02; 03 was 1.11 once and 1.01 the next time. Row 03's
      spread is ±1 ms on 7 (its README: closed as noise at 30 runs), row 04 is half a millisecond.
    - The one change of the reviews on a hot path is `readNode`'s `try … finally` (D332). A variant
      that takes the `try` only for a computed was built and measured beside it, row 03, 30 runs:
      1.00 / 1.03 against the current 0.99 / 1.01. No difference; the code stays (the variant is
      8 B larger).
    - **Not run:** the official js-framework-benchmark runner (`benchmarks/official`) and the other
      timed gates. They are the idle window's (D155), and this was not one.
  - **"4 kB".** The owner's prompts (`CLAUDE.md` §3 and §10, `qat-main-prompt.md`) say the core is
    ≤ 4 kB; the budget has been 4.1 kB since D3, 4.15 since D58, and the core is 4,163 B, frozen
    (D326). Those files are the owner's and were not edited. What the repository itself says is
    the measured number: docs/why.md's table, and docs/runtime.md, which said "≤ 4.1 kB" and now
    says 4,163 B. No other document outside the prompts claims 4 kB.

- **D343 (2026-11-17) — What was not read, read; what was not probed, probed; resume over kept
  routes and federation fragments.** The four items D342 left. Each finding below has its test,
  written first and seen to fail.
  - **`@qatjs/vault` (read whole: `index`, `setup`, `escrow`, `sync`, `words`, the server's
    `vault.ts`).** The cryptography is WebCrypto's throughout and used as its documents say: a
    fresh 96-bit nonce per seal, the store's id and the version as additional data, keys
    non-extractable, the root's bytes zeroed after their two uses. Nothing to change there — and
    this is a reading, not the audit (D319). What was wrong is around it:
    - *A save that failed stopped every save after it.* `chain = chain.then(…)`: one rejection —
      a full disk, IndexedDB gone — and each later `.then` was skipped, without a word. The store
      looked as if it worked and kept nothing. Reported to `onError`, and made again with the next
      write. The same chain was the sealed socket's send queue, its receive queue (one frame that
      was not JSON, and no frame after it was read) and the sync log's writer: all three go on.
    - *`vault.create()` where a vault exists wrote over it*: new keys, saved here and on the
      server at the next version — the old vault's data could not be opened again, not with its
      passkey, not with its recovery code. It throws now (`code: 'exists'`). A `replace` option was
      tried and taken out: the server still holds the old ciphertext under higher versions, and a
      client that writes over what it cannot open is what a hostile server would ask for. Starting
      over is the operator's.
    - *A create the user cancelled left half a vault in memory*: `unlock()` then said "wrong key"
      where there was no vault.
    - *`session: 0` ("until the tab closes") did not survive a reload* — nothing was kept to
      restore — *and a timed session that ran out stayed in IndexedDB*: the root, non-extractable,
      but there. Kept for the tab; deleted when it no longer holds.
    - *The server:* a malformed `%` in a record's id threw; the per-record lock map kept an entry
      for every record ever written.
    - `@qatjs/core/sync`: a kept log that does not parse (cut short, another program's) threw
      when the document was made; it starts as on a new device.
  - **qat/ui's overlays and grid when what they are given fails or is late** (`failure.test.ts`,
    both surfaces):
    - `<Menu>`: an item whose `onSelect` threw left the menu open, the focus in it.
    - `<Combobox>`: options that arrive after the value (a load) left the field showing the id —
      and searching the options for it, so the list was empty; a value taken away from outside (a
      form reset) left the old label. The field follows its value's label unless the user has
      typed. A row that is gone when the click lands threw.
    - `<DataGrid>`: the rows filtered while a later row had the focus — Enter or Space called the
      app's `rowKey(undefined)`.
    - `<FileUpload>`: an `add` handler that threw left the file in the field: choosing it again
      changed nothing.
    - `<Dialog>`/`<Confirm>` with a handler that throws, and a grid cell whose renderer throws,
      were right already (closed; the cell empty, reported, the rest drawn).
  - **`qatjs compress` (read: the page it writes).** A stylesheet inlined into the page went in by
    `String.replace` with a string: a `$&` or a `` $` `` in a `content:` was a replacement pattern,
    and the page's own HTML — its `<script>` tag — landed inside the `<style>`. The same for a
    runtime variable's value in `#qat-env`, the federation boot's options and a plugin's tags.
    Functions, each (`page-text.test.ts`). The rest of `compress.js` — the incremental cache, the
    chunk plan, the report — was read for what it deletes and overwrites, not line by line.
  - **`qatjs migrate`** was run on React written seven ways, each result compiled and — the three
    that were wrong — run (`migrate-cases.test.ts`):
    - a setter given to a child, the state called `value`: `(value) => (value = value)`. Nothing
      was ever set, and it compiled.
    - a setter below an early return stayed `setOpen(…)`: a function that no longer exists (the
      statements above the early return were converted after the ones below it).
    - a fragment at the root gave two roots that touch: QX-ADJACENT-ROOTS.
    - a functional update's parameter was replaced by name: `(x) => x.filter((i) => i.x !== id)`
      became `i.items`.
    Known and left: a state's name reused by a callback's parameter (`items.map((sel) => …
    setSel(sel.id))`) assigns the parameter — the compiler refuses it (QX-DERIVED-ASSIGN), so it
    is seen. `migrate-config.js` and `migrate-map.js` were not read.
  - **The language server (read whole).** Hovering a class in `class="…"` put it into a `RegExp`
    with only its hyphens escaped: `w-[calc(100%-4px)]` threw and the hover failed.
  - **The devtools (the agent's and panel's reading of the app's state).** A state with no JSON
    — a cycle, a BigInt — threw in the snapshot: the Stores tab showed nothing. It is named
    there. A file that is not a snapshot, given to restore, is said. HTML built from data is
    escaped where it is built. `@qatjs/devtools`' replay and report, and the panel's views, were
    not read line by line.
  - **Resume over kept routes and federation fragments.** `resume-shapes.test.ts`: 248 more
    shapes on `keep: true` routes, the same value and another — resumed, used, left by a link,
    come back to: the same nodes, the state as it was left, and still working (89 pages now). A
    kept route gets no delta, as designed; the test says so. `fragment-shapes.test.ts`: a shell
    and a remote written by the test, each built by `qatjs federate` and served by `qatjs
    preview`; the shell mounts the remote's routes with `ssr: 'fragment'`, and 224 shapes are
    rendered by the remote's server, put into the shell's page and resumed with the remote's
    code — the same value on both sides, and another. Both found nothing.
  - **New apps for federation, sync and the vault: not written.** examples/federation, sync and
    vault-notes are those apps, and their suites pass (D342). What was added instead is above: a
    generated shell and remote, and the failure tests of the vault and its sealed sync.
  - Sizes: `@qatjs/vault` went 7 B over its 3 kB limit with the fixes; the limit is 3,010 B. The
    rest are within theirs.

- **D344 (2026-11-21) — The owner's "check everything": a new app run in Chromium, React written
  the usual ways migrated, the MCP server driven as a client would; what that found, fixed.** The
  gates were green before (30 packages built, typecheck, lint, 6,102 tests, sizes), and `qatjs
  check` said "0 errors, 0 warnings" of every case below. Each has its test
  (`compiler/test/corpus/markup.test.ts`, `toolchain/test/migrate-cases.test.ts`,
  `toolchain/test/mcp.test.ts`), and was seen again in Chromium, on `qatjs dev` and on the build.
  - **The compiler, markup as the browser reads it.**
    - *A `<select>`'s value was set before its options were there*: `bind:value` with options from
      a `{for}` showed the first option, the state another; with options from a load — later —
      too. A `<select>`'s `value`/`bind:value` is now emitted after its children, and, when they
      are not all markup, set again when they change (a `MutationObserver` in the compiled code,
      only there; none on the server). A literal `value="b"` on a `<select>` — no attribute in
      HTML — is the property.
    - *Markup HTML's parser moves* (`<div>` in `<p>`, `<a>` in `<a>`, `<button>` in `<button>`,
      `<tr>` directly in `<table>`, a cell outside a row, a heading in a heading, `<li>` in
      `<li>`) threw as the component was made — a blank page — or bound the wrong node:
      **`QX-HTML-NESTING`**, an error with the way to write it, en and az. Within one template
      only: a component's or a block's nodes are inserted, which nothing moves.
    - *A boolean on a state attribute said nothing*: `aria-expanded={open}` was `""` or absent,
      `draggable={true}` `""` (not draggable), `spellcheck={false}` absent (so: on). The ARIA
      attributes that take true/false and `draggable`, `spellcheck`, `contenteditable` write the
      word. A value that is plainly a string compiles as before: of 613 components in the
      repository one changed (examples/market's wishlist button, which had the defect), none of
      qat/ui's. An existing test that expected the absence is corrected.
    - *`<W />` with `W` a state, a derived or a prop was called once*: it is `<Dynamic
      component={W} />`. A `{for}`'s item stays a plain call (a keyed row is made for its item).
    - *`QX-CSS-UNUSED` with no selector*: a brace in a string (`content: "}{"`) opened a rule.
  - **Added, since their absence was the finding.**
    - *Props spread onto an element*, `<button {...rest}>` (was `QX-SPREAD-ELEMENT`, which is
      gone): **`@qatjs/core/spread`**, its own entry, 633 B (limit 650), a unit of its own in
      `units.json` (needs `attr`, `prop`, `events.direct`). Each key is the binding it would be
      written out; an attribute after the spread wins; the component is one that forwards events
      (no `QX-EVENT-UNDECLARED` at its users). Nothing in the core; no frozen package grew.
    - *`bind:` to a signal in a `const` or imported* (`const q = query('q', '')`): refused before,
      while the same line with `let` was taken.
  - **`qatjs migrate`.** A custom hook returning a tuple or an object — `useToggle` — was wrong
    three ways and counted automatic: the state returned as its first value (`[on(), toggle]`); a
    parameter with a default left a value where the caller passes an accessor; `setOn((v) => !v)`
    written `on.set(fn)` in plain JS, which stores the function. Now the hook returns its
    signals, the caller reads them (`returnShape`, per hook, in the project pass), the default is
    an accessor, the updater is `update`. A body's `const left = todos.filter(…).length` is a
    `derived` (React computes it at every render). `React.lazy` is an import and `<Suspense>` its
    children (`lazy` was left as it was: undefined). `dangerouslySetInnerHTML`'s reads are
    converted. The sample that said 93 % with these wrong says 96 %, right.
  - **`qatjs mcp`.** `null` on its input ended the server (a throw in a listener nothing catches);
    the client disconnecting ended it with exit code 13 and a warning on stderr, every time; a
    tool read any path it was given (`compile` of `../../etc/hosts`); `check` of a directory that
    is not there said "no diagnostics"; `compile`/`explain` without their file said `EISDIR`. All
    five fixed.
  - **Known and left, said in the docs.** A chain of `derived` values past about a thousand links
    deep exceeds the stack (docs/reactivity.md; iterative evaluation would cost the frozen core).
    An effect writing what it reads is stopped in `qatjs dev` only (as before). A route load that
    rejects with no `catch` page leaves the page where it was, the error on the console.
    `QX-CLASS-UNKNOWN` stays an error of `check` that `compress` does not stop for (docs/dev.md).
  - **Not this session's to fix:** nothing is on npm (`qatjs init`'s `npm install` cannot work
    yet); CI is stopped (`reports/14-d/needs-ci.md`); the timed gates and the official benchmark
    wait for the idle window.

- **D345 (2026-11-21) — The second pass, on the owner's word: "everything right; where bytes are
  needed, take them, and say how many".** The language server, the formatter, the linter and
  `qatjs migrate` again, each driven as its user drives it. Tests: `language/test/complete.test.ts`,
  `compiler/test/corpus/markup.test.ts`, `toolchain/test/migrate-cases.test.ts`,
  `prettier-plugin/test/format.test.ts`.
  - **The language server** (driven over LSP, also on half-written files: it answered every
    state and never died).
    - *It completed none of Qat's own syntax.* After `on:`, `|`, `bind:`, `{/` TypeScript offered
      its thousand globals; the names the shadow TSX uses (`__qx_u`, `__qx_ret`, …) led every
      list. `complete.ts`: events and gestures, modifiers, `bind:` targets, `transition:`, blocks
      as snippets with `{else}`/`{case}`/`{catch}` where they belong, the closing tag of the open
      block, the app's routes in `href`. TypeScript's list is left out where only Qat's can
      stand, kept beside it after `{` (`{i` may be `{if}` or `{items}`), and never shows the
      shadow's names.
    - *A block left open drew TypeScript's errors over a program that was not the file's.* Held
      back while a `QX-BLOCK-*` error stands.
  - **The compiler.**
    - *React's attribute names were markup nothing reads*: `strokeWidth="2"`, `ariaLabel`,
      `xlinkHref`, `defaultValue` compiled as written. `QX-REACT-ATTR` now names each with its
      fix-it (`react-names.ts`); `dangerouslySetInnerHTML` is said too. No component of the
      repository used one.
    - *`effect` and `watch` in a function named `use…`* are allowed (the component's, as in its
      body): a hook written beside its component did not compile. Elsewhere nested: refused, as
      before.
    - *An import under a name ending in `$` from `@qatjs/core` was dropped* (`signal as sig$`:
      `\b` after `$`), and the call threw.
    - `QAT_OXC_RAW=0` reads the parser's result as JSON. Observed once, for about two hours, on
      this machine with its swap full: a single `compile()` stood still for 25 to 1,000 s, a few
      times per thousand runs, with and without this session's changes; not reproduced in
      840,000 compiles afterwards. The parser's raw transfer reserves several GiB of address
      space per process — the suspect, not shown to be the cause. The switch is there to find out.
  - **The formatter** changed the text of a `<pre>` and of a `<textarea>` (`<pre>  a   b</pre>`
    → `<pre> a b</pre>`: another page). Kept as written. On all 558 `.qx` files of the repository
    the formatted file compiles to the same templates, and formats to itself.
  - **`qatjs migrate`, a second sample** (hooks beside the component, a context behind a hook,
    `usePrevious`, an index key, `forwardRef` + `useImperativeHandle`, prop-types): 86 % with
    three compile errors and four silent faults → 91 %, compiling, the rest said.
    - a `key={i}` became a key function naming an `i` it does not have (a ReferenceError);
    - `const useAuth = () => useContext(Auth)` was left React; its callers called the provided
      object as a signal;
    - `usePrevious` returned `undefined` for good;
    - hooks in a component's file did not compile (above), and in `.qx` their runtime calls
      are now imported under other names (`effect as qEffect`): there the bare words are macros;
    - `.qx`: `<Ctx.Provider>{children}</Ctx.Provider>` returned `{children}`, an object;
    - `useId`, `useImperativeHandle` → `expose`, `X.propTypes` and prop-types removed;
      `defaultProps`, `Children`, `cloneElement` said instead of left as if they worked.
  - **The linter** (`@qatjs/eslint-plugin`) is the compiler's `check()` behind a rule: read
    whole, nothing found; the new diagnostics and their fix-its reach it as they are.
  - **Bytes taken** (the owner: "say which grew, and by how much"):
    - `@qatjs/core`, the entry every component loads: 4,163 → **4,194 B (+31)**: an effect that
      writes what it reads is stopped after a million runs in a build too (it was `qatjs dev`
      only, and the user's page was the one that froze). The whole package: 6,517 → 6,548 B.
    - `@qatjs/core/spread` (D344): a new entry, 633 B, only where an element takes a spread.
    - examples/docs: the site's JavaScript limit 51,000 → 54,500 B. It measured 53,645 B before
      D344 (the reviews' fixes to qat/ui), 53.7 kB now.
    - examples/everything's first load: 41,968 B (it was 41,445 B on 2026-11-07, recorded
      limit 41,449): of the 523 B, 31 are this decision's; the rest came with D325–D343 and was
      not measured then.
    - Per use, in compiled output: a `<select>` with dynamic options ≈ +57 B; `aria-pressed={x}`
      and the like with a value that may be a boolean ≈ +60 B per module, once.
  - **Left, and why.** A chain of `derived` values past about a thousand deep still exceeds the
    stack: each is evaluated by the function that reads it, as in every signals library; a loop
    in one `derived` is the way. A route load that rejects with no `catch` page leaves the page
    where it was. `QX-CLASS-UNKNOWN` stays `check`'s error, not `compress`'s.

- **D346 (2026-11-21) — The owner's four items and `qatjs compress` built again and again.** Tests:
  `toolchain/test/compress-assets.test.ts`, `compiler/test/corpus/markup.test.ts`,
  `toolchain/test/migrate-cases.test.ts`, `router/test/router.test.ts`.
  - **`qatjs compress`** (one app built clean, from the cache, with and without source maps, with
    an image a module imports and its sheets show, under `--base`):
    - *A build without source maps after one with them gave a page the browser refused.* A chunk's
      name is the hash of its code without the map's comment, so both builds give one name and two
      contents; the integrity the page states was remembered by name. The script was blocked and
      the app did not start — and the cache kept it so until it was deleted. Remembered by name
      and size.
    - *From the cache, `--sourcemap` gave the compiled code as the source* of a component found
      by its text (the cache keeps no maps; only the find by digest compiled again for one).
    - *A `url()` relative to its file named nothing in the build*: a linked sheet's own
      (`url(./img/bg.png)` in `src/global.css`) and a component's `<style>`'s were written as
      they were into `assets/`. Emitted and named by their content, as an `@import`ed sheet's
      already were; in `qatjs dev` a component's is written from the root (`cssBase`).
    - *An image a module imports and a sheet shows was two files* under two hashes. One.
    - A command's own error (`qatjs preview: no dist/index.html — run qatjs compress first`) is
      its one sentence, not a stack (`QAT_DEBUG=1` shows it).
    - Checked and right: an incremental build after edits is byte for byte a clean one; JSON, a
      lazy import, `import.meta.env`, `--base` (the documented rule for links one writes oneself).
  - **A `<table>`'s rows get their `<tbody>` from the compiler** (D344 refused the markup): each
    run of `<tr>`s — elements and `{for}`/`{if}` blocks of them — between the table's own parts.
    The template is then what the browser makes of it, on the server's page too.
  - **`qatjs migrate`: class components and `defaultProps`** (`migrate-class.js`, a pass before
    the converter). A class is written as the function component it stands for — state as
    `useState`s, `componentDidMount`/`componentWillUnmount` as one effect, methods and arrow
    fields as functions, `createRef` and instance fields as refs, `this.props.x` as a prop of the
    pattern — and the converter meets React it knows. `X.defaultProps` and `static defaultProps`
    become the pattern's defaults, through `memo`/`forwardRef` too. Left a class, and said:
    `componentDidUpdate`, a context type, `setState` with a callback, `this` passed on, a name
    that would hide a state.
  - **The repository's components are formatted by its own formatter** (`pnpm format`,
    `format:check`; `scripts/format.mjs`): the examples, qat/ui (its `.tsx` twins through
    Prettier's TypeScript printer) and the templates — 264 files, 240 of them changed, no
    semicolons, single quotes, 120 columns. Every one compiles to what it did. What it moved:
    qat/ui's parity test compares tokens, not esbuild's lines; the words scanner reads a `say(`
    broken after its parenthesis; one more copied file differs from phase-9b's in the upgrade
    test. Not formatted, on purpose: the tests' fixtures and corpora, the benchmarks' sources.
  - **A load that fails where no `catch` page was given** (the owner, on the list of what was
    left): the navigation happens, the layouts stay, and the error's message stands in the page's
    place as `<p role="alert">`; the error is reported as before. D156 had left the user where
    they were. A guard that rejects still stops its navigation.
  - **Bytes:** `@qatjs/router` 3,029 → 3,100 B (+71, the default alert). examples/everything's
    first load is 42,038 B, the shop's 28,737 B.
  - **The compiler's intermediate form was not started.** It is the rewrite the reviews asked (HANDOFF's open issues)
    for: 12,700 lines whose passes splice the source. Done in one sitting it would trade known
    behaviour, held by 5,800 tests, for an unreviewed one. Its plan is in the report of this day:
    the lowering of `.qx` and `.tsx` to one tree of elements, bindings and blocks first, behind
    the corpus and the two parity suites, one pass at a time.

- **D347 (2026-11-21) — The compiler's intermediate form, begun: the template IR; and what was said
  untested, tested.** The owner asked for every part to stand at 99 or 100, the IR included.
  - **The template IR (stage 1).** A template was already made in two steps — the markup read
    into HTML, a tree of nodes and a queue; then code written — but the queue held closures: nothing
    could ask what a template does. Each operation is now data (`Op`: its kind, its node, the
    attribute, event or property, where it was written, whether it runs again, whether it waits
    for its element's children) with the code it becomes; `compile(…, { ir: true })` returns the
    templates so (`meta.ir`). The order of a `<select>`'s value — D344's second queue, threaded
    through `build` — is a rule over the operations (`after: 'children'`). `ir.test.ts` checks the
    markup rules on the operations, and that `.tsx` lowers to the same templates as `.qx`.
    **Gate:** `scripts/compiler/outputs.mjs` — every component of the repository (939 files) under
    five option sets, before and after: 0 of 4,695 outputs differ.
  - **Not yet, and what it is.** The operations still carry their code as a function; blocks,
    component calls and content (`childValue`, `componentCall`, `block`) are not operations yet;
    and the macros (`macros.ts`) still rewrite the source in place through the printer. Those are
    stages 2 (operations emitted from their data alone; blocks and calls in the IR) and 3 (the
    macros over a tree, the printer last). Each behind the same gate.
  - **A `{if}` clause that stood twice** in `boundary.ts` (esbuild said so while building the
    editor extension): the second — a block that is a component's whole result is its render —
    was never reached. One clause; no output of the repository changes.
  - **Tested, where D346's assessment said "not tried":**
    - *The editor, in a real VS Code* (`packages/vscode`, `pnpm e2e`, with `VSCODE_EXECUTABLE`):
      diagnostics, the grammar's scopes, class and token completion, hovers — and D345's
      completions: after `on:` the events and only them, none of the shadow's names. The run
      printed its result and passed whatever it was; it now fails on what must be there.
    - *HMR*, the shop's suite on `qatjs dev` (35 passed): a component's markup, its style, a store
      action, a renamed state, a syntax error and its fix, routes, a layout, ten swaps, a kept
      page, a page's signature.
  - **`proof.json`'s digests** were remembered by a chunk's name alone, like the page's integrity
    (D346): by name and size.

- **D348 (2026-11-21) — The budgets as measured; the template IR's operations emitted from their
  data; `qatjs compress` under a random walk; qat/ui's fields read.** The owner's three, in order.
  - **The spec's sizes are the measured ones** (the owner: "update the numbers"): in `CLAUDE.md` and
    `qat-main-prompt.md` the core is ≤ 4.2 kB (4,194 B), the router ≤ 3.1 kB (3,100 B), the
    first-party total ≤ 15 kB (13.67 kB). `ROADMAP.md` regenerated.
  - **The template IR, stage 2.** An operation no longer carries a function: `OpCode` says what it
    does — one of 22 forms (`event`, `bind`, `binder`, `attrWord`, `styleBind`, `insert`, …) with
    its operands (nodes of the source, names, constants) — and `emitOp` is the one place a
    template's operations become text. A binder's grouping (10a (d), 14 A) is `emitBinder`, over
    the same data. An `insert` says what stands there: an expression, a component by its name, a
    block by its kind. `meta.ir` survives JSON as it is (a test). Gate: 0 of 4,695 outputs differ.
    *Still to come (stage 3):* a block's and a component call's own code from data (`block`,
    `componentCall`, `childValue` write theirs directly), and the macros over a tree.
  - **`qatjs compress` under a random walk** (`compress-fuzz.test.ts`): one app edited, reverted,
    built with and without source maps, its `dist/` or its cache taken away, in an order a seed
    decides; after each of 16 builds the page asks for bytes that are there, everything it names
    is there, and `dist/` is byte for byte a clean build's. With D346's integrity fix taken out,
    11 of 20 seeds fail: it has teeth. With everything in, **3 of 20 failed: a new defect** —
    `core.json`'s places (which line uses a unit of the core) were taken from the compiled code
    when a module had been compiled in a build that skipped the scan and was scanned in a later
    one: the cache keeps no source map. A cached compile now brings its map when the scan asks
    (`mapLater`). Eighty seeds then passed; six are kept in the test.
  - **qat/ui, read.** Line by line: the date and time pickers, the calendar, the input family,
    the combobox, the colour and code fields, the sliders, and the shared core; the other
    components scanned for the same patterns (a prop copied into a state; timers and listeners
    and their cleanup — all cleaned up). Each of these was seen in Chromium on a page that bound
    the component, and has its test on both surfaces (`ui/test/outside.test.ts`):
    - *`<NumberField>`: 1.5 could not be typed.* "1." is no number yet, the field reads as empty,
      `null` went to the parent and came back as the field's value: cleared. The field is the
      user's while they type; a value from outside is written when it is another number.
    - *`<DatePicker>`, `<TimePicker>`, `<ColorField>`, `<OtpField>`: a value set or taken away by
      the parent was not shown* — a form reset left the old date, a wrong code its digits.
    - *Text that was no date (or colour) stayed over the next one*, with its error.
    - *`<DateRangePicker>`: the first day of a new range left the old end* — "10 – 5 Oct, −4 days"
      — and closing then left half a range in the button.
    - *A toast hovered and then focused* lost the time that had passed twice.
    - *A slider whose min is its max*, or with one tick: `NaN %`. Its thumbs' default names
      ("minimum", "maximum") were English on every page: words now.
    Not read line by line yet: the grid, table and virtual list, menu, dialog, disclosure, upload,
    command palette, list, week view, shell, vault, framework. Six components read gave nine
    defects; the rest will hold some.

- **D349 (2026-11-21) — qat/ui read to its end; the passes' diagnostics in the order of the source;
  the IR's third stage: content as data.** The owner: continue (the rest of qat/ui, then the IR).
  - **qat/ui, the second half read** — the checkbox and radio group, pagination, popover,
    disclosure (accordion, tree), upload, command palette, list, table, grid, week view, form,
    shell, vault, framework, and the small ones — each against its pattern. Every defect has its
    test on both surfaces (`ui/test/read.test.ts`: 20 tests, all 20 failing with the fixes taken
    out); the gallery's 105 browser tests pass on the dev server and on the build.
    - *`<Select>`: options that went while its list was open* — Enter threw on the missing row
      (`<Combobox>` had this guard since D343). The list closes, nothing is chosen.
    - *A shortcut was taken as typing.* Typeahead (`_core`) read every one-character key: with a
      Tree, a Menu or an open Select focused, Ctrl+R or ⌘R was an "r" — the focus jumped and
      the browser's own action was prevented. It takes the event now, and leaves Ctrl, ⌘ and Alt.
    - *`<Menu>`: the trigger's `aria-controls` named an id no element had; the focus started on
      the first item even when it was disabled* (Enter then did nothing).
    - *`<Tabs>`: a value taken away from outside left no tab selected* and no panel.
    - *`<Accordion>`: ↓, ↑, Home, End inside a panel went to a header* — out of a text field in
      the panel, with the key's own effect prevented.
    - *`<Disclosure>` could not be opened from outside*: `open` was read once. `bind:open` now.
    - *`<Inspector>`: a chosen row that was no longer a row left the list with no Tab stop.*
    - *`<VaultUnlock>` kept the passphrase in memory after the vault opened*, and showed the
      step it had opened from when the vault locked again.
    - *`<Field>` around a control with its own id*: the label was `for` an id nothing had, and
      the help and the error described nothing — a given control is now described by them,
      after what it said of itself.
    - *`<Combobox>`: closed over text that was no choice, the text stayed* as if chosen; and an
      emptied field kept its value — there was no way to choose nothing. Closing shows the
      chosen one again; an emptied field gives the value up (`update:value` with `undefined`).
    - *Eleven words were English on every page*: "{name} added / removed", "Select {name}",
      "Reorder {name}", "{label}: files", "done", an avatar's status and "{n} people", "and {n}
      more". Words now, with their Azerbaijani.
    Read and found right: checkbox, radio group, pagination, popover, dialog, listbox, upload's
    refusals, command palette, table, grid, week view, shell, toggle, segmented, stepper,
    banner, tooltip, progress, button, link.
  - **The passes' diagnostics come in the order of the source**: by where each starts, then
    where it ends, then its code and its words. Before, the order was the order the compiler's
    passes ran in — a fact about its inside, and one the IR's next stage would have changed.
    The scanner's and the parser's stay first, as found: there the cause (`{/if}` closes
    `{for}`) stands before what follows from it. 15 of 4,695 outputs differed, in that order
    alone (compared again with the order ignored: 0).
  - **The IR, stage 3: what stands in a content position is data.** A component's call (what
    is called, each prop and how it is given, its children, its slots), a block (its branches,
    or the branch its build-time tests chose; a `{for}`'s row; a `{try}`'s two contents), an
    expression (inserted once, or read again), text, an element: a `Value`, made from the
    source alone (`valueOf`, `componentValue`, `blockValue`) and written by one function
    (`emitValue`). The data names no variable and no import: those are made as the text is
    written, in the order it is written — which is why **0 of 4,695 outputs differ**.
    `meta.ir`'s inserts now say what stands there *and under it* (`ContentIR`: a component's
    props each with `how` — value, getter, event, bind, ref, spread; a block's branches; an
    element by its template's index). One defect fell out: a virtual `{for}`'s row was read
    twice, and each error in it was said twice.
    *What is not in the IR yet*: the macros (`state`, `derived`, `effect`… rewrite the source
    through the printer) — stage 4, and the last.

- **D350 (2026-11-21) — The IR's last stage: the macros as data. `qatjs migrate` on three real
  React apps, every output file compiled — and what that found in migrate and in the compiler.**
  The owner: continue (the IR's fourth stage, then migrate on real apps), then report.
  - **The IR, stage 4.** A macro's site is data — `MacroOp`: a declaration and the form it took
    (a state: a signal, a deep one, or a constant nobody writes; a derived: a computed, its body
    where its one reader stands, a chain in delta mode; a load, named or live; `emits`), a call
    (`effect`, `watch`, `mount`, `unmount`, `idle`, `provide`, `inject`, `untrack`, `batch`,
    `raw`, `ref`, `expose`, `emit`), each read and each write of a reactive name. The passes
    decide and say what is wrong; `emitMacro` is the one place a site becomes text, and makes
    the names and imports as it writes — **0 of 4,695 outputs differ**. With `ir`, `meta.macros`
    gives them (`MacroIR`: kind, name, form, line, column).
    *Not macros, and still written where they are decided*: types taken out, `t()` calls, form
    contracts, `invariant`, `static()`, events as signals, the dev build's wrappers — each
    already one function with one job.
  - **Migrate on three apps** (sources only, never run; each pinned to a commit):
    bulletproof-react `9506629` (116 files, 6,108 lines), jira_clone `26a9e77` (134, 6,977),
    tailwind-dashboard-template `173f641` (45, 5,742). Converted: 85 → 92 %, 65 → 77 %, 94 → 94 %.
    Compile errors in the output: 13 and 3 crashes → 1; 2 → 2; 4 → 1.
    *In migrate:*
    - `--audit` on a directory with no `package.json` ended in Node's stack: it reads the nearest
      one above, or says in a sentence that there is none. `eslint-plugin-react`,
      `@babel/preset-react` and the like were "keep via bridge-react: React components" — they
      are tools; webpack is replaced as vite is.
    - `forwardRef` whose ref is only handed on (`ref={ref}`, the shape of every shadcn-style
      component: 36 in one app) is converted: the ref's variable, and `mount(() =>
      expose(forwardedRef))`. An arrow that is its markup gets a body for the two lines.
    - A dropped parameter left its comma: `(props,\n ref,\n)` became `(props,\n ,\n)`.
    - `const propTypes = {…}` beside the component stayed when `X.propTypes = propTypes` went,
      reading a `PropTypes` nothing imports (175 in one app); `const defaultProps` likewise —
      its defaults now go into the props pattern, all of them or none.
    - A note carrying an original of several lines was a comment's first line and then code.
    - An object given to one of the app's own hooks was `() => { a, b: {…} }`, a block.
    - `<>{ok ? a : b}</>` as a component's result was `return {ok ? a : b}`.
    - A local migrate itself named `state`, a word of `.qx`.
    - `<Fragment>` and `<React.Fragment>` were not treated as `<>` is.
    *In the compiler — defects in hand-written `.qx` too:*
    - **An arrow component that is its expression, with `...rest` in its props.** `({ a, ...rest })
      => <ul {...rest} />` read a `rest` nothing declared (the prelude was replaced by the
      markup's own code); with parentheses around the markup, or a condition, the compiler ran
      until the stack ended. A replacement that prints its own node to wrap it cannot work, and
      one given to the same node later takes the wrapping away: the printer has `wrap()` now —
      code around a node, whatever it prints as.
    - **Among a component's roots, an expression and a comment had no place**: `<h1/> {count}`
      and `<h1/> {/* note */} <p/>` did not parse, though both stand among an element's
      children. After a root, `{expr}` is a root — read again when it changes — when another
      root or the closing parenthesis follows it; a comment between roots, in braces or not, is
      nothing. (Before the first root a brace is an object's: no place there, and none added.)
    - **`expose()` may stand in the component's `mount()`**: `mount(() => expose(el))` is how a
      component gives a parent's ref its element — there was no way to.
    *Seen and not done:* jira's styled interpolations that are values or declarations from its
    own helpers (198); `NavLink`'s active class (the router has nothing that says "this link is
    the current page" — a small router feature would convert 65 at once, and costs bytes in a
    frozen budget: the owner's call); `enum` in `.qx`; a fragment that begins with an
    expression.

- **D351 (2026-11-27) — The gates and every example suite run again; what was still unread, read;
  the editor's link message; D350's left items; examples/market on a static host and at the
  edge.** The owner's five items, in order; no speed was measured. Each defect below has its
  test, written first and seen to fail (where a fix and its test were written together, the
  failure was seen in a probe first: migrate's enum).
  - **The state before.** `pnpm build` (30 packages), typecheck, lint, sizes, 5,852 tests: green.
    The twelve example suites: eleven green, **examples/router-cases one red** — and the two
    devtools suites (the shop's, federation's), which are not among the twelve and had not been
    run since they last changed, one red each.
    - *A guard that rejects did not stop its navigation* (the product's): since D346 the error's
      message stood in the page's place under the guarded URL, while D346 itself and
      docs/router.md say the user stays where they were. The unit test said so in its title and
      looked at nothing after the guard. A navigation still at its guards is rethrown: reported,
      nothing committed. **`@qatjs/router` 3,100 → 3,114 B**, raised with its reason — the spec's
      "≤ 3.1 kB" row in `CLAUDE.md` is the owner's file and now 14 B behind.
    - *The two devtools suites' expectations were stale* (the tests'): the shop's pinned a line
      number the formatter moved (D346; it reads the line from the source now), federation's a
      package name from before the rename (`qat@` for `@qatjs/core@`). The panel was right.
  - **Read line by line, the list D343 left.**
    - *`migrate-config.js`.* A spread of what it cannot read (`...require('./webpack.common.js')`)
      was dropped without a word — and the config, "all mapped", deleted: a manual row now.
      `EnvironmentPlugin(['NODE_ENV', …])` renamed `NODE_ENV` to an empty `.env` line and
      rewrote every `process.env.NODE_ENV`; names given one by one were ignored; a default that
      is a number or `false` was lost. A Vite plugin's option that is a function went into
      `package.json` as its syntax tree, a RegExp as `{}`: manual. A CRA `tsconfig.json` with a
      URL in it lost its `baseUrl` (a `//` anywhere was a comment). A template with no `</body>`
      got no entry script; a title was neither text nor safe from `$&`. `inline-source-map` said
      it became a flag that nothing wrote. An alias to `../app-shared` passed as "under the
      project" (`startsWith`). A federation remote that is code (`promise new Promise(…)`) was
      written as a URL.
    - *`migrate.js`, `migrate-paths.js`* (met on the way): `tsconfig.json` was read by a pattern
      that took the `/**/` of `"src/**/*"` for a comment — the file migrate writes back had its
      globs cut, or was not read. One reader by characters, `jsonc.js`, for all three.
    - *`migrate-map.js`.* `--apply-map`'s "safe" changed what the app did: a leaf that is its
      markup (`({ user }) => <b>…</b>`) got the read inside its JSX; an origin rendering the child
      twice provided at one place; a default in a pattern along the way was lost (not safe now);
      a `key` stayed inside the provider (it moves to it); `useContext` with `import * as React`
      was read from nowhere.
    - *`qatjs compress`: the chunk plan* (`bundle/plan.js`). **Two packages that import each
      other made two chunks that import each other** (`pa` → `pb` → `pa/base.js`: a package's
      modules of one route set were joined whatever stood between them), and a chunk is
      evaluated whole: the built page threw where the modules, one by one, run — seen in Chrome.
      The units of such a ring are one chunk; the planner's own rule now holds for packages too.
    - *`qatjs compress`: the incremental cache.* Finished CSS is remembered by its text; the
      browsers it is finished for were known from the app's `package.json` and `.browserslistrc`
      only — not from a folder above (a monorepo), a file named `browserslist`, or `BROWSERSLIST`:
      after a change there every build gave the old browsers' CSS. The fingerprint holds what
      browserslist reads (`browsersKey`). And *a lazy chunk's stylesheet was named by its text
      before finishing*: a build with another `--base` found "the same file" in `dist/` and kept
      the last base's URLs. Named by what is written.
      **Found and not fixed:** a component's compile is not keyed by its `bridges` — whether a
      file it imports is an Angular component (read from that file's text). A `.ts` that becomes
      one, or stops being one, while its importer does not change, gets the importer's old
      compile until the cache is cleared. The fix (the imported files' digests in the key, without
      reading them again) needs an Angular build to test; it was not written.
    - *`@qatjs/devtools`' replay and report.* A replay looked for an error only as a step ended:
      one that came later (a timer, an await) let every step run and was said of the last. It
      pauses at the step that caused it. After a resume, steps were numbered from the resume.
      (`@qatjs/devtools/replay`'s limit 8.05 → 8.07 kB.) The report's assembly was read: nothing.
    - *The panel.* `model.js` and `bridge.js` whole, `panel.js`'s views: nothing found; both
      browser suites pass. `agent.js` (876 lines) and `drawer.js` were not read line by line. The
      extension's bridge asks the origin's root for `graph.json`: an app under `--base` shows no
      graph there (the drawer knows its base). Left: the extension is for `qatjs dev`, served at `/`.
  - **The editor says a link to no route as `qatjs check` does** (D338's open item; D345 and D347
    had not touched it): in a `.qx` file through `qatjs lsp`, in a `.tsx` file through the
    tsserver plugin (Volar's service is a proxy: wrapped, not written onto). Tested over the
    real protocols, on TypeScript 6 and in a TypeScript 7 workspace.
  - **D350's left items.**
    - *A fragment that begins with an expression* — done: `{expr}` is a root as the first of them
      too, in the result's parentheses (`return (` / `=> (`) with an element or a block after it;
      anywhere else braces in parentheses stay an object. 0 of 4,665 outputs differ. migrate no
      longer writes a second pair of parentheses.
    - *Met there: the formatter wrote roots that hold an expression as JavaScript's comma
      expression* — `return ((<h1>t</h1>), a)`, whose value is its last part; docs/runtime.md's
      own example, formatted, rendered another page (since D350). `layout()` gives the roots'
      expressions; they are written in their braces, a comment between roots stays.
    - *`enum`* — done in migrate: one whose values are written or counted becomes `const E = {…}
      as const` and its type; read by index, computed or `declare`d, it is left and said.
    - *`NavLink`* — its own props (`end`, `activeClassName`, …) are no longer written into the
      page, and a `className` that is a function is called for a link that is not the current
      page instead of shown as its text. The active class itself still needs the router to say
      which link is current: **not built** — it is an API, not only bytes. The proposal: in
      `shown()`, which already walks every link, `aria-current="page"` on those whose `href` is
      the location's; about 40 B; links rendered later are not marked until the next navigation.
    - *jira's styled interpolations from its own helpers (198)* — not done: values of another
      module's functions, known only by running it.
  - **examples/market on a static host and at the edge** (copies built with `adapter: static`
    and `--static`, and `adapter: edge`; served by `qatjs preview`, the edge build also by
    workerd; every route opened directly, with and without JavaScript, then the shop's whole
    flow in Chrome — catalog, cart, sign-in, checkout, order, account).
    - *An error's `status` did not reach the browser* (every server target): the server's page
      for a product that is not there said "We could not find that product", and once resumed —
      or reached by a link — "This page did not load": the state carried the error's name and
      message. Its `status` goes too.
    - *A static page opened with a query showed the path's content*: `/catalog?q=lamp` listed all
      240 products, under a URL that said otherwise — the page's loads were resumed with the
      values it was rendered with. The same for a `'static'` route on a server. Such a page's
      state says so (`s`), and its loads start with the page's values and then load for what the
      URL says, as `then: 'user'` does (the page's own list is seen for a moment first).
    - The edge build in workerd, and everything else on both: nothing. Not run: the market in
      Vercel's edge-runtime.
  - **Bytes, all for fixes** (the owner, during the work: "raise where needed, and say"):
    `@qatjs/router` +14 (3,114 B); `@qatjs/resume` +9 (2,656 B), with `/later` +7, `/delta` +7,
    `/element` +8; `@qatjs/server` +34 (8,013 B) and `/delta` +10 — server-only; the
    `@qatjs/devtools/replay` limit +20 B. The first-party total is 13.69 kB.
  - **After:** 30 packages built, typecheck, lint, sizes, format: green; 5,898 tests pass; the
    twelve example suites, the two devtools suites and the gallery on its build: all green.

- **D352 (2026-11-27) — A link to the page being shown is marked `aria-current="page"`** (the
  owner's go, on D351's proposal: what React's `NavLink` becomes). In `shown()`, which already
  walks every link as each page is shown: a link whose host and path are the location's gets the
  attribute, whatever its query or fragment; one that had it and no longer is loses it. A screen
  reader says "current page"; a stylesheet selects `a[aria-current='page']`. No function was
  added to the router.
  - *What it does not do:* a link rendered after the page was shown (a list that arrives, a menu
    that opens) is marked at the next navigation, not before. A link the app marked
    `aria-current="page"` itself is the router's from then on; another value (`step`, `true`) is
    left alone while the link is not the current page, and written over when it is.
  - *The attribute, not `el.ariaCurrent`*: 8 B more, and every browser and DOM has it (happy-dom
    does not reflect the property; Firefox does since 119).
  - **`qatjs migrate`:** a `NavLink` that only links is converted (an `<a href>`, no note); one
    that named a class or a style for the active link keeps its note, which now says what to
    write: the rule for `a[aria-current="page"]`.
  - **Bytes — a feature, by the owner's word:** `@qatjs/router` 3,114 → **3,174 B (+60)**; the
    first-party total 13.75 kB. `CLAUDE.md`'s "router ≤ 3.1 kB" is 74 B behind (the owner's file).
  - The two tests that count what a delta navigation touches (`server/test/delta.test.ts`,
    examples/ssr's `delta.spec.js`) leave the router's own attribute out, as they do the
    `tabindex` of its focus move; the spec also checks that the mark moved to `/users/2`.
  - **After:** the gates green, 5,899 tests, and the fifteen suite runs green — three of them
    (the two devtools suites, the gallery on its build) on a second run: the first timed out
    while the machine was loaded (load average 16), and passed unchanged once it was not.

- **D353 (2026-11-27) — No package is frozen (the owner's decision); the sizes are held by their
  budgets.** D188 froze the core, the router, `@qatjs/resume`, `@qatjs/server`, `@qatjs/head` and
  five more entries at their size: any byte added failed `pnpm size` and the push (D324), and a
  bug fix was golfed in or raised by hand with a reason (D326 — 35 raises by now).
  - **Why it goes.** It made a fix cost more than leaving the defect: D351's 14 B for a guard
    that did not guard needed a ceremony, the router's source had been written for its bytes
    (D331 took part of that back), and "known and left" entries name the frozen core as their
    reason (a chain of derived values past a thousand deep, D344). What the freeze was for —
    small packages — a budget with room says as well.
  - **What is gone:** `scripts/size/frozen.mjs`, `frozen.json`, `guard.mjs`, the pre-push hook
    (`scripts/hooks/`), `pnpm hooks` and the `prepare` script that installed it.
  - **What holds the sizes now:** `package.json#size-limit`, as for every other entry. The
    entries whose limit was their exact size have room: the core 4,200 B (the spec's 4.2 kB; it
    is 4,194), the qat package 6,700, `@qatjs/head` 420, the router 3,200 (it is 3,174; the
    spec's 3.1 kB row is the owner's file), `@qatjs/resume` 2,750 and its companions 3,300 /
    3,300 / 2,750, `@qatjs/server` 8,300. The first-party total stays ≤ 15 kB (13.75).
  - **The rule:** a fix takes the bytes it needs and its decision says how many. A feature that
    would take an entry over its budget, or the total over 15 kB, is the owner's decision.
  - `scripts/size/sizes.json` (`pnpm size:record`) keeps the measured sizes the docs site shows:
    a record, not a gate.

- **D354 (2026-11-27) — What the freeze had kept from being done, done (the owner: "fix these").**
  Seven items, D353's list. Each fix has its test, written first and seen to fail.
  - **A chain of derived values may be as long as a list** (D344 and D345 had left it: "iterative
    evaluation would cost the frozen core"). A change was marked down a chain and checked up it
    by a call per link — a running total down 2,000 rows ended the stack. Past 200 links both
    are a loop (`Later`, `settle`); short of that the calls stay, and a private check of the
    usual paths — writes, a fan-out, short chains, clean reads, creation — showed no difference
    (not a gate's measurement). On the way, three things a derived that throws did:
    - each reader up a chain ran the whole failed chain below it again — as deep as the chain,
      and as many times as it is long: within one read a derived that threw throws the same
      (`Thrown`); its next read runs it again, as before;
    - once failed it told its readers of every later change (a recovery walked every link above,
      per link): told once;
    - it was handed the graph's own node as its last value (`derived((prev) => …)`): none.
    *What stays a call per link:* a chain's first evaluation from its far end — nothing is known
    yet of what each link reads. Read in order, as rows are rendered, it is never that deep
    (docs/reactivity.md).
  - **A route whose `paths` are given and none has no page** (Phase 11 left it "for one frozen
    byte" and worked around it in the docs site). `--static` read `paths: () => []` as "no paths
    given": the route was left to the browser, and the 200 shell answered every address under
    it. `entries()` says whether a route's paths are all of them (`all`).
  - **A link that comes after its page was shown** (D352's stated gap) is marked `aria-current`
    and watched for prefetch as it comes: a `MutationObserver` over added nodes. A list that
    arrives, a menu that opens waited for the next navigation — for the prefetch too, since
    always.
  - **What only `qatjs dev` said, a build says.** An effect that loops and a component that
    returns a promise are said in a sentence (they were `qat: effect loop` and `async`,
    shortened for bytes in D45/D55 and D345). A field's `pattern` the browser cannot compile —
    it then ignores it, and the field is valid whatever is typed — is reported in a build too.
    The other `DEV` branches of the runtime packages are HMR's own, not checks.
  - **`qat/i18n` at 601/601 and eleven more entries at their byte** have room (about 6 %): with
    no package frozen, a limit at the byte was the same lock. `@qatjs/federate` keeps the spec's
    2 kB (1,988).
  - **Not done, and why.**
    - *A hook in the core's deep proxy for `qat/collections/delta`.* What the √n blocks find is
      which element's record changed, and a record depends on whatever its stage's callback
      read of the element (`r => r.price * r.qty`) — which the proxy's `set` of the array does
      not see; the per-element computeds stay either way. What would replace the blocks is a
      callback when a computed is marked stale: a new kind of observer in `mark()`, the core's
      hottest function, and the stages of delta mode written again around a dirty set. That is a
      redesign whose whole gain is speed, and this work measures none (the owner's rule for it).
    - *The router's and the core's source "written for bytes".* Read for it: the core's
      (`reactive.ts`) is plain and commented; the router's remaining terseness is comma
      expressions and one-letter fields the build mangles anyway — D331 and D334 wrote out what
      was unreadable. Nothing was rewritten: no defect to fix, and every line of a router that
      works is a line that could stop.
  - **Bytes** (no package is frozen; these are what the fixes took): the core 4,194 → **4,545 B**
    (the long chain +264, the two sentences +87; its budget 4.7 kB — the spec's 4.2 kB row is
    the owner's file), the qat package 6,548 → 6,909 B, `@qatjs/router` 3,174 → **3,275 B**
    (budget 3.4 kB), `@qatjs/form` 1,194 → 1,349 B (of 3 kB). The first-party total is
    **14.35 kB of 15**.
  - **After:** 30 packages built, typecheck, lint, sizes: green; 295 test files, 5,908 tests
    pass; the fifteen suite runs pass. Two things about those runs, as they happened: one full
    `pnpm test` was lost to the machine (workers that did not start, tests that hung nine
    minutes; the run after it was clean), and the gallery on its build timed out in one axe test
    in each of two chained runs — a different test each time — and passed twice when run alone.
    That one is not understood: it may be the machine, it may be the suite.

- **D355 (2026-11-27) — Qat tried with what nobody writes on purpose (the owner: "test it in ways
  nobody would think of").** Twelve probes, each a list of inputs run and read: odd values as
  children and attributes; names that are the compiler's own; markup the HTML parser rearranges;
  traps in the reactive graph and the deep proxy; a load's value that JSON cannot carry; hostile
  strings in a server's page; hostile requests to `qatjs preview` and `qatjs dev`; a store with
  broken, foreign or refused storage; the router's matcher and `query()` with odd URLs; projects
  and files with odd names. Each defect below was made its smallest, given a test seen to fail,
  then fixed.
  - **Values written by accident** (the core's binders, the compiler):
    - *A child that is an object and no node* — a `Date`, a record — threw in the DOM, and the
      component it stood in was not rendered at all. It is its text, as in a template literal.
    - *`class={props.class}` with no class given was `class="undefined"`*; `null` and `false`
      likewise from a state. No class.
    - *`disabled={errors.length}` with no errors was `disabled="0"`: disabled.* An attribute
      that is there or is not (`disabled`, `hidden`, `open`, `required`, … 24 of them) has its
      own binder, `flag()`: 0, `''` and `NaN` are "not"; a word stays (`hidden="until-found"`).
      The compiler picks it and folds a value it knows; a spread has it too. (The list in the
      core's `attr` cost 230 B and took the core over its budget for one push: moved out.)
    - *`<input value={user.name}>` before the user arrived showed the word "undefined".*
  - **Markup that cannot be what it says, said at compile time:**
    - `compile()` itself threw on a namespaced tag (`<svg:rect />`: `base.replace is not a
      function`) and on a character reference past U+10FFFF: `QX-TAG-NAMESPACE`, and the
      reference stays as written.
    - An element with no content given some (`<br>text</br>`, `<input>x</input>`) lost it without
      a word; `<html>`, `<head>`, `<body>` in a component threw as it was made: `QX-HTML-NESTING`.
    - `innerHTML` (or `textContent`) and children too: the component threw, or the children
      were gone: `QX-CONTENT-TWICE`.
    - A state written where it is shown (`{n++}`, `title={(n += 1)}`) ran a million times, then
      said so: `QX-MARKUP-WRITE`. In a handler written there it is as before.
    No component of the repository met any of them (0 of 4,665 outputs differ).
  - **What a load gives, on its way to the browser** (`@qatjs/server`, `@qatjs/resume`). The
    page's state went as JSON: a Date arrived a string — the resumed page threw where the server's
    had shown a year — a Map and a Set an empty object, NaN and the infinities null. A BigInt, or
    an object that holds itself, made the whole page a 500 though its markup was made. `qatjs dev`
    renders in the browser, so none of it showed there. Each of those values is marked on the way
    (a private-use character) and made again in the browser, in the state, the streamed chunks
    and a delta; a value that cannot be sent is said on the server and left to the browser.
    Lost still, by design: a class's methods, a function, the sameness of two references.
  - **The router.** *A route written with letters outside ASCII was a route nobody could open*
    — `/haqqımızda`: the browser's `location.pathname` has them percent-encoded, always, and so
    has a request's; the matcher looked for the letters. In the browser and on the server.
    `query('page', 1)` of `?page=abc` was `NaN` (of `?page=`, 0): the fallback. A param set to
    `undefined`, `null` or `NaN` was written as the word: it goes.
  - **A store that persists.** A kept value that is a text or a number, and a browser that
    refuses storage (reading `localStorage` itself throws there: a sandboxed frame), threw as the
    store was made — the app did not start. A kept field of another kind than the state's (an
    older version's record where a list is) is not taken.
  - **File names a URL reads another way** (`qatjs compress`, `qatjs dev`). An image named
    `icon #1.svg` or `50% off.svg`, imported by a module, did not show in the build — what the
    build writes is named by its file, and that name is its URL — and stopped the page in `qatjs
    dev`, where an import is a URL. A stylesheet's `url(./sprite.svg#home)` lost its `#home`.
  - **The node adapter:** a method the platform makes no Request of (TRACE) was a 500 with the
    server's stack on its console: 405.
  - **Tried, and nothing found:** 27 traps in the reactive graph and the deep proxy (a derived
    that reads itself, an effect that disposes its own root or a queued sibling, a cleanup that
    writes, a batch that throws, a cycle, `__proto__` as a key, a sort that reads its array);
    hostile strings in a server's page (`</script>`, U+2028, comment marks, a quote in an
    attribute, `</title>`): none ran; 36 hostile paths and 15 odd requests to `qatjs preview`:
    nothing leaked, the server stayed up; folders named with spaces, `#`, `%`, a quote and
    Azerbaijani letters; CRLF and a BOM; components that import each other.
  - **Seen and left:** two derived values that read each other give `NaN` without a word; a
    `{for}` over a number says the engine's own sentence; duplicate attributes take the first;
    `style:--x={…}` is a parse error with no hint (`style={{ '--x': … }}` is the way); a file
    with `?` in its name cannot be imported in `qatjs dev`; an upper-case `.QX` is not a
    component; a store does not follow another tab's write; a Date in a persisted store comes
    back a string (the server's fix is not the store's).
  - **Not probed:** forms, a load's races, i18n, federation, sync, the vault, and qat/ui's
    components with such inputs.
  - **Bytes** (fixes): the core 4,545 → 4,63x B; `@qatjs/router` 3,275 → 3,36x B; `@qatjs/store`
    588 → 646 B; `@qatjs/resume` 2,656 → 2,81x B; `@qatjs/server` 8,013 → 8,39x B (server only);
    `@qatjs/core/spread` 633 → 738 B. The first-party total is 14.54 kB of 15.
  - **Also:** the VS Code extension gives a `.qx` file Qat's mark in the explorer (the language's
    own icon; shown under any icon theme that has none for it).
- **D356 (2026-11-28) — What D355 had not probed, tried the same way (the owner: "test the places
  nobody thinks of, everything that is left").** A probe per area — a list of inputs, run and read —
  over forms, a load's races, i18n, federation, sync, qat/ui's components (every prop of all 70,
  by its type, on both surfaces: 3,400 lines of findings read), the devtools panel's `agent.js` and
  `drawer.js` (read to their end), and `examples/market` built for the edge adapter and run in
  Vercel's Edge Runtime, every route asked. Each defect below was made its smallest, given a test
  that fails without the fix, then fixed. The vault's cryptography was not touched.
  - **Forms** (`@qatjs/form`, `/contract`, `@qatjs/server/form`):
    - *Radios did not work.* Every input given `f.field('plan')` was given the field's value as
      its own (`value=""` on each), so the group could only say `''`; on a server's page the
      last one got the posted value and the others no name. The field is the checked one's value.
    - *A name on two inputs* (a layout for the phone, one for the desk): when one left the page
      it took the other's rules with it — a required field submitted empty.
    - *`message: ''`* made the field valid whatever it held (no message was read as no error).
    - *A select whose options come after it* (a load's) showed its first option while the field
      held another value, which is what was submitted. *`<select multiple>`* was its first option
      alone: it is the list.
    - *A schema's issue of no field* — zod's `refine()` with no path, "the passwords differ" —
      ended the submit without a word: nothing shown, nothing sent. The submit rejects with it, as
      with a 422 that names no field.
    - `problems()` threw on a 422 body not of its shape (a null entry, `loc` as one name), hiding
      the 422 behind a `TypeError`; a field named `__proto__.x` wrote `Object.prototype`.
    - dev only (0 B in builds): `field('emial')` and an `async` validate (always valid) are said.
  - **A load** (`@qatjs/load`, `/optimistic`, `/pages`):
    - *`stale: Infinity`* — data that never ages, as everybody writes it — left the cache the
      moment its load did: a timer past 2³¹ − 1 ms runs at once. Likewise any `stale` over 24 days.
    - *A Set or a Map in a key* were all one key (`{}`): one cache entry for every filter. A
      BigInt threw.
    - `mutate()` and `optimistic()`: a commit that throws as it is called (building the request)
      left what was shown; a draft that throws half way stayed half written; a rejection undid a
      later draft's write to the same field; a Date's methods threw in a draft.
    - `pages`: `next: ""` — how some servers end a list — asked for the first page again, for ever.
  - **i18n** (`@qatjs/core/i18n`, the toolchain's ICU compiler):
    - *A message ICU cannot read was never reported.* `compileDictionary` collected its errors
      and every caller dropped them: the message's own source (`{count, plural, one {# item}}`)
      was what its users read, and `qatjs check` was clean. `QX-I18N-SYNTAX`, an error at its
      line of the catalog; a value that is no text too; `QX-I18N-LOCALE-NAME` for `az_AZ.json`,
      which was not read and not said.
    - *`{d, date}` showed the date's milliseconds and `{n, number, percent}` its fraction*: every
      style was accepted and dropped. Compiled to Intl's options now (`integer`, `percent`,
      `::currency/AZN`, `::compact-short|long`; `date` and `time` with short … full); a style not
      known is an error.
    - A select's value, or a key, named `constructor`, `toString` or `__proto__` threw "m is not
      iterable" in the page (data, read as a property of every object).
    - `setLocale('en_US')` set the locale and then every plural and number threw a `RangeError`:
      it is `en-US`; a name that is no locale is refused before the page changes. A switch to a
      language written from the right sets `<html dir>`.
  - **Federation** (`@qatjs/federate`):
    - *One remote whose manifest is not of its shape* (a shared package with no `imports`,
      `shared: null`, an expose that is null) or whose URL is none ended the shell's boot with a
      `TypeError`. It is unavailable, as one that does not answer is; the shell boots.
    - *A version written `^1.2.0`, `v1.2.0` or as a number* was major 0: for a singleton, "two
      majors", and the app was not started. `latest` and `workspace:*` are no version.
    - An expose written `routes` was mapped as `paymentsoutes` (the key's first character cut).
  - **Sync** (`@qatjs/core/sync`):
    - *`persist: 'local'` with the room open twice* (two tabs, or two components) *and offline*:
      the last to save kept only its own writes — a reload lost the other's. Each tells the others
      its writes (a BroadcastChannel) and holds theirs until the relay has them; they see each
      other offline. localStorage's alone: an adapter's record is its own (a vault's is sealed).
    - A storage that is full threw at every write, and one that is refused at `shared()` itself;
      a kept record of another shape made the first write throw.
    - *Keys with `/` or `:`* shared a node's id: in `{ 'a/b': {…}, a: { b: {…} } }` a write to
      one landed in the other. A key's own `/`, `:` and `\` are escaped in the id (rooms whose
      keys hold them and were written before read those branches anew: nothing is published).
    - `list.total = 1` appended 1 to the list; a document made in a component never closed its
      socket, and reconnected for ever after the component was gone.
  - **qat/ui** (both surfaces, each fix in `.qx` and `.tsx`, the parity test green):
    - *A list that is not there yet* — `options`, `rows`, `items`, `names` from a load — threw
      as the component was made, and it was not rendered: eleven components. An empty list.
    - *`<Pagination pages={Infinity}>`* (a total divided by a page size of 0) *never ended, and
      the page with it*: the window walked from 1 to `pages`. Named, not walked to.
    - `<Progress>` of 0 done of 0 said "NaN %"; a date that is `''` or no date threw a
      `RangeError` in `<Calendar>`, `<DatePicker>` and `<RelativeTime>` (which takes a `Date`
      too, and is empty before its date arrives); a locale written `en_US` threw one; a count
      that is Infinity (OTP cells, skeleton lines, ticks, stars) asked for an array no engine
      makes; a label not given was the word "undefined" in an `aria-label`.
  - **The devtools panel:** the agent's log of a state answered nothing where the signal answers
    its value — `a = b = 0` compiles to `a.set(b.set(0))`, so on a page with the devtools, and
    only there, `a` became `undefined`. The drawer opened twice while its panel loaded held two.
  - **The router, on the server:** `query('min', 0)` of `?min=abc` was still `NaN` there — D355
    fixed the browser's — so the server's page said "NaN ₼" and the browser resumed another
    value. Found by `examples/market` in the Edge Runtime, where everything else held: every
    route answered (200, the guards' 302, 404), nothing on `console.error`.
  - **The compiler:** `style:--x={…}` says how a custom property is written (`QX-STYLE-CUSTOM`);
    it was `QX-PARSE "Unexpected token"`, seen and left in D355.
  - **Tried, and nothing found:** a load's key changed A → B → A in a tick, a local load answered
    out of order, a retry met by a reload or a dispose, a shared key whose one holder leaves
    mid-request, `prefetch` after an error; 35 ICU sources (quotes, nesting, names in Azerbaijani
    letters, `#` outside a plural); plural counts that are text, negative, a fraction; a login's
    `?next=//evil.example` in the market (its own guard holds); the relay's hostile-input and
    fuzz suites after the sync changes (37 tests, 160 seeded runs).
  - **Seen and left:**
    - *forms* — a field named `__proto__`; a required field of the schema that is not on the
      page does not stop the submit (by design, D262's neighbour); `<select multiple>` posted
      without JavaScript gives its first; a number field holds 2⁵³ at most;
    - *load* — an error that is `undefined` (`reject()`) leaves no trace; a `mutate` that failed
      keeps its error until the next reload; `[1, undefined]` and `[1, null]` are one key;
    - *i18n* — a BigInt count throws; a count not given is "NaN items", as in every ICU;
    - *federation* — an expose whose file is missing maps to `…/undefined`; a remote is trusted
      (its expose may name another origin); 0.9 and 0.10 are two majors, as semver's caret says;
    - *sync* — two clients that draw the same six-letter id (one in 2 × 10⁹ per pair) drop each
      other's writes; a socket the network left open says 'open' until TCP notices;
      `Object.defineProperty` on a document writes no operation;
    - *qat/ui* — a list with a null entry (`[a, null]`) still throws; a prop of another type than
      its own (a number where text is meant) is the type checker's; `<Slider value={NaN}>` shows
      NaN; `maxLength={NaN}` is written as the attribute;
    - *a page route* answers 200 to POST, PUT and DELETE with no form in them;
    - *from D355's list, still left:* two derived values that read each other (the core has 44 B
      under its budget, and the check wants more); `{for}` over a number; `.QX` in capitals; a
      file with `?` in its name in `qatjs dev`; a Date in a persisted store; a store that does
      not follow another tab.
  - **Not done, from the handoff's list:** `env.d.ts` written from `.env` files alone, and the
    compress cache keyed by `bridges` — both stand as HANDOFF describes them. The compiler's
    one change (scan.ts, a name beginning `style:--`) reaches only sources that did not parse
    before, so `outputs.mjs --against` was not run for it.
  - **Bytes** (fixes; every budget in `package.json#size-limit`): `@qatjs/form` 1,349 → 1,533 B
    (of 3 kB); `/contract` → 1.18 kB (budget 1.1 → 1.2 kB); `@qatjs/load` 1,42x → 1,48x B (of
    1.5 kB); `/optimistic` 389 → 401 B (budget 400 → 420 B); `@qatjs/federate` 1,988 → 2,056 B
    (**budget 2 → 2.1 kB**: the spec's "≤ 2 kB" row is behind it, as the core's and the router's
    are, on the owner's word); `qat/i18n` 601 → 757 B (of 780); `qat/sync` 2.66 → 2.85 kB (of 3).
    The first-party total is **14.81 kB of 15**: 190 B are left.
- **D357 (2026-11-28) — What D356 left, done; the vault probed and not changed (the owner: "check
  these and do them … if the bytes grow, that is all right").**
  - **`env.d.ts` is the repository's.** It was written from the files *and* the process: a name
    only `QAT_PUBLIC_X` gave on this machine, in this run, was typed too, and federation's suites
    rewrote a tracked file at every run. From the `.env` files alone now, in their order. A name
    only the process gives is declared with no value (`PUBLIC_X=`): typed, and the process's value
    stays its value (an empty value in a file no longer hides one the process gives).
    `examples/federation/shell/.env` declares `PUBLIC_QAT_REMOTE_PAYMENTS` so.
  - **compress's cache knows a component by the frameworks of what it imports.** A `.ts` that
    became an Angular component while its importer stayed as it was gave the importer's old
    compile (D351's finding). The import sources are kept by the importer's digest and each local
    file's "is it Angular" by that file's: `bridges` is in the key, and nothing unchanged is read.
  - **A derived value that reads itself** — alone, or through the values it reads — throws where
    it is read (`qat: a derived reads what reads it`). Each was the other's value before it had one: NaN
    without a word; and a circle that closed under an effect, when a state changed, ran it a
    million times. A derived value is RUNNING while its function runs (D355 left it for bytes).
  - **A persisted store** (`@qatjs/store`, `/version`): a Date that was kept is a Date when it is
    read (at the top of the state it was not taken at all — a text where a Date is — and below it
    it was a text; a migration is given one); `persist: 'local'` follows another tab's write — the
    tab that wrote next put back what it had, and the other's change was gone; a storage that is
    full reported an error at every write; a storage that is refused stopped a versioned store
    being made (D355 had fixed `store()` alone).
  - **qat/ui:** a list with an entry that is nothing — `[first, admin && settings]`, a `find()`
    that missed — draws the others, in fourteen components on both surfaces (one helper,
    `listOf`, reads a list prop: none yet is none, what is no list is none).
  - **Confirmed, not changed:** the form's radios, a select whose options come after it and a
    multiple select, in Chrome under `qatjs dev` (D356 had them in happy-dom alone): a test.
    `outputs.mjs --against` for D356's scanner change: 0 of 4,665 outputs differ.
  - **The vault, probed around its cryptography and left as it is** (it awaits its audit, and its
    source is what the auditor is handed: nothing in `packages/vault/src` was changed). For the
    owner and the auditor:
    - *A recovery code as people keep it* — with commas, numbered (`1. legal 2. winner`), with
      dashes, in quotes, with a full stop after it — is refused ("12 words of its list"); only
      spaces, tabs, new lines and capitals are forgiven. `null` or a number is a `TypeError`.
    - *A passphrase typed in another normal form does not open the vault*: `şəhər gözəl` made
      composed (NFC) and typed decomposed (NFD: another keyboard, another system) is "wrong key".
      The passphrase goes to PBKDF2 as it is typed; BIP-39 and most password KDFs normalize
      (NFKD) first. An empty passphrase is accepted by `create`.
    - *A server that sends what is no record:* `keys` with a blob that is no JSON rejects
      `ready()` and every `unlock()` with a `SyntaxError`, for good (the start is kept), though
      the device's own keys are right; `keys` of a higher version that hold no key replace the
      device's in memory, and nothing opens it ("wrong key"); a store's record that is not
      base64, or too short, fails the unlock with the platform's own error and no `code`.
    - *A server that never answers* keeps `ready()` — and the vault's status, 'opening' — waiting
      for ever: `remote()` has no timeout, and a device with its keys cannot unlock offline-ish.
    - *IndexedDB refused* (a sandboxed frame, a private window of some browsers): `ready()`
      rejects with the platform's error and the status stays 'opening'.
    - Two `create()` at once: one makes the vault, the other is "wrong key", not "exists". A
      write made while the vault is locked is replaced by the saved state at unlock, in silence.
      A BigInt or a cycle in a vault store is reported at every write and never saved.
    - Held: a record older than the one last agreed on is refused and said ('rolled-back'); a
      text where a version is; an answer that is HTML, `{}` or a list; 2 MB in one field.
  - **Bytes.** `@qatjs/store` 646 → 850 B (of 1.5 kB); the core 4,656 → 4,680 B (its budget back
    at 4.7 kB after the sentence was shortened); `@qatjs/load` 1,48x → 1,47x B. **The first-party
    total is 15,000 B of 15,000**: it stood 40 B over with these fixes as first written, and was
    brought back by shortening (the core's sentence, the store's reads, a timer's bound written
    `2e9`). The owner's word was that the bytes may grow; the 15 kB line is the product's claim
    (D3) and was kept — the next fix to a first-party package crosses it, and is the owner's call.
  - **Still left:** `{for}` over a number says the engine's sentence; `.QX` in capitals is no
    component; a file with `?` in its name in `qatjs dev`; `<Slider value={NaN}>`; a page route
    answers 200 to POST with no form; the rest of D356's list as it stands there.
- **D358 (2026-11-28) — The nine things D357's report named as still to check (the owner: "do
  these too").** What could be done on this machine was; what could not is said with its reason.
  - **The vault, around its cryptography, which is as it was** (the owner's word for the two
    "simple" ones; the passphrase's normal form stays the audit's):
    - a recovery code as people keep it — with commas, numbered, with dashes, in quotes — is its
      12 words: only letters are a code's own, and its checksum still decides;
    - a server that never answers is waited for 8 s (`configure({ timeout })`), not for ever;
    - a keys record whose blob is no JSON is no record: the device's own keys stand.
    Not changed: the passphrase goes to PBKDF2 as typed (NFC and NFD differ); a keys record of a
    higher version that holds no key; IndexedDB refused leaves the status 'opening'.
  - **Other engines.** `QAT_BROWSER=webkit|firefox` runs an example's suite in that engine
    (shop, ui-gallery, ssr, sync, router-cases). Playwright 1.64.1's own WebKit (v2370) and
    Firefox (v1555) were downloaded for it; the older builds on the machine were another
    Playwright's and were removed by its installer.
    - *WebKit:* shop 29 of 29; sync 4 of 4; the form's radios and selects, and two tabs holding
      one persisted store with a Date in it: pass. ui-gallery 101 of 105, ssr 10 of 13,
      router-cases 9 of 10 — the eight that fail are the tests', not Qat's, as read from their
      output and not each proven: five press Tab and expect a button or a link to take the focus
      (Safari's Tab stops at fields unless the system's keyboard navigation is on), two open a
      CDP session (Chromium's alone), one reads two responses in the order Chrome reports them.
    - *Firefox: not run.* Playwright's Firefox does not start on this machine ("Could not find
      profile folder", with and without the sandbox, on Darwin 27): no Qat code was reached.
  - **Generators, not lists.** Two seeded fuzz tests:
    - *the matcher* (`packages/router/test/match-fuzz.test.ts`): 30,000 random tables, paths and
      params. It found that a `*` inside a route was the expression's own: `/a*b` matched `/b`,
      and `/x/**/y` did not compile — the app stopped as its table was made. A `*` that is not
      the whole route or its `/**` end is a character.
    - *the compiler* (`packages/compiler/test/fuzz.test.ts`): the repository's components broken
      at random, 1,500 a run in the suite (`QAT_FUZZ=20000` for 60,000, run once). It found that a control component
      without the prop it needs — `<For>` with no `each`, `<Switch>` with no `on`, `<Case>` with
      no `value` — made `compile()` throw, and the error that says what is missing was never
      returned. Nothing was found in `.qx`; no compile took 3 s.
  - **A long session.** The same routes visited again and again in Chrome, the heap, the DOM's
    nodes and the listeners read after a forced collection: the shop's build over 1,920 visits,
    the market's over 1,280, the shop under `qatjs dev` over 960. Nodes and listeners stop
    growing (the market's from the first round, the shop's by the 160th); the heap levels off
    (the market's last 480 visits: 4 kB). No leak was found. Not looked at: the devtools drawer
    open for long, and a sync document's log, which grows by design and with `persist: 'local'`
    is written whole at every write.
  - **By keyboard alone.** The market's nine pages walked with Tab in Chrome: every stop has a
    name, every control is a stop (some are one stop for a group), and the focus is shown — a
    linked card's on a `::after`, which a first reading took for none. A screen reader was not
    run: nothing here drives VoiceOver, and that reading is still a person's to do.
    - *Found and not fixed:* the router marks a link to a place in the page, `href="#second"`,
      `aria-current="page"` — a skip link and every entry of a table of contents are read out as
      "current page". The fix costs 3 B that the 15,000 B total does not have: the owner's call.
  - **`qatjs migrate` on React as it is written:** 24 pieces — classes (a simple one is
    converted, the rest marked), HOCs, children as a function, render props, hooks in conditions
    and loops, `forwardRef`, context, `Suspense`. Three were converted into what compiles and is
    no longer what it was, or into what does not compile, with no `TODO:qat`: a state set while
    rendering (it runs once in Qat), a state given to a Provider (`provide()` takes its value
    now), hooks after an early return. Each is marked now, with the way.
  - **What D356 and D357 left:** `{for}` over a number or a record written there is
    `QX-FOR-NOT-LIST`; `Card.QX` is said by `qatjs check` (`QX-FILE-CASE`); a file whose own name
    holds a `?` is imported in `qatjs dev`; a slider whose value or ends are no number shows its
    least; a page answers PUT, DELETE and PATCH with 405.
  - **The test that failed once under load** (`tasks-app`, its `afterAll`): hooks have 30 s. The
    cause is taken to be Chrome's exit on a loaded machine — it takes under a second alone — and
    is not proven.
  - **A timing gate that failed in the full suite, twice:** "1,000 concurrent operations merge
    in ≤ 50 ms" read 51 and 94 ms beside the suite's other files (the two fuzz tests among them,
    new that day) and 14 to 16 alone. It takes the least of three merges now, and the compiler's
    fuzz runs 500 of each kind in the suite.
  - **Windows and CI: not done.** No run was made (the account's CI is not running) and there is
    no Windows here. What this session wrote that names files was read for it — paths joined and
    compared by the platform's own functions, a diagnostic's file with forward slashes,
    `env.d.ts` in the files' order — and that reading is not a run. Everything since D351 is
    unseen by CI.
  - **Bytes.** The first-party total is 15,000 B of 15,000, as D357 left it (the router's
    matcher changed and did not grow). `@qatjs/server`, the vault, qat/ui and the toolchain are
    outside it.
- **D359 (2026-11-28) — One small app measured end to end, and a route's files asked for as the
  page arrives.** A catalog of 500 rows, an item page, an order form and a persisted store, built
  with `qatjs compress` and measured on a slow phone (Chrome, CPU ×4, a slow 4G, HTTP/2): what
  is sent, the first paint, the rows there, each interaction, the build and the dev server.
  - **Found, and fixed:** the page named its entry and what the entry imports; a route's layout
    and page were found only once the route table had run — three round trips one after another
    on a slow connection. `qatjs compress` writes, before the page's first stylesheet, a script
    of a few lines that reads the path and preloads the matching route's files (tables of up to
    60 routes; not a federated shell). First paint 636 → 476 ms. No runtime byte: it is the
    page's. Test: `packages/toolchain/test/route-preloads.test.ts`.
  - **Measured for that app:** 16.0 kB of JavaScript in 15 requests; the dev server has the page
    in 220 ms and an edit on the screen in 29 ms with what was typed kept; a build takes 257 ms
    with nothing kept and 122 with its cache; 189 lines of app code and no configuration file.

- **D360 (2026-11-28) — What that measurement named as weak: many small files, the build's start,
  what is installed, the core's size.**
  - **Files: a page comes with its layouts, and the chunk plan knows it** (`bundle/plan.js`,
    `PLAN_VERSION` 4). A module's route set was the split points whose static imports reach it,
    and a layout was one split point among its pages: what the shell and two of its three pages
    shared was a chunk for exactly that group. The route table says which pages are under which
    layouts (`layoutsOver`, `bundle/graph.js`):
    - `under` — a module a layout holds is of the layout's set, whichever of its pages use it too;
    - `always` — a layout around every route of the table is loaded whatever the route, as the
      entry is: what it holds is of the entry's set (its `@qatjs/*` modules join the one `qat`
      chunk).
    No route loads code it did not load before. Not for a page that something besides the route
    table imports (`lazy()`). Nothing merges into a split point's own chunk when other chunks
    import the module: Rolldown moves what chunks share out of it, and the plan would not be
    what is built. The app: 9 → 7 files a route, 15 → 13 requests, 16.0 → 15.1 kB. First paint
    476 → 472 ms: over HTTP/2, preloaded together, two files fewer cost no time this measurement
    sees.
  - **The build:** every command loaded a YAML parser that `qatjs api` alone uses (12 ms): loaded
    for a YAML document now. `bin/qatjs.js` turns on Node's compile cache (22.1 and later).
    Nothing kept 261 → 237 ms, with its cache 124 → 100. What is left of a cold build, by phase
    of the build: the app's components compiled (31 ms), the scan pass (45), the build (31), the
    stylesheet (24) — the compiler's and the parsers' first run, not work done twice.
  - **What is installed:** counted from packed tarballs, 124 names in the lockfile (72 of them
    the platform builds of four native tools) and 88 MB on one machine, of which TypeScript for
    `qatjs check` is 24. An earlier count of 273 had read the workspace, which follows a package
    into what only its tests use. Not done: esbuild out of the toolchain (seven uses; −27 names,
    −11 MB).
  - **The core: 13 B.** Read whole, minified: what is left is a feature or a message each. One
    message was shortened; 4,680 → 4,667 B.
  - **Found: the router unmarked links the app had marked.** A link not to the very page lost
    `aria-current="page"` at each navigation — so a section's link ("Team", on `/team/ada`),
    marked by the app, was unmarked by the router. It takes back only the mark it made.
  - **Bytes:** router 3.38 kB of 3.4; the first-party total 14.99 kB of 15.

- **D361 (2026-11-29) — A new project is given TypeScript 7.** TypeScript 7 already ran the type
  check and `qatjs dts` of a project that has it (D121); a project with no TypeScript of its own
  — what `qatjs init` wrote — was checked by the 6.x that `@qatjs/language` brings for the
  classic API. `qatjs init` and its three templates name `typescript: 7.0.2`. On the app
  `qatjs init` writes: `qatjs check` 0.45 s → 0.16 s, the same diagnostic for a seeded error.
  - **What still needs the classic API, and so the 6.x copy** (24 MB of an install): Volar and
    the language server (TypeScript 7's own has no plugin API), and `typecheck.ts`'s reading of
    tsconfig and of directories on the native path too. typescript-eslint accepts TypeScript
    below 6.1, so the repository's own lint and typecheck stay on 6.0.3.
  - **Looked at, and not done:** a layout's HTML written into index.html by every build (a shell
    that reads a store or a session would paint the signed-out header and then change; a route's
    `mode: 'static'` is the designed way); the router, form and load trimmed to what an app uses
    (about 0.5 kB in all, for a second trimming mechanism in the build); esbuild out of the
    toolchain.

- **D362 (2026-11-29) — The same app rendered at build (`mode: 'static'`), and what it found in
  the build.** The catalog's 500 rows and the order form as HTML, resumed in the browser; a
  first visit on a slow phone, and a letter typed the moment the search box is there.
  - **Measured:** the rows are there in 256 ms (831 when the browser renders them), the first
    paint at 248, the letter's result at 501; 15.9 kB of JavaScript in 9 requests — 2.9 kB over
    the browser-rendered build: what resumes.
  - **Found, and fixed in `qatjs compress`:**
    - *A small stylesheet named by index.html is written into the page* (at most 4,096 B
      minified; `INLINE_SHEET`). As a file it was a round trip before any paint: 400 → 248 ms.
      Not for a sheet with `media=`, one whose text holds `</style`, or with `--pwa` (the
      offline page names the file and holds no inline style).
    - *The entry and what it imports are asked for from the head.* The script is at the end of
      the body, and at the end of 500 rows it was found when the last of the page had arrived:
      its 95 bytes were a round trip of 155 ms that everything waited for. The letter's result
      564 → 501 ms.
    - *The chunk plan's layout rule (D360) where a page resumes whole* (`server`, `static`).
      Still off where a page resumes in parts (`resume: […]`, islands) and in a remote. 8 files
      a route → 6.
  - **A visitor's own state on a static page:** favorites are in `localStorage`; `qatjs check`
    names a module-scope store read on a static route (`QX-SERVER-GLOBAL`) and says what to
    write (`store.scoped`, provided by the layout).
  - **Repaired on the way:** `create-qatjs`'s test pinned a new project's devDependencies and
    failed since D361; the vault's recovery-code test changed a word of a random code and
    expected a refusal — one run in sixteen the four check bits agree: its bytes are fixed now.

- **D363 (2026-11-29) — The repository as it will be published (the owner: "what is extra goes;
  everything about Qat; no phases").**
  - **Out of git, kept on the owner's machine** (ignored): the build prompts and `CLAUDE.md`,
    `HANDOFF.md`, `SPEC-FIX.md`, the generated `ROADMAP.md` with `scripts/roadmap.mjs`, the
    outside reviews under `reports/`, `launch/`, and two measurement folders
    (`benchmarks/compare`, `benchmarks/official`). The history is as it was: old commits hold them (the owner's
    choice). `decisions/` and this index stay.
  - **Qat in its own words.** The README opens with what Qat is, a component, how to start and
    its words; the React dictionary is `docs/migrate.md`'s, and `AGENTS.md` is generated from
    there. The slogan is gone from the docs, the site and the core's package description; the
    site's benchmark and agents pages, their data and tests are removed. `docs/why.md` has
    today's sizes, no table against another framework and no placeholder. What names React, Vue
    or Angular now is what works with them: `qatjs migrate`, the bridges, federation.
  - **No phase in a path or in the docs:** `scripts/10a`, `10b` and `14` are `scripts/measure`,
    `benchmarks/14` is `benchmarks/gates`, the workflow `measure.yml`; the size budgets' names and
    the docs say what a thing is, not when it was built. Still naming phases: comments in about
    400 source and test files, and the benchmark result files' names (`phase-8.json`): the record
    of when a number was measured, left.
  - **Kept, on the owner's word:** the js-framework-benchmark harness, a CI gate for speed and
    memory against a reference implementation. `CHANGELOG.md` names no phase and makes no
    comparison; the entries D359–D362 above record what was found and fixed in Qat.
  - **Found on the way:** the D361 and D362 commits had written `DECISIONS.md` and this file as
    their new entry alone (a script opened each for writing before reading it); both restored
    from history, every entry in place. The docs site's own e2e suite is not among the sixteen
    runs: it failed on the playground's weight (60,172 B of 60,000, since D362's link in the
    head); its budget is 60,500 now.
- **D364 (2026-12-03) — An outside review's fifteen claims read against the code: two defects and
  one leak fixed, the rest answered.** The owner pasted a review of six source files (the reactive
  core, the list, the printer, the vault, `@qatjs/load/optimistic`, `@qatjs/server/live`) and asked
  which claims were real. Each was read against the source; four were run.
  - **Fixed — a rejected draft cut what a later draft appended** (`@qatjs/load/optimistic`). An
    array's first write noted its length, and the undo put the length back whatever had happened
    since: `[1,2]`, one draft pushes 3, another pushes 4 and is answered, the first is rejected —
    `[1,2]`, and the server had 4. The undo now takes out what its draft appended, where it is by
    then (a record is looked for; a number or a string only where it was put), and cuts only an
    empty end. What was written is noted as the target gives it back: a deep store gives a record
    back as its own reactive one, so a record the draft set was never found again by the undo.
    420 → 523 B, its limit 530.
  - **Fixed — two resolves of one session at once, the older value pushed last**
    (`@qatjs/server/live`). The flush gave its timer up before it resolved; a change during a
    resolve longer than the 50 ms window began a second flush, and the one that ended last pushed
    last: v0, v2, v1 — the page kept v1 until the next change. A session's flushes are one at a
    time now; what changes meanwhile is resolved after. Server only: no browser bytes.
  - **Fixed — an effect stopped alone stayed in its owner's list** (the core). `effect()` and
    `watch()` returned `dispose(node)`, which left the node in its owner's `_owned` with its
    function until the owner went: a thousand made and stopped under one owner (`runWithOwner`
    from a handler) were a thousand kept. What they return takes the node out of the list first.
    List rows and roots are not in a list, and an effect's children go when it runs again: those
    never leaked. The core 4,680 → 4,713 B (limit 4,700 → 4,720); **the first-party total
    15,000 → 15,032 B, its limit 15 kB → 15.04 kB** — the owner asked for the fix knowing the
    total was at its limit.
  - **Real, not changed:** the vault's IndexedDB writes resolve on the request's success, not the
    transaction's end (a commit that fails after it — a full disk — is reported as saved); the
    vault is the auditor's, left as a finding. The effect loop's stop at a million runs: 77 ms
    for an empty effect here, a second or more with real work in it, and a flush of more than a
    million effects would be stopped wrongly; a count per effect would tell the two apart.
  - **Not defects:** sources unlinked and linked again on every run, and `a() + b() + a() + b()`
    as four edges (the algorithm, as chosen; no wrong value); `Printer.wrap` replacing an earlier
    wrap of the same node (one caller, `macros.ts`); the source map's one segment per piece and
    line; the nonce set's memory (one seal per save, a save is an IndexedDB write and a request);
    the vault against a script in the page (`docs/threat-model.md` says so); `withLive` replacing
    the global `fetch` (called once, by `qatjs preview`; it answers only `/__qat/live?` strings);
    `hub.changed()` with no parts resolving every key of every session (documented; a limit of
    scale, with the SQLite adapter and `poll`).
  - **Gates run:** typecheck, lint, size, and the unit tests of the core, `@qatjs/load` and
    `@qatjs/server`. The browser suites were not run, on the owner's word.
- **D365 (2026-12-03) — A second outside review, checked by running it: what was found, what was
  fixed, and identity by position.** The owner pasted a review's questions (eleven areas), then
  its plan; each claim was run against the code before anything was changed.
  - **The server's shared cache** (`@qatjs/server`): a value without a `key` was kept under the
    path and the load's position among the page's loads. `?q=apples` and `?q=bananas` were one
    value; a child rendered for one visitor and not the next gave a visitor another load's value
    (an admin's, in the test); two hosts shared a path. It is kept now under where the load is
    written (`at`: the compiler writes it beside a shared `cache`, a hash of the file and the
    call's place) and the host, the path and the query, sorted; `'static'` under the path alone.
    Not shared: a load with no `at` and no `key` (said once), and a load made more than once on a
    page (said once per load) — a row has nothing but its position to tell it from the next. At
    most 5,000 values that run out.
  - **A load's record across the passes of one request** was by position too, with no cache at
    all: a critical load whose value let an `{if}` render a child with a load moved every load
    after it up by one, and each took the record before it — the child showed its neighbour's
    data. The record is by the component that made the load now; the position is each pass's own.
  - **Federation**: `checkUnits` compared a remote's units with the import map the plan made, not
    the one the page runs — the shell's guard pins the core back to the shell's copy — so a remote
    claiming a newer core was not checked. It reads the page's own map now; a live switch to a
    build that uses a unit the core left out is refused, and the running build stays.
  - **The server router**: two first requests into one lazy child table each expanded it; the
    second cut the table's last route (`*`), for the life of the process. One expansion, shared.
  - **A page from one build and its script from another**: the server compares its own build with
    the one its template names (`<meta name="qat-version">`, written for every resumable build
    now) and answers with the shell, said once; a delta from a page of another build is 204. The
    inline boot stops holding clicks and submits after an early error (a script that never came).
  - **The compiler** (seven defects, each with a row in the new `differential.test.ts`, 91 rows
    run as plain JavaScript and compiled): `new` on a reactive name; `x++`'s value recomputed
    (`0.1`, `2**53`) and `++` as `+ 1` (a BigInt, a string); a class field that is a state; a
    named class expression; a default parameter and a body `let`; a state as a computed key in a
    pattern; `x!++`. 100 of 4,065 outputs differ, all at `++`/`--`.
  - **Deep lists**: `i in list`, `Object.keys`, `for…in` and a `map` over a list with an empty
    place did not follow a deleted place or a filled one (they asked about the length). A list's
    `has` asks about the place's own node; `map` makes one link an item where it made two.
  - **HMR** (dev): a store whose fields change is reloaded with the reason (a field added was a
    plain property that nothing followed); a removed action is removed; a parent's edit says
    which children's state it reset. **Units**: `require('@qatjs/core')` keeps the full core.
  - **Identity by position**, the review's question: one cause behind several of these, not
    several accidents — the cache's key, the request's records, resume's seeds, the graph's
    `#2`. Where both sides run the same code on the same tree it holds (resume within one build,
    now guarded between builds; HMR, which is by name). It broke wherever the tree could differ:
    between visitors, between passes, between builds. Left by position, and why: resume's seeds
    and streamed ids (one build, one request; the browser counts as the last pass did), a form's
    id (a POST from an old page to a new server is not guarded), the graph's ordinals for
    repeated names (the docs said ids are never positions: not so for those).
  - **Left for the owner**: sizes over their limits and not raised — `@qatjs/server` 9,250 B of
    8,600 and `/delta` 7,160 of 6,500 (server only), `@qatjs/federate/live` 903 of 850, the
    first-party total 15,045 of 15,040; and one test, the landing page's trimmed core at 2,001 B
    of 2,000 since D364 (no code of that fix is in it: one more `_owned` in the source gave two
    shortened names each other's letter). Not begun: marking in the program graph what the
    extractor could not follow (the design is written: resolve aliases and helpers, mark the
    rest, about 1.5 % of handlers; the schema's node allows no new field without a v3). Not run:
    any browser suite — the HMR toast, the new meta in every resumable page and the boot's
    release are untested in Chrome.
- **D366 (2026-12-03) — A third outside review of every package: six findings, each one true,
  each fixed with the test that showed it; and the sizes D365 left.** The review ran each claim
  itself; each was read against the code before it was changed, and each fix's test fails
  without the fix.
  - **The vault** (`@qatjs/vault`): a version conflict merged this device's state as it was
    read, then waited for the base record to be saved, then filled the stores — over anything
    written during that wait, which was gone after the next unlock. The state is read after the
    last wait and filled in the same turn.
  - **The relay** (`@qatjs/sync-server`): a room's last connection closing while its log was
    being saved found nothing more to save and dropped the room; a peer that joined before the
    save ended read a store without the operation the relay had taken. A room waits for the save
    that is running and is dropped only with none. And a room whose version moved with no
    operation after it (a join at a newer version, closed within the 50 ms) was not saved at
    all: a save that was due is made on the way out.
  - **Offline forms** (`@qatjs/form/offline`): a submission made while others of the form were
    still queued was sent at once whenever the network was there — past them, for as long as
    their replay took, and the server was left as the older change had it. It joins the queue
    behind them and asks for a replay. Replays are one at a time within a page too (without Web
    Locks two read the same queue and each sent what it found). 2,528 B (limit 2,530; +50 B).
  - **Cold stores** (`@qatjs/core/cold`): a record's parts still referenced elsewhere were kept
    by their place among the keys — a list's index, no record's name. A record came back with
    its part under `0` and the stored copy of it under its name. Kept by name.
  - **A load's key** (`@qatjs/load`): `7n` and the string `'7n'` were one entry. A BigInt is
    written as no string can be.
  - **The sizes D365 left for the owner**, raised under the owner's standing word (a fix takes
    the bytes it needs and its decision says how many, D353): `@qatjs/server` 9,300 B (9,250),
    `@qatjs/server/delta` 7,200 B (7,160), `@qatjs/federate/live` 910 B (903),
    `@qatjs/form/offline` 2,530 B (2,528), the first-party total 15.05 kB (15,048 B); the landing
    page's trimmed core is tested at 2,010 B (2,001).
  - **Not run**: any browser suite. The offline queue against real IndexedDB and Web Locks, and
    the vault's merge in Chrome, are covered by the unit tests' stand-ins only.
- **D367 (2026-12-03) — The same review's second round (client packages only): thirteen
  findings, each true, each fixed with a test that fails without the fix.** Two questions sum
  them up, and the earlier rounds: when this ends, is what I read still so? and does this place
  still name the same thing?
  - **`chunked()`** (`@qatjs/core`): the tasks that grew a list ended once it was shown whole,
    and rows pushed to the same list after never showed. Each read that shows a part asks for
    the next step (growth goes on only while something reads the list). The package 7,045 B
    (−13).
  - **A form's checkbox** (`@qatjs/form`): a plain `<input>` whose schema says `checkbox` was
    read as text before the schema's type was put on it, and its value put out. The type first.
  - **`@qatjs/sync-yjs`**: a room closed while its reconnect waited opened again; and a document
    passed in kept the closed room's handler. **`@qatjs/tanstack-query`**: a commit rejected
    after the key changed showed its error on the new key (its own key is still rolled back).
  - **The dev server's compile workers**: a worker that failed or stopped left its compiles
    waiting for ever; they are rejected (that request fails with the error; the next compiles
    inline — no retry inline of the one that failed).
  - **`@qatjs/stack`**: a thrown value JSON cannot write (a BigInt, a circle) rejected the
    resolve, and the error with it; said as a string.
  - **Smaller**: a toast's time runs only when neither hovered nor focused (qat/ui, both
    variants); an Angular island drops a child no slot takes, as Angular does; an attribute
    named as a member of Object (`constructor`) compiles; chunks that import each other are each
    counted whole in a route's budget; `<meta name="t">` and the title are two keys
    (`@qatjs/head` 404 B, +7); a store's version not written after its migrated state was puts
    the state back (that open reads it unmigrated; the format is as it was).
  - **Not run**: any browser suite.
- **D368 (2026-12-03) — The review's third round: four findings, each true, each fixed with a
  test that fails without the fix.**
  - **The relay's Postgres store** (`@qatjs/sync-server`): where a save's operations go in the
    log was read after two waits, from the live room — an operation taken meanwhile moved them
    one place on, and the next save asked for a place already taken and was left out
    (`on conflict do nothing`): gone after a restart. Read before the first wait, the version
    too. (D366 made a room wait for its save; it did not touch this.)
  - **A schema's output** (`@qatjs/form`, `formFor` with a Standard Schema): the handler, and
    the operation, are given what the schema made of the values — `z.string().transform(Number)`
    gave `"12"` where the handler's type says `12`. A handler that read the text as typed is
    given the schema's value now.
  - **Pages** (`@qatjs/load/pages`): while a new key's first page was on its way the cursors
    were still the list's before it — a page of that list that came then was put on it (until
    the first page came), and `next()` asked the new key with the old cursor. The cursors are
    let go when the first page begins to load (so also during a `reload()`).
  - **`@qatjs/sync-yjs`**: what `text()` and `map()` watch in a document is let go at `close()`
    (D367 let go of the update handler only).
  - **Not run**: any browser suite; a live Postgres (the test is a stand-in that waits).
- **D369 (2026-12-03) — D368 read again by the review: two of its fixes had a case of their
  own, and the relay's saves are one path now.** Four findings, each true, each with a test that
  fails without the fix. The owner: the budgets give way to the fix.
  - **The relay's saves** (`@qatjs/sync-server`): a save that the store refused was logged and
    its operations forgotten — a store given only what was added (Postgres) never had them,
    though their writer had been told they were taken, and `flush()` saved only what still
    waited. And a save began whenever the timer said, beside one on its way: two that ended the
    other way round left the older version in the store. One path, `write`: a room's saves go
    one after another; what a save could not write goes back to the front of what is to be
    saved, and is tried again after 1 s, doubling to 30 s; `flush()` and letting a room go use
    the same path. Postgres keeps the greater version (`greatest`). `flush()` answers
    `Promise<unknown[]>` (it was `void[]`).
  - **Pages** (`@qatjs/load/pages`), D368's own: the cursors were let go whenever the first page
    began to load — a `reload()` that failed left the list it showed with none, and no page
    after it could be asked. They are let go when the key changes (the list knows its key now),
    and a reload keeps them. 466 B (limit 470; +41).
  - **A contract and a schema** (`@qatjs/form/contract`), D368's own: the schema's output took
    the body's place — beside a contract, a schema of one field (zod leaves out what it does not
    name) left the contract's other fields out of what was sent. Beside a contract the output is
    laid over the body, field by field; a schema alone is still the body. 1,258 B (limit 1,260;
    +58).
  - **Not run**: any browser suite; a live Postgres.
- **D370 (2026-12-03) — The same events in every order: a search for the async packages, and the
  ten defects it found.** Three reviews found one kind of defect by changing the order of two
  events by hand; the search does it for all of them.
  - **The search.** Components (`load`, `load/pages`, `load/optimistic`, `form/offline`,
    `tanstack-query`) go through `explore()` as it is, with rules that say whose a value is ("the
    list shown is the current key's", "nothing is sent twice", "after unmount nothing writes").
    What is no component — the relay and its stores, `sync-yjs`, the vault's merge, the live hub —
    goes through `packages/test/test/orders.ts` (not published): a scenario names its steps and
    its waits (each ends ok or fails), and every order is run up to a count, then seeded walks
    (`capped` says so); a failing order is given whole and at its least. One `orders.test.ts` per
    package, eight files. A search that is capped is bounded, no proof.
  - **Found and fixed** (each order kept as a named test that fails without the fix):
    the **vault** — a device that took another's version with nothing of its own to send kept
    only the agreed record, opened its older one at the next unlock, and saved it over the other
    device's writes, on the server too (no race needed: the plain order shows it); the **relay**
    — a client that closed while its room was read was joined all the same, `flush()` before a
    room was read saved it empty, a room let go during `flush()` never left memory, a save that
    `flush()` made and the store refused was not tried again; the **live hub** — a session closed,
    or a key dropped, during a resolve was still pushed its value (and the value kept as the last);
    **sync-yjs** — a message on a closing socket was still handled, and the reconnect wait never
    doubled (it began at 500 ms with every socket); **pages** — beside anything else that reads
    the key, the list's effect could run before the load's, and took the page of the key before
    for the new key (D369's test had no such reader). `@qatjs/load/pages` 492 B (limit 495; +26).
  - **Found and left** (`it.fails`, each with its order): the vault — a write made while an
    earlier save is out, then `lock()`, is lost (it needs a generation per unlock, in the path
    that holds the key); `optimistic` — two drafts out at once on one field, one refused: the
    store is left with a value the server has not (a draft knows only its own writes); an offline
    form — a request that fails while the browser says it is online, or a replay that read the
    queue before the item was in it, waits for the next `online`, submission or reload (it needs
    a timer; the entry has 2 B of room).
  - **Not run**: any browser suite; a live Postgres, real IndexedDB or Web Locks.
- **D371 (2026-12-03) — `qatjs federate check`: whether a remote's new build fits a shell's, said
  before the deploy and by what the shell uses.** The decision was made late, in the page: a unit
  the shell's core left out refused at boot, and a contract whose hash moved at all held back by
  the live switch — an optional prop added and an event the shell listens to removed looked the
  same.
  - **The command**: `qatjs federate check --shell <build> [--remote <build>]… [--running <build>]
    [--json] [--strict]`. A line per finding — `compatible`, `incompatible`, `unknown` — and a
    result per remote; exit 0, 1, and 2 for a build that could not be read. What cannot be
    followed (a `<Dynamic>` element, spread props, a type named and not resolved, a manifest
    without the facts) is `unknown` with its place, never compatible; `--strict` makes it fail.
  - **What is written for it** (optional additions to `qat.json` v1; the boot reads none): a
    shell's `consumes` — the remotes' elements it uses, the props it passes and the events it
    listens to, with their places, and each remote as it was read at the shell's build; a
    remote's `"required": true` on a prop that cannot be left out, and `"facts": 1`. The
    `required` mark moves a remote's contract hash once: the live switch holds such a remote
    once after it is rebuilt.
  - **One rule for units**: `leftOut` (`@qatjs/federate/units`), asked by the boot and by the
    command. The shell's inline boot is 21 B gzip larger; the budgeted entries did not move.
  - **Not done**: the live switch still holds on any contract change (a remote's build could say
    "additive since the build before" and the switch read it: bytes in an entry with 7 B of
    room); no falling back to an earlier remote build at boot.
- **D372 (2026-12-05) — `QX-SERVER-GLOBAL`: a route function's reads are its own route's.** A
  guard on a `'client'` route that read a module-scope store was reported for every server
  route of the table (`session` … read on the server route `/about` (in src/routes.js)), though
  `/about` had no guard: the table's facts kept one set of server reads for the module, and the
  functions of every route (`runs`) were marked as server code together. `QX-SERVER-DOM` already
  asked which route a function is written on; this rule did not.
  - **The facts** (`boundary.ts`): a read inside a route function is kept under that function —
    `runReads` (function start → the imported names it reads) and a global's `runs` (the route
    functions of its own module that read it). `reads` and a global's `read` are what the module
    reads for every route (its top-level code). Both additions are optional fields.
  - **The rule** (`modes.ts`): the table is a reader of a store for a server route when it reads
    it at module scope, or in a function of that route.
  - **Tests**: six in the modes corpus — the guard on another route (inline, named, and a load),
    the guard on the server route itself (still an error, and for that route when two render on
    the server), a store declared in the table's own module, a read at the table's module scope.
- **D373 (2026-12-05) — One copy of each `@qatjs/*` package in a build: every import of one
  resolves as the app resolves it.** An app with its own `node_modules` below the toolchain's (a
  monorepo's `apps/ssr`, installed apart from the root) answered 500 on a server route,
  `document is not defined`: the pages imported the app's `@qatjs/core`, and `@qatjs/server` —
  the toolchain's own, found from the toolchain's folder — imported the core beside it. The
  server called `setRenderer` on one core; the pages rendered with the other, still on the DOM.
  Reproduced in a fixture (`packages/toolchain/test/monorepo-ssr.test.ts`: 200 with one install,
  500 with the app's own copies) before the change.
  - **The browser's build had the same two cores**, which the report did not say:
    `@qatjs/resume`, also the toolchain's, imported the toolchain's core into the page beside the
    app's. Nothing threw; the page resumed with a core its components do not use.
  - **The rule** (`singletons.js`, `resolveQat`): in the server's build and the browser's, a
    `@qatjs/*` import resolves from the app's folder whoever imports it; when the app resolves
    none, from where it is written, as before. `@qatjs/server`'s and `@qatjs/resume`'s own files
    are the app's copy when the app has one, else the toolchain's (an app need not depend on
    either).
  - **`QX-COMPRESS-DUPLICATE`** (`qatjs compress`, an error): a build whose modules come from two
    folders of one `@qatjs/*` package — what the rule cannot make one: a package the app has
    none of, in two dependencies' own installs. Read from the build's own module list.
  - **`QX-INSTALL-DUPLICATE`** (`qatjs check`): a package installed twice where the app (the
    `node_modules` above it) and the toolchain find it. An error when the versions differ, a
    warning when they are the same — a build is then right, and `check` makes no build to say
    more. (Asked for as an error in both commands; an error for a layout the build now handles
    would fail the very app this was reported from.)
  - **routes.json is not renamed.** `mode` (the app's default mode) and `pages` (the paths
    prerendered at build) read as "the server renders nothing" beside server routes; they are
    fields of a published, versioned file (`routes/v1`) that the entry, the edge adapters and
    `--static` read, so they are described — in the schema and in docs/server.md — and kept.
  - **Not done**: `qatjs dev` was not tried in this layout (its import map is over the app's
    folder: one copy by name), nor an edge adapter's build of it.
- **D374 (2026-12-05) — What an app built on rc.5 by an outside agent met, the part that could be
  read from the report: fourteen changes.** The app (Lumen) checked, tested and built on rc.5;
  its report listed what rc.5 added and what earlier releases had left.
  - **`QX-INSTALL-DUPLICATE` is one note for an install** (D373 gave a warning a package: seven
    for one fact). The same version twice is one `info`, naming the packages and the two places;
    a package at two versions is still an error of its own.
  - **A link's type lets through what no route is checked against.** `QatHref` takes a relative
    link (`./x`, `../x`), a file (`/report.pdf`), and — in `routes.d.ts` — a route with a slash
    after it. `qatjs check` and the editor drop TypeScript's error for a string that is not a
    literal (`href={item.url}`) and for any address on a link the router leaves to the browser
    (`data-no-router`, `download`, `target`): `letThrough` in `@qatjs/language`. A union of
    attribute shapes for `<a>` was tried first and refused every link. The plain message names
    `data-no-router`. `tsc` by itself knows only the type: `href={url as QatHref}` there.
  - **`qatjs test` says what is missing**: which of Vitest and `@qatjs/test` is not installed,
    and, for a Vitest that is installed and does not load, the package it could not find
    (`vite`) — it said "Vitest … not installed" for all three.
  - **`create-qatjs --template <name>`**, and the options npm takes for its own when they are
    written before `--` (`npm create qatjs app --template shop` made the default app in silence):
    read from `npm_config_template`, `npm_config_shell`, `npm_config_remote`. `--help` through
    npm is npm's own; the usage says `npm create qatjs -- --help`.
  - **The default app** has a `build` script (it was `compress`; the templates said `build`) and
    `box-sizing: border-box`, as the templates have.
  - **The i18n checks follow `package.json#qat.lint` and `qat-ignore`**: they were pushed as
    made, so `"i18n-bare-text": "off"` did nothing (79 warnings in an app not translated yet).
  - **`<RelativeTime>` follows the clock** while it is on the page (a timer paced by the age:
    a second under a minute, half a minute under an hour, ten minutes after), in both surfaces;
    with `now` given it stays. It read `Date.now()` once.
  - **`@qatjs/form/offline` keeps what the server answered 5xx to**: a submission of an offline
    form is queued, and a replay that meets a 5xx keeps the item and stops — it was taken out of
    the queue and reported failed. The `--pwa` service worker has the same rule. The entry's
    budget is raised as measured.
  - **`<Head>`: a link's key is the link as written** (its `outerHTML`) — by `rel` + `href`,
    `x-default` and `en` of one address, an icon in two sizes, a stylesheet for two media were
    one key, and the later took the earlier out. The same link twice is still one. Listing the
    attributes cost 10 B and took the first-party total past 15.05 kB; this is 21 B under the
    entry's budget. The server's keys say the same by `rel`, `href`, `hreflang`, `media` and
    `sizes`, and are each kind's own there too (`<meta name="t">` had the title's).
  - **`@qatjs/sync-server` says once, on the server, why a join was refused** when `attach()` was
    given no `onJoin`. Nobody joining without one is the decision (14 D, H3) and stays.
  - **`ws` 8.23.1** (GHSA-37g9-w4hg-h9qr) in the toolchain and the relay; `happy-dom` 21.0.4 for
    the tests. `pnpm audit --prod`: none.
  - **Docs**: `on:escape` is a keydown on the element — focus is in it — with what a card that
    closes on Escape does, and the window's listener for Escape anywhere (the behaviour is kept:
    the components of `@qatjs/ui` layer on it, the inner closing first).
  - **Kept as decided**: a form's `validate` is synchronous (the dev error says so, D356);
    routes.json's field names (D373); TypeScript 7's tsserver loads no plugins (D233: the
    editor's `.qx` support is `qatjs lsp`).
  - **Not done — the report names them in a few words, without a case to run**: the dev
    server's empty compile cache and route badge; a store's hydration, U+E000 and listeners; the
    TanStack adapter's `fetchStatus`; the Angular bridge's version; `federate check` saying
    unknown; the vault's twelve words and IV check; sync-yjs's RangeError and epoch; a Vue
    island's load line; the federate override token. The `latest` dist-tag (rc.2) is the
    owner's to move.
- **D375 (2026-12-05) — The second report of the app built by an outside agent (Lumen: a shell
  with React, Vue and Angular remotes, a server-rendered app beside it, a vault app, sync), item
  by item on rc.6.** Each was run first; where the report's cause was not the cause, the entry says so.
  - **`qatjs <command> --help`** prints that command's own part of the usage, exit 0 (it said
    "unknown option --help").
  - **The dev transform cache** keeps a result by the file's time *and size*, never for a file
    with nothing in it, and not when the file changed while it compiled. An empty module read in
    the middle of an editor's save stayed for the finished file when both writes fell in one tick.
    (The report's disk cache was already keyed by the content; only the memory one was by time.)
  - **The dev corner note** is hidden and shown with Alt+Shift+B, kept for the origin.
  - **`store()`**: a text of the state that starts with U+E000 is written with the mark twice and
    read back as itself (it came back an invalid Date). *Kept*: the storage is read as `store()`
    is called — "`persist` hydrates on creation" is the spec, and a later hydrate is bytes in an
    entry of the 15 kB total; the listener of a module-scope store lives as long as the page, a
    scoped store's goes with its owner (tested). Both are said in docs/state.md.
  - **`ref={variable}`** is an assignment by the element to the type check (the `.qx` shadow):
    `let el: HTMLDivElement` was "used before being assigned", and one that starts as `null` was
    `never` in every closure. A variable of another element's type is still an error. `.tsx` is
    read by TypeScript as written: docs/tsx.md says to declare it without a start value.
  - **`on:escape`** stays a keydown on the element (the components of `@qatjs/ui` layer on it);
    a form that listens on the window would be new grammar — the owner's to decide.
  - **`@qatjs/tanstack-query`**: `loading`, `data` and `error` read before the query's effect has
    run (a component's setup, a server render) threw on `fetchStatus`; the query is then pending.
  - **`@qatjs/bridge-angular`** takes the zoneless provider by the name the installed Angular has
    (`provideZonelessChangeDetection`, or the experimental one of 18–19) and says an Angular with
    neither by its version. Not run against Angular 19: the workspace has 22. The declaration of
    `bridge-react` in the Vue and Angular bridges' `dist` is not stray: their own declarations
    re-export `define` and `tagOf` from it.
  - **A React remote's expose** is the export `export` names, else the file's default, else its
    one exported component (the wrapper imported the default: MISSING_EXPORT for
    `export function Rating`); a name the file does not export stops the build with what it has.
  - **The dev import map** wraps each entry of a dependency as what it is. A package with one
    CommonJS entry had all of them wrapped as CommonJS, and an ESM entry then failed at load:
    "Cannot destructure property 'Observable' of 'm'" — reproduced with that message in a fixture
    package. (rxjs itself is not classed so in this workspace; in the report's app some entry of
    it, or of what re-exports it, was.)
  - **`qatjs compress` writes what `qatjs federate` does into qat.json** — the build's id, the
    contract, `consumes` — so a shell built by its `build` script checks against its remotes
    (every one was "unknown").
  - **A vault in a federation shell** stays refused (Phase 14 C); docs/vault.md says why, and
    the layout that works: the vault's own app on its own origin, asked through `postMessage`.
  - **The vault's claims**: escrow is "not a 2-of-3 threshold scheme" wherever it was called 2 of
    3 — the recovery code is the root and opens the vault alone; a nonce's uniqueness is said to
    rest on its 96 random bits, the page's record of what it issued being a check beside it. No
    Shamir sharing: the vault has no arithmetic of its own, by its design.
  - **`qatjs-sync-server`** does not start without `--allow-all` (it started, and closed every
    join with 4003), and says how to check a session in one's own server. `attach()` without
    `onJoin` still lets nobody join.
  - **`@qatjs/sync-yjs`**: a large update is encoded in pieces (all its bytes as the arguments of
    one call was a RangeError at 400 kB); the join carries the room's epoch, and a relay that is
    another one is given the document again (a client that joined after a restart did not get it).
  - **A federation override** names this machine only (`localhost`, `127.0.0.1`, `[::1]`): the
    token is in the page, so a link could point a remote at any server, and the browser kept it.
    An `origins` list was written and taken out again for its bytes in the boot.
  - **A form's path**: `constructor` and `prototype` are refused like `__proto__` —
    `constructor.prototype.x` wrote `Object.prototype` (reproduced).
  - **`@qatjs/report-sentry`**: `beforeSend` is awaited and given Sentry's hint; an async one's
    promise was sent as the event.
  - **`QX-INSTALL-DUPLICATE`** is said only for copies at different versions.
  - **The toolchain**: `qatjs repro --out` outside the app counts the app's path from where the
    test really is (the temp folder is a link on macOS: the path named `/private/Users`);
    Playwright is an optional peer, and its absence says what to install; a read of `process`
    behind `typeof process` (lib0) is not `QX-COMPRESS-NODE-GLOBAL`, and a Node-only `.cjs` export
    is left out of the dev map without a word; `qatjs migrate`'s note reads the app's nearest
    package.json for `@qatjs/core` (it read `<dir>/package.json` for a dependency called `qat`).
  - **`@qatjs/devtools`**: `snapshot()` in a build that registered nothing says so once, with
    the flags that make one (`--report`, `--devtools`).
  - **A README at the repository's root** (there was none; GitHub showed docs/README.md).
  - **Kept as decided**: a form's `validate` is synchronous — awaiting it, with a pending state,
    is 100 B or more in `@qatjs/form`, and the first-party total has none to give; routes.json's
    field names (D373); TypeScript 7 loads no plugin, and the editor's support is `qatjs lsp`
    (docs/dev.md); the Vue island's load with an empty source is the server render's place among
    the page's loads, said in its comment.
  - **Sizes**: the first-party total is 15.09 kB, its budget raised from 15.05 to 15.1 kB — 25 B
    for the store's mark and 18 B for the override's rule. Raised as measured: `@qatjs/federate`
    2110 B, `@qatjs/form/contract` 1280 B, `@qatjs/sync-yjs` 1140 B, `@qatjs/bridge-angular/mount`
    850 B (the provider's two names and the error).
- **D376 (2026-12-05) — The four of D375 left to the owner, done on the owner's word ("do them
  all; raise the bytes where it takes them").**
  - **A form's `validate` may answer later.** A promise is awaited: `f.checking[name]` is true
    and `f.valid` false meanwhile; the rule is asked once for a value of its field (every check
    of the form would have asked the server again), and when the value changes first the older
    answer is dropped and the `signal` it was given — a third argument — aborted. `submit` waits
    for the answers still out, `submitting` true meanwhile. A check that rejects is the field's
    error, in the failure's words. `@qatjs/server/form` awaits the same rule for a submit without
    JavaScript. The dev error of D356 ("is async, so it always passes") is gone with its cause.
  - **`|window`**, a modifier: the listener is on the window from mount to the owner's end —
    `on:escape|window`, `on:keydown|window|key:Ctrl+k`, `on:resize|window` — with the other
    modifiers, the element still the handler's second argument. Not on a pointer gesture
    (`QX-MODIFIER-PLACE`). `on:escape` without it is as it was: the components layer on it. It
    is the grammar's first addition since the freeze of Phase 2, and an addition only.
  - **`hydrate(store)` and `dispose(store)`** from `@qatjs/store`: the storage read again and
    taken as at creation; a module-scope store's listener removed and its saving stopped. The
    storage is still read as `store()` is called — the spec's "hydrates on creation" — so a store
    is never without its saved state between its creation and its first read.
  - **Sizes**, raised as measured: `@qatjs/form`, `@qatjs/store` and the first-party total.
- **D377 (2026-12-06) — The kinds of fault of D373–D375, looked for in the places nobody
  reported.** The owner's question after rc.7: are there more of the same kind. By kind:
  - **Two copies of a `@qatjs/*` package (D373).** Found, in `qatjs test`: `@qatjs/test` (and its
    `@qatjs/devtools`) import `@qatjs/core` from where they are installed, an app's components
    from the app. Hoisted above an app with its own core, `render` made its root with one core
    and the component registered `unmount` with the other: it never ran (the click still updated
    the page, so a simple test passed). The plugin now aliases every export of every `@qatjs/*`
    package the app resolves to the file it resolves, and sends itself and its devtools through
    Vite so the aliases reach their imports. Aliases, not `resolveId`: Vitest's runner resolves a
    bare import without asking a plugin, and an alias's `customResolver` is deprecated in Vite.
    Hardened, in `qatjs dev`: the import map holds one URL a name already; which copy was the
    first dependency to name it — now the app's. Looked at and left: `qatjs preview` (the built
    entry holds its own copies; `withLive` keeps no module state), `compress`'s read of `BOOT`
    (a constant; a version skew is QX-INSTALL-DUPLICATE).
  - **A cache keyed by a file's time alone (D375's dev cache).** The gzip caches of `qatjs
    preview` and `@qatjs/server/node`'s `serveStatic`, and the dev size view's modules: the size
    is in the key now.
  - **Looked for and not found.** A spread of a large array into `String.fromCharCode` (the one
    left, `@qatjs/server/styles`, is bounded at 6000 characters); a key of a request written
    into an object (`@qatjs/server/form` writes the schema's keys only; `@qatjs/core/sync`
    refuses `__proto__`); a diagnostic that passes the project's lint level by (the env and
    policy passes push theirs as made: errors of the build's own inputs, left so).
- **D378 (2026-12-06) — A look over everything after rc.7, on the owner's word ("check
  everything, fix what is wrong, say what would be better").** Measured first: the suite (333
  files, 6360 tests) green; an app made by `npm create qatjs` from the registry — and one from
  `--template shop` — installs, checks, builds, serves in dev and in preview, renders on its
  server and runs `qatjs test`; a dev server refuses `.env` and answers a path above its root
  with the app's page.
  - **The templates are translated.** `locales/az.json` of each was every value `TODO` (D252:
    "left to translate"). What a new user met: 43 warnings from the first `qatjs check` of the
    shop, and `TODO` on every label once the language menu was used. The three catalogs are
    written in Azerbaijani; `check` on a new app reports nothing; the test holds each translation
    to its English's parameters. D252's point — showing what an untranslated message looks like
    — is in each README instead: a message you add is `TODO` until written.
  - **The nightly benchmark was red every night since the launch**, for the runner and not for
    Qat: one row in twelve a few percent over by chance (1.051, 1.053, 1.082 — a different row
    or none each night), and the chunked creation's task at 15–30 ms where the limit is the
    8 ms of a developer's machine. A red that is always there hides the night it is real. A time
    row over its budget is now measured once more with twice the samples, and that measurement
    decides (both are printed and kept); the chunked creation passes under 8 ms, or — on a
    slower machine — under a quarter of the same machine's unchunked creation (4.6× here, 4.9–
    5.2× on the runner). The budgets themselves are as they were.
  - **Windows, Node 24**: a test worker ran out of memory (exit 134, then `spawn UNKNOWN`), the
    two jobs red since the launch. Each of the two workers is given 6 GB. Not yet seen green:
    the matrix has to run.
  - **Left to the owner: when the full matrix runs.** D235 held it to phase tags and the hand
    "until the repository is public". It has been public since 2026-11-29; no phase has closed
    since, and seven release candidates went out with Windows, the Node versions and the shop
    end to end last run on the 29th. A nightly run would close that; it is the owner's rule to
    change.

- **D379 (2026-12-06) — the full matrix, run twice after D378.** Run by hand (D235's rule is as
  it was). Of 22 jobs: 17 green, then 18.
  - **Node 22.12**: one differential row needs Node's own type stripper, which 22.12 has not:
    skipped there (D378's last commit). Green in the second run.
  - **The dev cold start** was over its limit once (109 ms against 105). The gates print what
    they measure now: 56–84 ms on Linux in the second run, against 55–70 calibrated on
    2026-11-28. A slow runner, not a drift; nothing changed. If it comes back, `calibrate.yml`
    is the way, by hand.
  - **`packages/vault/test/orders.test.ts`**, red on Node 24 Linux, then on Windows under Node 22
    too: "the scenario is not the same each run", or a version one behind. Counting a
    response's body read (D378) was not it. The test's `quiet()` — "nothing is on its way" —
    stopped after 5000 turns of the event loop whether or not anything still was: 64 ms on a
    laptop, and a WebCrypto call waiting for a thread on a loaded runner takes longer. The step
    ended before the write it had started. It waits for as long as something is on its way now,
    and throws after 30 s of that instead of going on. The second failure of the same file
    ("Cipher job failed") was the first one's: a search that stops halfway leaves saves going,
    and they reach the next test's server. Not reproduced here (a delay put into each WebCrypto
    call slowed the search past its time before it showed anything): the matrix decides.
  - **Windows, Node 24** (open): a worker exits 134 with "Zone Allocation failed — process out of
    memory" about a second after it starts a file that loads TypeScript's classic API
    (`packages/language/test/corpus.test.ts`, `packages/qat/test/secret-types.test.ts`), its
    heap at 80 MB. That is the machine refusing memory, not V8's heap limit: D378's 6 GB for
    each worker changed nothing (one of the two jobs green in the first run, neither in the
    second) and is taken out. Node 22 on the same runner passes. What would be tried next, each
    a change to the workflow and so proposed, not made: a larger page file on the Windows
    runner, or one worker under Node 24 there.

