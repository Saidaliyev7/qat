# Qat — Phase 8 prompt: program graph, devtools, replay, budget — plus Phase 7 carry-overs

Read first: `qat-main-prompt.md` (Phase 8 in §12), `qat-additions-prompt.md` §6.3 (the full Phase 8 spec; it wins over the main prompt where they differ), `DECISIONS.md`, the Phase 7 final report. Phase 7 is accepted with the carry-overs in Part A. Do Part A before Part B; inside Part B, the program graph (B1) is complete and tested before any other item starts, because every other item reads it.

Budgets are unchanged and now effectively full: core 4,135 / 4,150 B, `qat` package 6,489 / 6,500 B, router 2,876 / 2,900 B, `@qat/resume` 2,500 / 2,500 B, `@qat/server` 7,998 / 8,000 B, first-party total 14,907 / 15,000 B. **Phase 8 adds zero bytes to core, `qat`, router, resume, server.** All new runtime code lives in new entry points or `@qat/devtools`, imported only where used; dev-only code is stripped from `compress` output and the stripping is tested. Any item that cannot meet this stops and reports instead of borrowing bytes.

---

## Part A — Phase 7 carry-overs (do first, report separately)

**A1. Incremental compress: 0.69 s → ≤ 0.5 s on the scale app, one-file change.** The bottleneck is known: Rolldown relinks all 1,106 chunks. Remedy order applies — algorithm first: do not hand Rolldown modules whose chunk's content hash is unchanged in the manifest; emit those chunks from the previous build's output (the deterministic-build guarantee makes this safe — identical input, identical bytes). Only the changed chunk set and its dependents go through link. If Rolldown's incremental/persistent-cache API is available in the pinned version, evaluate it against this approach and record the choice. Worker pool second, Rust never for this item. Gate: ≤ 0.5 s warm, clean build not slower than 3.17 s by more than 5 %, output byte-identical to a clean build (test).

**A2. Seed size: measure with an async fixture, verify the diagnostic.** `/big/fixed` delivers data synchronously, so `stream: 'deferred'` has nothing to defer and the seed is 200 kB. Add `/big/async` (same rows, loader resolves after `await`) and report its seed; the ≤ 50 kB target applies to it. Then confirm `QX-RESUME-LARGE-SEED` fired for `/big/fixed` — if it did not, the diagnostic is broken and must be fixed; if it did, keep the sync case as a documented limit ("a load that is already resolved at render time is seeded, not streamed") with a hint in the diagnostic's message. Add `QX-RESUME-STRUCTURE` output for both routes to the report.

**A3. Edge adapter decision.** Per-request context uses `node:async_hooks` (AsyncLocalStorage), so the edge adapter lacks JS-free forms and federation SSR. Decide and record in `DECISIONS.md`, choosing the first that holds:
- (a) Cloudflare `nodejs_compat` / Vercel Edge provide AsyncLocalStorage in the pinned runtimes → use it, test both features on the edge in CI, done.
- (b) Otherwise: document the limit on the server page ("edge: client-rendered forms, federation resolved on the client"), make `preview --target edge` emit `QX-EDGE-NO-ALS` (info) listing the affected routes, and do not introduce explicit context passing — the API cost is not worth an edge-only gain.

**A4. `check --json` schema break.** The output changed from an array to an object. Add `schema: 1` to the object (the Phase 7 rule: every output carries `schema`/`version`), accept `--json=0` returning the old array for one minor, document the change in CHANGELOG under "breaking", and make this the first entry in the `qat upgrade` ledger (Phase 11 will ship the codemod runner; the ledger starts now).

**A5. Windows in CI.** Add `windows-latest` to the matrix for: build, typecheck, unit tests, `qat dev` smoke (start, one transform, HMR message), `qat compress` of `examples/shop`, LSP test suite, `vsce package`. Fix what breaks (expect path separators, case-insensitive FS, line endings in golden files, `graph.json` path ids — see B1, which must use forward slashes). Deterministic-build comparison stays Linux + macOS; add Windows to it only if it passes without special-casing.

**A6. Size headroom rule.** Record in `DECISIONS.md`: from Phase 8 on, the frozen packages (core, `qat`, router, resume, server, head) accept only net-zero-or-negative changes; a feature that needs bytes there is either a new entry point or a stop-and-report. Add the rule to `CONTRIBUTING.md` and to the size CI message.

**A7. ROADMAP.** `qat-additions-prompt.md` is final for Phases 8–13; commit it and regenerate ROADMAP. The test passes again.

---

## Part B — Phase 8

### B1. The program graph — first, alone, fully tested (spec: additions §6.3 first item)

Deliver exactly what §6.3 specifies: `dist/graph.json` in `compress`, `.qat/graph.json` in `dev` updated incrementally per transform, `schema`/`version`, stable ids (forward-slash path + declaration name, never positions), cross-file edges resolved, source spans on every node, handler write sets and call sets, the value-abstraction attribute, a per-route slice ≤ 2 kB gzipped, `@qat/graph` reader (`readers`, `writers`, `reach`, `diff`), `qat graph` CLI with table and Mermaid output, runtime ids joined with `__qat.explain`.

Rules:
- The graph is produced from the compiler's existing analysis; no second parser, no re-analysis. If a needed edge is not in the compiler today (cross-file emit→handler, store field readers across modules), add it to the compiler's analysis once and have both the compiler and the graph use it.
- Record in `DECISIONS.md`: *every tool from Phase 8 on reads `graph.json`; none derives structure from source on its own.* Refactor `check --unused`, inlay hints and `__qat.explain` (Phase 6) to read from the graph where they currently walk the AST themselves, if that is a net simplification; otherwise leave them and note why.
- Cost gate: ≤ 5 % added to `compress` on the scale app, ≤ 1 ms per single-file `dev` transform, measured in the regression gate.
- Tests as listed in §6.3, plus: Windows path ids identical to Linux; a `.tsx` and a `.qx` component with the same content produce isomorphic subgraphs (ids differ only by file).

Report B1 on its own before continuing: node/edge counts for `examples/shop` and the scale app, slice sizes per route, cost numbers.

### B2. Snapshot, restore, `report()` (spec: additions §6.3)

As specified: `snapshot()`/`restore()` in `@qat/devtools`, covering every global and scoped store, the `load` cache, router state including `keep` instances, form values, `<Head>`; `qat replay snapshot.json`; `report()` with the last 50 `onError` entries and a redaction hook; a "load snapshot" button in the panel. Additions for this phase:
- The snapshot schema lists signals by graph id, so a snapshot is readable against `graph.json` and survives a rename-free rebuild.
- Snapshot formats are **writable**: a devtools edit of a signal value is a snapshot patch applied through `restore`, not a direct write — this keeps the door open for a future visual editor without designing it now.
- Vault/secret awareness is reserved: the schema has a `redacted: [ids]` field from day one so Phase 13 does not need a schema bump.

### B3. Action log → replay → test (spec: additions §6.3)

As specified: ring buffer of user-originated signal writes (200 entries, ≤ 64 kB), `qat replay bug.json` restoring the snapshot and replaying with timing, pause on first `onError`, `--to-test` emitting a Playwright test marked for review. Additions:
- Entries reference graph ids and the originating handler node, so the generated test asserts on the nodes the handler's write set names, not on a DOM diff of the whole page.
- Add `qat repro <bug.json>`: the pure-runtime form — replays in happy-dom without Playwright, asserts the final signal values, writes `tests/repro/<n>.test.ts`. This is the format Phase 9's `--explore` will emit; design it so that a sequence file is the same shape in both.
- Redaction applies to action values.

### B4. `qat budget` (spec: additions §6.3)

As specified: one table per route joining build numbers (chunk set size, `page(p, { budget })`) with field p75 LCP/INP/CLS from the configured vitals endpoint; `--fail-on build|field|both`; live in the Routes panel. Additions: the build side reads `graph.json` route→chunk edges; the table carries `schema: 1`; a route with no field data shows `—`, never fails on absence.

### B5. Devtools panel (main prompt Phase 8, reduced to what the graph makes cheap)

Browser extension plus an in-page panel (same code, `qat dev --devtools` opens it in a drawer), all reading `graph.json` + runtime ids:
- **Signals**: live graph, "which effect touched this node", subscriber counts; cold/large signals marked.
- **Explain, element-first**: click any element → bound signals → derived chain → last writer (from the action log) → source span, as a tree. `form` validators report a reason (`validationMessage`), so "why is this disabled" bottoms out in the failing constraint.
- **Resources**: per owner, open listeners/timers/observers/sockets created in `mount`/`effect` (the runtime already tracks disposables); count must not grow across repeated navigation of `examples/shop` — this is a test, and a dev-time warning `QX-RESOURCE-GROWTH` when an owner's count rises across three disposals.
- **Stores**: time-travel over the action log; edit a value (through B2's patch).
- **Loads**: cache inspector (keys, age, pending, stale).
- **Federation**: remotes, versions, scopes, which shell imports what (from graph edges).
- **Routes**: chunk table with sizes and the B4 budget table.
Panel code is not counted in any app budget; it must not be reachable from a `compress` build unless `--devtools` is passed.

### B6. Docs and examples

- A "Debug" docs page: explain → snapshot → replay → test, with `examples/shop` screenshots; the Windows note; the `check --json` schema note.
- `examples/shop` gains a `report()` button in dev and one recorded bug file in the repo used by the replay tests.

---

## Definition of done

- Part A: A1 ≤ 0.5 s measured; A2 numbers for both fixtures and the diagnostic verified; A3 decision recorded with CI evidence; A4 `schema: 1` + `--json=0` + ledger; A5 Windows green for the listed jobs; A6 recorded; A7 ROADMAP green.
- B1 reported separately with counts and cost; B2–B5 all reading the graph; resource-growth test green on shop; replay/repro round-trips on the recorded bug; `compress` output contains no devtools code (test).
- All budgets unchanged to the byte; regression gate green on Linux, macOS, Windows.
- Report: per item, what was built, what was measured, decisions taken (with D-numbers), open issues, and the list of my pending decisions.
