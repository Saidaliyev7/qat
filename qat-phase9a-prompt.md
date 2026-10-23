# Qat — Phase 9a prompt: backend contracts (api, forms, policy, i18n, adapters)

Phase 9 is split in three: **9a** (this prompt — talking to the backend), **9b** (event layer, `qat/ui`, templates), **9c** (the test family: reactive-graph tests, golden states, `check --impact`, `migrate --map`, `invariant` + `check --explore`). Each has its own prompt and report; 9b starts after 9a is accepted. Read first: `qat-main-prompt.md` §12 Phase 9, `qat-additions-prompt.md` §6.4 (wins where they differ), `DECISIONS.md` D188–D219, the Phase 8 final report.

**Standing rules, unchanged.** Zero bytes in the frozen packages (core, `qat`, router, resume, server, head, store, load, form, federate); every new runtime piece is its own entry point, imported only where used, with its own limit stated in this prompt. Every tool here reads `graph.json` through `@qat/graph`; none parses source on its own. Remedy order: algorithm → worker → never Rust for anything in this phase. Semantic changes made for bytes are listed and tested.

**Report format, now the standard for every phase.** Open with what was not measured cleanly (load at measurement, platforms not run, anything waived). Then: a "what was built" table (item, built, measured, D-numbers); a gates table (measure, result, gate, status — `raised, as measured` is its own status, never hidden under `met`); per-stage timings for any cost gate; the questions I asked, each answered with a number; open issues and carry-overs with their target phase. Record the 1-minute load in every result file. Before measuring gated numbers, say so, so the machine can be left alone.

---

## Part A — carried from Phase 8

**A1. Island tail (first item; it touches `@qat/server` only).** In the quiet SSR run, island-mode `/p500` p95 was 44.7 ms against 15.6 ms in server mode with the same p50; 21 of 200 samples slow vs 8; no leak, no mark-compact, GC not the sole cause. Profile: `node --cpu-prof` on the `compress` build, load < 1, island mode `/p500`, 200 requests after 50 warm-up, same data; compare slow (> 30 ms) against normal samples by self time, call counts and GC share; add `--heap-prof` if allocation dominates. Expected causes in order: island boundary extraction per request (belongs in the route slice at build), seed partitioned per island by walking all state (one pass with the signal→island map from the graph), per-island HTML buffers copied on join (one output stream, inline markers), per-island CSS collection. Principle: everything island-specific is known at build and is not computed per request. Fix the cause found. Gate: island p95 ≤ 1.3 × server p95 on the same run, p50 unchanged, HTML byte-identical before and after, zero bytes in frozen packages. Attach both profiles.

**A2. Graph store gate.** The one-file store build gate was raised to 5.3 % under load. On the first quiet run of this phase (load < 1, 5 runs, median), re-measure it; if ≤ 5 %, lower the gate back and record it.

---

## Part B — 9a items (spec: additions §6.4; details below add to it)

### B1. `qat api` — typed client from an OpenAPI document

- Input: a file (`qat api ./openapi.json`) or a URL (`qat api https://host/swagger/v1/swagger.json`). OpenAPI 3.x natively; Swagger 2.0 converted with a warning. YAML accepted. A URL that needs auth takes `--header "Authorization: Bearer …"` or `QAT_API_TOKEN`; tokens are never written to disk.
- The source is recorded in `package.json#qat.api = { source, out }`; `qat api` with no arguments regenerates. Output is committed TypeScript under `out` (default `src/api/`): one namespace per tag (`api.users`, `api.orders`), one function per operation with typed params, body, response and a typed error union from the declared responses; `AbortSignal` threaded through; `fetch` only, no runtime dependency. Generated code carries `schema: 1` in a header comment and the source document's hash.
- `load` consumes it directly: `load(() => api.users.get({ id }))` infers the data type; a cache key is derived from operation + params unless `key` is given. `mutate` likewise.
- `qat check --api-drift`: fetches the source (or reads the file), compares the hash, and reports `QX-API-DRIFT` with the changed operations and the components that call them (from the graph). CI-safe: no network unless the flag is passed.
- Optional dev-only response validation: `qat api --validate` adds a dev-mode check that each response matches its schema and reports `QX-API-CONTRACT` with the path; stripped by `compress`.
- Tests: a corpus of 12 real OpenAPI documents (NestJS, .NET, Spring, FastAPI, Go/oapi-codegen, Rails, Laravel, Stripe-style, a 2.0 document, one with `oneOf`/discriminators, one with circular refs, one with binary uploads); generated clients type-check; `load` inference; drift report; the auth header never persisted.

### B2. Forms from the contract

- `form(api.users.create)`: fields, required/optional, string length, number ranges, enums, formats (email, date, uuid) from the operation's request schema; validation messages mapped to native Constraint Validation; submit calls the operation with the typed body; 422 problem-details errors mapped back to fields by JSON path.
- `QX-FORM-SCHEMA-DRIFT` when the regenerated contract changes a field used by a bound form: required added, type changed, field removed, enum member removed — with the form's file and the field. A form field with no counterpart in the schema is `QX-FORM-UNKNOWN-FIELD`.
- Standard Schema: `form({ schema: zodSchema })` and `form(api.users.create, { schema })` (contract first, schema refines); messages mapped the same way.
- Tests: each constraint kind; drift per change kind; 422 mapping including nested paths; a zod and a valibot schema; `examples/shop` checkout bound to a generated contract.

### B3. `@qat/policy` — compile-time permissions (entry point, ≤ 300 B)

- `policy.json` (or OpenAPI security schemes via `qat api`) declares permissions; `can('orders.cancel')` is typed against it and an unknown name is a compile error with the nearest match; `{if (can(…))}` is an ordinary block. The runtime `can()` reads a `provide`d resolver, so any auth backend fits.
- `qat check --policy`: per route and per component, which permissions are used, which declared permissions are unused, which routes are reachable without any — JSON and Markdown.
- Tests: unknown permission error, resolver swap, the audit output on `examples/shop` with three roles.

### B4. `qat/i18n` (entry point, ≤ 600 B runtime; ICU messages compiled at build)

- `t('checkout.title')` typed from the catalogs (`locales/<lang>.json`); a key missing in any configured locale is a compile error naming the locale; ICU plural/select compiled per message, no runtime parser. `qat i18n extract` writes new keys into every locale with `TODO` values.
- `QX-I18N-BARE-TEXT` (warning) for bare text nodes in `.qx`/`.tsx` JSX when i18n is enabled; `i18n-ignore` per element. Locale is a signal (`provide`d); switching re-renders only bound nodes.
- Audience/locale splits from Phase 7 (§6.2.1) pick up the catalogs: each locale chunk carries only its messages.
- Azerbaijani is the first non-English locale in `examples/shop` and the docs; plural rules verified for `az`, `en`, `ru`, `tr`.
- Seeing the text behind the key (the oldest i18n pain): (1) LSP inlay hint after `t('key')` showing the current locale's text; hover shows every locale in a table with missing ones marked; (2) dev-only key overlay (a devtools toggle): hover any translated text to see its key, click opens the `.qx` call and the locale line; (3) optional default text as the second argument — `t('checkout.title', 'Ödəniş')` — written into catalogs by `qat i18n extract`, with `QX-I18N-DEFAULT-DRIFT` when the default and the catalog diverge.
- Tests: missing key per locale, ICU plural/select, extract round trip, bare-text warning and ignore, locale chunk sizes, inlay hint and overlay on the shop, default-drift diagnostic.

### B5. Error adapters and manifests

- `@qat/report-sentry` and `@qat/report-otel`, each ≤ 200 LOC, source-map-aware `.qx` stacks, wired through `onError`; `report()` from Phase 8 attaches as context when present.
- `custom-elements.json` emitted by `qat federate` and `define()` for every exposed component (name, props with types, emits, slots), validated against the Custom Elements Manifest schema.
- Tests: a thrown error in a `.qx` component shows the `.qx` line in each adapter; the manifest validates and loads in Storybook's web-components preset.

### B6. Docs

- "Backend" docs section: `qat api` (file and URL, auth, drift, validate), forms from the contract, policy, i18n, adapters. Every example compiles against `examples/shop`'s generated contract (docs-as-tests, same as Phase 8's debug page).

---

## Definition of done

- A1 gate met with profiles attached; A2 re-measured.
- B1 corpus (12 documents) generates and type-checks; drift and validate demonstrated on the shop.
- B2 drift diagnostics per change kind; shop checkout on the contract; zod + valibot.
- B3 audit on the shop; B4 shop and docs in `az` and `en`; B5 both adapters and the manifest validated.
- Frozen packages unchanged to the byte; new entry points within their stated limits; `compress` output contains no dev-only validation code (test).
- Report in the standard format above; carry-overs for 9b/9c listed.
