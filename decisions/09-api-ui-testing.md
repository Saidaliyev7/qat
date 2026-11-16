# Decisions · Phase 9 — `qat api`, policy, i18n, qat/ui, testing

Part of the record that [DECISIONS.md](../DECISIONS.md) indexes: CI, the design tokens, components, templates, graph tests, invariants. Oldest first; every
entry is as it was written.

## Phase 9 — `qat api`, policy, i18n, qat/ui, testing

- **D224 — Phase 9a A1 and A2** (owner's Phase 9a prompt, 2026-10-23; Phase 9 is split into 9a
  backend contracts, 9b events and `qat/ui`, 9c tests).
  - **A1, the island tail: not reproduced, and no island cost to remove.**
    - **The profile** (`benchmarks/scale/island-tail/profile.mjs`): an in-process CPU profile of
      the `compress` build, `/p500`, 200 requests after 50 warm-ups, each request's start and end
      recorded, slow (> 30 ms) against normal by self time and GC share. Load was 1.9–4.2, not the
      < 1 asked for.
    - **Results** (`results/phase-9a-a1-{server,island}.json`, profiles `.cpuprofile.gz`):

      | mode | p50 | p95 | slow / 200 | GC share |
      |---|---|---|---|---|
      | server | 13.6 ms | 20.9 ms | 0 | 0.175 |
      | island | 13.0 ms | 20.1 ms | 0 | 0.174 |

    - **Gate met:** island p95 is 0.96 × server p95 (gate ≤ 1.3 ×); p50 is unchanged; the HTML is
      byte-identical to server mode's (401,123 B). No code changed.
    - **Why there is nothing to fix:** the island-specific work, `markRanges` and the purity walk,
      costs 0.019 ms per request. On the scale app, island mode marks no component pure (every one
      is interactive), so its HTML equals server mode's. D218's 44.7 ms p95 was a 20-sample p95, its
      19th sample, taken while builds loaded the machine.
    - **Open, for the record:** the scale app does not exercise pure islands. A fixture with
      non-interactive components would measure island extraction itself; it is not a gate today.
  - **A2, the graph store gate: not re-measured cleanly.** This machine's idle load is about 2 (the
    editor, Spotlight), never < 1. A run at load 6–9 (`results/phase-9a-a2-graph.json`) gave
    store +7.9 %, clean +5.0 %, and leaf +12.5 %, which is noise at that load. The store gate stays
    5.3 %. The re-measure moves to the first quiet window of this phase, recorded in the report as
    not measured cleanly.
- **D225 — Phase 9a B1 `qat api` and B2 forms from the contract.**
  - **B1, the client.** `qat api <file | URL> [--out src/api] [--header …] [--validate]`
    (`packages/toolchain/src/api.js`).
    - **Input:** OpenAPI 3.x as it is; Swagger 2.0 converted with a warning (`QX-API-SWAGGER2`);
      JSON or YAML (the toolchain gains `yaml@2.9.1`, already in the store).
    - **Auth:** a URL's token comes from `--header` or `QAT_API_TOKEN`, is used for the request
      only, and is never written (tested by grepping every file for it).
    - **Recorded:** `package.json#qat.api = { source, out, validate? }`; `qat api` alone
      regenerates.
    - **Output:** `out/index.ts`, committed:
      - one namespace per tag, one function per operation;
      - typed params (required ones required), body, response and error union (`ApiError<E>`,
        `ErrorOf<'users.get'>`), the load's `{ signal }` accepted as the second argument;
      - `fetch` only (`configure({ base, headers, fetch })`);
      - a header with `schema: 1` and the source's sha256 (keys sorted).
    - **Names:** framework operationIds made readable (`UsersController_findOne` → `findOne`),
      else method and path. A reserved word is fine as a property (`api.default`).
    - **`load` keyed by operation** (compiler, zero runtime bytes):
      `load((c) => api.users.get({ id }, c))` with no `key` gets `key: () => ['users.get', { id }]`.
      It applies to `api.<tag>.<op>` with `api` imported from the app; a written key wins.
      `mutate` needs no key and has none.
    - **The program graph:** the generated module's operations are nodes of the new kind
      `operation` (graph v2 enum, additive), and handlers' and loads' calls to them are `calls`
      edges. `qat check --api-drift` reads them for `QX-API-DRIFT`, one per added, removed or
      changed operation (its expanded types compared), with the components that call it. It is the
      only check that fetches, so it is CI-safe without the flag.
    - **`--validate`:** `validate.ts`, loaded behind `import.meta.env?.DEV`, warns
      `QX-API-CONTRACT` with JSON paths. `compress` drops it, tested on a fixture and on the shop.
    - **The corpus:** twelve documents in the shapes their generators write: NestJS, .NET
      Swashbuckle, Spring springdoc, FastAPI 3.1, Go oapi-codegen (YAML), Rails rswag (YAML),
      Laravel l5-swagger, a Stripe-style API, Swagger 2.0, oneOf/discriminators, circular refs and
      binary uploads. They are written by hand, not downloaded, since nothing leaves the machine.
      All generate and type-check under `strict`, with a usage file covering required params, enum
      errors, error unions, binary in and out, discriminated unions and recursive types.
  - **B2, forms.**
    - **Contracts:** the generator writes, per operation with an object body,
      `export const UsersCreateForm = { op, body, fields, skipped }`, one named export each, so it
      tree-shakes. The fields carry required, type (email, url, date, password, tel, number,
      checkbox), min/maxLength, min/max, step, a pattern (uuid), and enums. Nested objects are
      flattened (`address.city`); arrays and binaries are `skipped`.
    - **The compiler** writes `form(api.users.create, o?)` as
      `formFor(api.users.create, UsersCreateForm, o?)` and `form({ schema })` as
      `formFor(null, null, { schema })`, from `@qat/form/contract`. Any other `form()` is
      untouched.
    - **`@qat/form/contract`**, a new entry, limit 1.1 kB (1,082 B). The prompt stated no limit,
      so it is set here. Most of it is reading five backends' 422 shapes.
      - It works over `form()` unchanged. The fields' rules are native, enums are checked by
        `validate`, and messages come from `options.messages`.
      - `submit()` calls the operation with the nested body and `params()`; `submit(handler)` hands
        the body to the handler.
      - A 422 is mapped to fields by path: ASP.NET `errors` (PascalCase, indexes), FastAPI
        `detail[].loc`, RFC 9457 pointers, JSON:API `source.pointer`, `invalid-params`, Laravel and
        Rails maps. A 422 naming no field, and any other error, is thrown on.
      - **Standard Schema** (zod 4.6.6, valibot 1.1.0 as devDependencies of `@qat/form`, pinned,
        `--ignore-scripts`): fields come from the schema's shape (zod `shape`, valibot `entries`),
        issues land on their fields, async validators run at submit, and a schema with a contract
        refines it.
    - **Types:** `@qat/form`'s `form` gains overload signatures for an operation and for
      `{ schema }`. They are types only, 0 bytes, and the build's `external` now keeps a package's
      own name, so `@qat/form` is 1,205 B, unchanged. `ContractForm<B>` types field names as the
      body's paths and makes `submit()`'s handler optional.
    - **Diagnostics from the graph:** a form node `calls` its operation and lists the fields it
      binds (`f.field('x')`); an operation node carries its fields and `contract` (graph v2
      properties, additive).
      - `QX-FORM-UNKNOWN-FIELD` (an error, every `qat check` once `qat.api` is set): a bound field
        the body does not have.
      - `QX-FORM-SCHEMA-DRIFT` (a warning, `check --api-drift`, and printed by `qat api` when it
        regenerates): required added, type changed, field removed, enum member removed, each with
        the form and the field.
  - **The shop:**
    - `examples/shop/openapi.json` (`orders.create`, `reviews.list`) generates `src/contract/`;
      `src/backend.js` serves it in memory and refuses ZIP 00000 with a 422;
    - the checkout is `form(api.orders.create, { messages })`, and e2e shows the contract's
      attributes and the 422 on the ZIP field;
    - drift on a copy of the shop names Checkout and the `zip` field, and the shop's build has no
      validation code;
    - the shop's `tsconfig.json` now includes `env.d.ts`, which removes a `TS2339` on
      `import.meta.env` that `qat check` had reported since `6c409eb`.
  - **Frozen packages** now include store, load, form and federate, as the 9a prompt lists them
    (`scripts/size/frozen.json`: 14 checked).
- **D226 — A1's slow-vs-normal split; why `qat api` keeps its own OpenAPI layer** (owner,
  2026-10-23: "send the slow-vs-normal split"; "consider openapi-typescript's parser; record the
  choice").
  - **A1, the split.** D224's run had no request over 30 ms, so there was nothing to split.
    Re-profiled with the threshold at 17 ms (about p85), 200 requests each, load 3.4–5.5
    (`results/phase-9a-a1-split-{server,island}.json`, profiles `.cpuprofile.gz`):

    | mode | p50 | p95 | slow / 200 | GC share, slow / normal |
    |---|---|---|---|---|
    | server | 14.6 ms | 21.1 ms | 31 | 0.178 / 0.180 |
    | island | 13.3 ms | 21.8 ms | 23 | 0.147 / 0.187 |

    The slow requests run the same functions as the normal ones, each about 1.4–1.7× longer:
    render, the garbage collector, `serialize`, `cloneNode`, `escText`. Island adds no function,
    and `markRanges` stays at 0.02 ms. Island's one 53 ms sample carries 4 ms of
    `node:inspector` `post`, the profiler's own cost. The tail is CPU contention on a loaded
    machine, not island code; nothing to fix. The gate holds: island p95 21.8 ms = 1.03 × server
    p95 (≤ 1.3 ×).
  - **`qat api` keeps its own layer.** Its parsing is `yaml` plus `JSON.parse`; what it owns is
    the mapping from a schema to TypeScript and to the client, about 300 lines. openapi-typescript
    emits types only. The client, the operations' specs, the form contracts, the drift comparison
    and the program-graph shape would all stay Qat's, and the dependency, with TypeScript as a
    peer, would join the toolchain for the type emitter alone. The twelve-document corpus is the
    guard. If an edge case lands that its emitter already handles (`$ref` across files,
    `patternProperties`, 3.1 `$dynamicRef`), the schema → type step can move to its AST and keep
    the Qat layer on top; recorded as the planned remedy.
- **D227 — Phase 9a B3: `@qat/policy`, compile-time permissions.**
  - **The runtime** (`packages/policy`, 164 B, limit 300 B). `providePolicy(resolver)` provides a
    `(permission) => boolean`; `can(p)` asks the nearest one. Code outside the owner tree
    (handlers, timers) asks the last one provided, and with none, nothing is allowed. A resolver
    that reads signals makes `{if (can(…))}` and route guards reactive. Any auth backend fits:
    a role table, a token's scopes, a server answer kept in a signal.
  - **Declaring:** `policy.json` = `{ permissions: { name: description } | name[], roles?: {
    role: name[] | ['*'] } }`. Without one, the OAuth scopes of the OpenAPI security schemes,
    which `qat api` writes as `<out>/permissions.json`.
  - **Typed and checked:**
    - `qat check` and `qat dev` write `policy.d.ts` (`declare module '@qat/policy'`, one key per
      permission), so `can()` takes only declared names;
    - the compiler (`policy` option, from `qat check`, `qat dev` and `qat compress`) reports
      `QX-POLICY-UNKNOWN` for a literal undeclared name, in components and in plain modules (the
      route table's guards), with the nearest declared name as the fix (edit distance ≤ max(2,
      len/3)).
  - **`qat check --policy`** (Markdown; `--json` validates against the new `policy` schema v1).
    It reads the program graph: components and routes carry `permissions` (graph v2, additive),
    a route's being the `can()` calls in its guards and loads. It reports per route what it
    requires and what its rendered components ask for, open or not, and which of policy.json's
    roles reach it; per component its permissions; and the declared permissions nothing uses.
  - **The shop** (three roles: customer, staff, admin):
    - `policy.json`;
    - `src/session.js`, a role signal with the resolver;
    - the checkout guard asks `can('orders.place')`, a new admin-only `/reports`
      (`can('reports.view')`), and an "Edit product" button under `{if (can('products.edit'))}`;
    - the audit shows `/reports` reached by admin only and `orders.cancel` unused;
    - e2e switches roles across the guard and the block. A test keeps `session.js`'s roles equal
      to `policy.json`'s.
- **D228 — Phase 9a B4: `qat/i18n`, messages compiled at build (2026-10-23).**
  - **The runtime** (`qat/i18n`, its own entry point, 600 B, limit 600 B). `t(key, params?)`,
    `locale`, `setLocale`, `ready`. The catalogs are `locales/<locale>.json`, the D177
    convention, flat or nested. ICU (plural, select, selectordinal, `#`) is compiled at build
    by `packages/toolchain/src/icu.js`, so the runtime walks an AST and has no parser. Each
    chunk pushes its own messages per locale on the `__qat_i18n` protocol. In dev the server
    serves one compiled catalog per locale (`/@qat/i18n/<l>.json`). Server render and the
    recording build register every catalog as data: URLs before the app runs (one
    `i18nPrelude`).
  - **Typed and checked:** `i18n.d.ts` (the keys and each message's params) is written by
    `qat check`, `qat dev` and `qat compress`. Diagnostics:
    - `QX-I18N-MISSING-KEY`: an error, naming each locale that lacks the key;
    - `QX-I18N-BARE-TEXT`: a warning; the `i18n-ignore` attribute silences an element and is
      stripped from the output;
    - `QX-I18N-DEFAULT-DRIFT`: a warning, when a default text differs from the source catalog's.
  - **The source locale** is a convention, not a setting: index.html's `<html lang>`, else en,
    else the first locale. It is the language a default text is written in.
  - **Default text:** `t('checkout.title', 'Ödəniş')`. The compiler removes the default, so the
    output is `t(key, params)` and the runtime does not grow. `qat i18n extract` writes the
    default into the source locale and TODO into the others. `--defaults` overwrites source
    messages that differ from their default.
  - **The editor** (`@qat/language`):
    - an inlay hint after each `t('key')`: the source locale's text, ≤ 24 characters, or
      "missing in <locale>";
    - the hover: a table of every locale's text, with missing ones marked and each linked to its
      line in the catalog.
  - **The key overlay** (devtools, dev only, no runtime cost):
    - In dev, the compiler wraps each `t()` call in `hot.tk(<file:line:col>, key, value)`, and
      the dev client indexes the texts on screen.
    - The drawer's "Aa" toggle shows the key of the text under the pointer. A click pins links
      to the `.qx` call and to the key's line in each catalog (`vscode://file/…`), using
      `/@qat/i18n-index`.
  - **The shop and the docs** are in en and az; the shop has a language select.
  - **Build rule found on the way:** `scripts/build.js` builds an entry point on its own only
    when it has a real `import … from '<its package>'` line at the start of a line. A doc comment
    in @qat/server that mentioned `from '@qat/server'` had split that package and broken server
    `<Head>`.
- **D229 — CI's first real runs: triage, cost, and qat/i18n's byte rule** (owner, 2026-10-23).
  - **"ubuntu · ts 6 fails, ts 7 passes" was not a TypeScript bug.** The ts 7 jobs do not run
    the full vitest suite; they run `scripts/ci/ts7.mjs` and the @qat/language tests (the TS 7
    parity corpus). Run 39944777183 tested `75d1095`. Its ts 6 jobs (Node 22 and 24) and the
    Node 22.12 job failed on the same 11 tests:
    - the shop's texts had become `t()` calls, so tests that edited or counted them broke;
    - the recording build had no catalogs;
    - three runtime files had no SPDX header.

    `dcbd60b` fixed all eleven. On run 39946875157 the ubuntu ts 6 jobs and Node 22.12 pass.
    Nothing in 9a needs TS 7.
  - **Shop e2e:** `footprint.js` re-exported `form` from both `@qat/form` and
    `@qat/form/offline` (since B2), which esbuild rejects. The second export of a name now gets
    an alias. The numbers are unchanged: 9.012 kB typical (budget 11) and 12.597 kB for
    everything the shop uses (budget 15).
  - **Windows (6 matrix jobs, smoke, vsix): one cause.** The root `build` script was
    `pnpm -r --filter './packages/*' build`. pnpm runs scripts through cmd.exe on Windows, which
    keeps single quotes, so no package matched, nothing was built, and the step still exited 0.
    The filter is now double-quoted, and `--fail-if-no-match` makes an empty filter a failure.
    Whatever Windows shows next (path separators, CRLF, vsce) can be read only once it has
    actually built.
  - **vsix · macOS** failed once because the runner could not resolve `registry.npmjs.org` while
    installing pnpm. It passed on the next run; it was not a path or `code` CLI problem.
  - **CI cost:** the full matrix runs on main and on pull requests, as it already did. Working
    branches run `branch.yml`: ubuntu only, build, typecheck and the smoke, with concurrency
    cancel. The matrix keeps every job. Pushing after every commit stays.
  - **qat/i18n's byte rule:** the entry is at 600 / 600 B. The next byte it needs either goes to a
    new entry point (`qat/i18n/format` for formatting helpers) or comes from an algorithmic
    saving in the same entry. The limit is not raised.
- **D230 — Phase 9a B5: error adapters and Custom Elements Manifests (2026-10-23).**
  - **Three packages, none with a dependency** (layer 1, beside the router):
    - `@qat/stack`: an error's frames (V8, Firefox and Safari), each read through its script's
      source map to the source line. It reads `sourceMappingURL` (inline or a file) and decodes
      the VLQ itself. Frames are shown as paths on the page's origin (`/src/boom.qx`) and marked
      app or package. The cause chain is resolved up to 4 deep. A thrown non-Error has no frames.
      `context()` returns Phase 8's `report()` when @qat/devtools is in the page.
      153 lines, 1.28 kB (limit 1.3 kB).
    - `@qat/report-sentry`: `onError(sentry({ dsn, release?, environment?, beforeSend? }))`
      posts to Sentry's envelope endpoint, with no SDK. Exceptions go cause first, frames oldest
      first, and `report()` rides along as the attachment `qat-report.json`. 118 lines, 1.15 kB
      (limit 1.2 kB).
    - `@qat/report-otel`: `onError(otel({ endpoint }))` sends an OTLP/HTTP JSON log record, or
      `otel({ tracer })` puts an `exception` event on a span of the app's own tracer. It sets the
      semantic conventions' `exception.*` and `code.*` attributes (the app's first frame), and
      `qat.report` when present. 88 lines, 803 B (limit 850 B).
  - **Why the stack is its own package:** both adapters need it, and a copy in each would be
    the same 150 lines twice. Each adapter stays under 200 lines; the shared code is counted
    once, separately.
  - **The `.qx` line, everywhere:**
    - `qat dev` now inlines each component's source map, with the served path as its source. A
      module that reads `import.meta.env` gets one prelude line, so its map is shifted by one.
    - `qat compress --sourcemap` passes the compiler's map to Rolldown. Before, a build's map
      named the `.qx` file but pointed at the compiled lines (2 lines off in the fixture). The
      incremental cache keeps no maps, so a cached result is compiled again for its map.
  - **`report()` with the drawer:** with `qat dev --devtools` the drawer holds
    `globalThis.__qat_devtools`. `__qat_devtools_api` now has `report` as well, and
    `@qat/stack` looks in both places.
  - **`custom-elements.json`:**
    - Slots: `children` is the unnamed slot; `slots.x` (or `slots: { x }` destructured) and
      `<slot name>` are named slots. Descriptions come from the props type.
    - An untyped prop takes the type of its literal default (`0` → `number`).
    - `qat federate` writes the manifest next to qat.json. A Qat remote's manifest comes from its
      `define()` calls (a remote with none gets no file). A React or Angular remote's exposes
      appear as `<remote-expose>` (the bridge's `tagOf`), with the props and events
      qat.federate.js declares, typed from the React source when there is one.
    - Every manifest is validated against custom-elements-manifest 2.1.0's schema (Ajv) and read
      by Storybook 10.6.1's web-components preset (`setCustomElementsManifest` plus the preset's
      own `extractArgTypes`). Storybook lists named slots only: it drops an empty name, which is
      what the schema uses for the unnamed slot.
  - **Installed** (devDependencies, pinned, `--ignore-scripts`): `custom-elements-manifest@2.1.0`
    (toolchain, the schema) and `storybook@10.6.1`, `@storybook/web-components@10.6.1` and
    `lit@3.3.3` (examples/lib-elements). 10.6.1 is the newest release more than two weeks old
    (2026-09-29).
  - **Tests:**
    - examples/report-cases e2e, in dev and in a `--sourcemap` build: a handler error and a
      mount error with a cause each reach both adapters at their `.qx` lines (6, 11, 14, 9), and
      in dev `report()` carries the instance's state at the throw;
    - unit tests for the three packages;
    - `custom-elements.test.ts`: slots, the federate manifests, the schema, Storybook.
- **D231 — Phase 9a B6: the Backend docs, as tests (2026-10-23).**
  - **`docs/backend.md`**, its own sidebar group in the docs site ("Backend", in en and az). It
    covers `qat api` (a file or a URL, the auth header, `configure`, `ApiError`, drift,
    validate), forms from the contract and from Standard Schema, `@qat/policy`, `qat/i18n`, and
    the error adapters.
  - **Docs as tests** (`docs-backend.test.ts`): every ```jsx and ```ts example is written into a
    copy of examples/shop and `qat check` type-checks it against the shop's generated client,
    policy.d.ts and i18n.d.ts, with no error allowed. Every JSON block must parse. Every command
    shown runs in that copy and exits 0, except the one with a URL. `qat api` must regenerate
    the same client. A typo in a permission and a changed default text must raise
    `QX-POLICY-UNKNOWN` and `QX-I18N-DEFAULT-DRIFT`.
  - **A B2 type bug the page found:** `form({ schema })` typed its fields as `never` (the result
    was `ContractForm<Record<string, unknown>>`, and `Paths` of a string record is `never`), so a
    zod or valibot form failed type-checking in a strict app. The runtime test passed, but no
    test type-checked it. The fields now come from the schema's Standard Schema
    `types.output` (`OutputOf<S>`), and a string record's `Paths` is `string`. Types only:
    @qat/form's bytes are unchanged (the frozen check passes).
  - The shop gets `zod` (4.6.6, already pinned for @qat/form) and the three report packages as
    devDependencies, so its copy resolves the page's examples. Its app does not import them.
- **D232 — CI: perf gates, TS 6 = TS 7, no empty build** (owner, 2026-10-23).
  - **Performance gates in CI** (`scripts/ci/perf.mjs`):
    - In CI a gate takes 9 samples and their median, and its limit comes from `ci.budgets.json`,
      per runner OS: the runner's median of 9, × 1.5.
    - The limits are measured once by `.github/workflows/calibrate.yml` (workflow_dispatch, on
      ubuntu and Windows; `QAT_CALIBRATE` records the medians instead of gating), and
      `scripts/ci/calibrated.mjs` prints the entries to commit.
    - Outside CI, a gate keeps its own sample count and its local limit.
    - The gates CI runs: prioritized resume (examples/ssr: the large page's time to the search
      box; locally < small + 25 ms), `compress` of 10k lines (now a full build each sample,
      `cache: false`; locally < 5 s), and dev's HMR server time for a component edit (locally
      < 50 ms).
    - Not gates: bounds that check something functional ("the shell waits 1 s, the remote takes
      3 s" < 2.5 s) and hang bounds (the router's 300 ms); measurements CI does not run (the
      shop's and federation's HMR, the playground).
  - **TS 6 and TS 7 jobs run the same steps.** The one difference: the TS 7 job runs
    `scripts/ci/use-typescript.mjs 7` after the build. It points the workspace's
    `node_modules/typescript` (the `tsc` of the typecheck, and every app the tests make) and each
    example's at TS 7.0.2, the lockfile's `typescript-7`.
    - The packages that use TypeScript as a library (@qat/language, the TypeScript and Prettier
      plugins) keep TS 6's classic API, which TS 7 does not have. Tests that use that API as a
      utility now import `typescript-6` explicitly. The root tsconfig maps `typescript` to TS 6's
      types for the repository's own check.
    - Run locally under TS 7: typecheck, lint, 3119 tests, size, and `qat check` on the shop and
      the docs all pass. What TS 7 showed:
      - the routes test's missing param is TS2741 under TS 7 (TS2345 under 6); the test follows
        the project's compiler;
      - glob.test and api.test now run the project's own `tsc` (TS 7's `exports` has no
        `./bin/tsc`; its `package.json` `bin` does);
      - ts7.test's "six" corpus now links TS 6 explicitly.
    - **Limit, for the docs:** `@qat/typescript-plugin` is a tsserver plugin; TS 7's native
      tsserver loads none, so a TS 7 editor gets .qx support from `qat lsp` only.
  - **No empty build:** every build step in every workflow runs `pnpm build && node
    scripts/ci/built.mjs`, which checks that each package with a build script has the files its
    `exports` name ("built 25 packages"). This is on top of the root script's
    `--fail-if-no-match`.
  - **Two Windows-independent bugs, each with its own test:**
    - the i18n hover answered twice (the hover test counts the title);
    - dev's own writes reloaded a `--no-hmr` page (dev.test runs a `--no-hmr` server, writes
      policy.d.ts, i18n.d.ts, routes.d.ts, .qat/graph.json and test-results/, expects no
      message, then a real edit reloads). The test fails without the fix.
  - **A cross-test race:** bundle-compress's shop copy linked the shop's `node_modules`, so it
    shared `node_modules/.qat/compress` with the tests that build the shop in parallel. The copy
    now links each package and keeps its own cache. This is a candidate cause of the remaining
    Windows failures (`/checkout`'s `form.js`, the report's new dependency); their assertions now
    print what they got.
- **D233 — CI limits by formula, TS 7's plugin limit, Windows' chunk plan and public/** (owner,
  2026-10-23).
  - **The prompt files** (`qat-*-prompt.md`) and **`HANDOFF.md`** belong in the repository root.
    HANDOFF.md says where the work stands and how it is run, for whoever picks it up.
  - **One limit formula for every CI perf gate:** `ci.budgets.json#limit` =
    `max(median * 1.5, median + 2)`, of the gate's calibrated median per OS. Only the medians are
    stored. `perf.mjs` evaluates the formula and accepts only `median`, `max`, numbers and
    arithmetic. The floor keeps a gate of a few milliseconds above the runner's noise.
  - **The HMR gate's measurement:** the message's `server` time is now taken with
    `performance.now()` to 0.1 ms, not `Date.now()`. The old value was whole milliseconds, so a 2 ms
    median gave a 3 ms limit and a `3 < 3` failure. Recalibrated (run 39961650215): ubuntu 1.5 ms
    → limit 3.5; Windows 2.1 ms → limit 4.1.
  - **TypeScript 7 and the tsserver plugin:**
    - `QX-TS7-NO-PLUGIN` is a new diagnostic with a new severity, `info`: a fact about the setup,
      not a problem in the code. `qat check` reports it when the project resolves TS 7 and
      tsconfig.json names `@qat/typescript-plugin`, at the plugin's name, and points to `qat lsp`.
    - `info` was added to the compiler's `Severity` and to the `check` schema v1 enum (additive).
      The LSP shows it as Information. The summary line counts infos only when there are some.
    - docs/dev.md now says the plugin does nothing under TS 7, and that tools should match on what
      an error says, not on one compiler's code.
  - **Tests assert what a diagnostic means:** the routes test accepts TS2345 (TS 6) or TS2741
    (TS 7), and requires "Property 'id' is missing in type '{}'" in the message.
  - **Windows' chunk plan:** CI printed `packageOf(@qat/form's entry)` = `@qat/form` by its real
    path but `null` by its path through `node_modules`. On Windows, Rolldown names a module by its
    linked path; elsewhere by its real path. So on Windows every @qat package counted as the app's
    own: no `form.js` chunk, @qat/policy and @qat/store not merged into `qat.js`, and no dependency
    in the report's diff. `packageOf` now resolves a module to its real path (cached) before
    looking.
  - **Windows' public/:** `copyFileSync` keeps the source's modification time on Windows, and the
    end-of-build prune removes what is older than the build and not the build's. So every
    `public/` file was copied and then deleted. The copied files are now registered as kept.
  - **The deterministic job runs on windows-latest too** (bash steps, LF checkout). The comparison
    job is "linux = macos = windows": a chunk plan that differs on one OS now fails there.
- **D234 — env.test on Windows is a real failure; the test log carries no expected noise** (owner,
  2026-10-23).
  - **env.test's two browser tests time out on Windows every run.** They are treated as real, not
    flaky. Steps:
    1. **127.0.0.1, named and bound.** `qat preview` gets a `host` option: it binds that address
       and names it in `url`. The tests pass `127.0.0.1`, because on Windows `localhost` resolves
       to ::1 first. Without `host`, preview binds every interface and is named localhost, as
       before. (@qat/server's `listen` is frozen and unchanged; this build is a client one and does
       not use it.)
    2. **Where the time goes:** the test records the build, preview start, Chrome launch, page,
       goto and check, puts them in a failure's message with the responses and the page's HTML,
       and logs them. Each wait now times out at 10 s. A Windows CI step runs env.test with
       `--silent=false`, even after a failed `pnpm test`, so the timings show when it passes too.
       Locally: build 102 ms; Chrome launch 200–290 ms; the whole test 0.4–0.5 s.
    3. **Not needed — the cause was (1).** With 127.0.0.1, env.test passes on every Windows job
       (run 39995135162). Its timings there: Chrome launch 289–898 ms, the whole test 0.9–1.6 s.
       That is no launch cost worth a shared Chromium or a 60 s timeout: the 30 s was a page that
       never connected.
  - **`pnpm size` on Windows:** `scripts/size/frozen.mjs` ran `node_modules/.bin/size-limit`, a shell
    shim that Windows cannot start (ENOENT). It now runs size-limit's own `bin.js` through node,
    found from its exported `package.json`. No other script calls a `.bin` shim directly.
  - **Expected stderr is captured, not shown** (the full suite now writes none, 3121 tests):
    - **Errors that reach `onError` are then logged by design** (async, store, protocol): each
      test captures `console.error` and asserts the logged error is the one it expects.
    - **devtools' replay test** needs @qat/devtools' own `console.error` wrapper to see the error.
      A switchable `console.error` is installed before that wrapper (`vi.hoisted`), and only its
      output is turned off.
    - **bridge-react's act() warnings:** the unmounts (`el.remove()`) now run inside `act`.
    - **Lit's dev-mode notice** is marked as issued before Storybook loads it.
    - **The Sass fixture** uses `color.adjust` instead of the deprecated global `darken`.
    - **The LSP test** logs the server's exit only when it has a code (a kill gives `null`).
- **D233, amended — calibration over 5 runs per OS; the floor is 3 ms** (owner, 2026-10-23).
  - **Why:** a single calibration run does not show how much runners differ from one another. The
    HMR gate calibrated at a 2.1 ms median on one Windows runner, and another runner measured
    5.5 ms against its 4.1 ms limit.
  - **Calibration:** `calibrate.yml` runs every CI perf gate 5 times per OS, each run on its own
    runner (a matrix of OS × run). A summary job collects the runs; `scripts/ci/calibrated.mjs`
    keeps, per gate and OS, the 5 medians and their largest, `median_max`.
  - **The limit:** `ci.budgets.json#limit` = `max(median_max * 1.5, median_max + 3)`, of each gate's
    stored `median_max`. The 3 ms floor covers runner-to-runner spread on millisecond gates; on a
    100 ms gate the × 1.5 is the larger and the floor does nothing.
  - **The gates:** the rule applies to every perf gate CI runs. There are four: prioritized resume
    (ssr e2e, ubuntu), compress of 10k lines, dev's HMR server time, and dev's cold start.
  - **Dev's cold start was not under the rule before** (missed in D232's list): a fixed 100 ms,
    one sample, which measured 110 ms on a Windows runner. It now takes 9 samples in CI, each a
    new `qat dev` process, timed from its own "(N ms)" line. Within one process every start after
    the first is warm (~2 ms), so in-process samples would have measured something else.
    Locally: a 16 ms median.
- **D234, continued — env.test's launch cost on Windows; perf gates in the minimum-Node job**
  (2026-10-23).
  - **env.test failed again on one Windows runner** (run 40007890450) — the timings showed real
    launch cost: Chrome took 11956 ms to start, every asset answered 200, and the app had not
    rendered 10 s later. As D234 step 3 provided, the file now launches one Chromium (beforeAll)
    and gives each test its own context; on Windows the test timeout is 60 s and the wait 20 s.
    Locally: launch 304 ms once, each test ~0.2 s.
  - **devtools-cases e2e:** `locator('nav')` also matched the devtools drawer's `nav`, since
    Playwright looks inside shadow roots. It failed whenever the drawer had rendered first. The
    test now looks for `#app nav`.
  - **The minimum-Node job (22.12) does not enforce the perf gates.** The CI limits are
    calibrated on the latest Node 22, and on 22.12 dev's cold start measured 96 ms against
    91.5 ms. The job checks compatibility: `QAT_PERF_GATES=off` makes the gates log their value
    and pass.
  - **macOS jobs (deterministic, vsix)** failed within 2 s with no runner assigned (no logs,
    BlobNotFound): a GitHub provisioning failure, not a code one.
- **D235 — Phase 9b Part A, prepared; Part B waits for `design/`** (owner's 9b prompt, 2026-10-23).
  - **A5:** `design/` (the Claude Design export) is not in the repository. So Part B cannot start,
    and the work stops after A1–A4.
  - **A4, CI minutes:** until the repository is public, `ci.yml` (the full matrix) runs only on a
    `phase-*` tag push (the main commit that closes a phase) or by hand. Every other push, main
    included, runs `branch.yml`: one ubuntu job with build, typecheck and smoke. `pull_request` no
    longer starts the matrix.
  - **A3, the minimum Node's perf gates:** `QAT_PERF_GATES=off` is gone. The minimum-Node job sets
    `QAT_PERF_KEY=node22.12`, and `perf.mjs` keeps its limits under `<os>@node22.12`
    (`linux@node22.12`), same D233 formula. `calibrate.yml` has a `jobs` input; `minimum-node` runs
    its one run alone, without the 10 others. Not run yet: the account's Actions minutes appear
    used up (every job of run 40009557902 got no runner).
  - **A2, Windows' cold start:** `.github/workflows/profile.yml` (by hand, ubuntu and Windows) runs 5
    fresh processes of `scripts/ci/dev-start.mjs`. Each profiles exactly what `ready` measures,
    with the inspector's profiler started just before `dev()` and stopped at ready.
    `scripts/ci/profile-shares.mjs` turns each profile into a share table: module loading, file
    system, path resolution, the fs watcher, child processes, parse/compile, the rest of Qat, the
    rest of Node. The profiler's own calls are left out. Local reference (macOS, 39 ms ready):
    module loading 44 %, file system 23 %, other Node 14 %, Qat 11 %, path resolution 5 %. The
    Windows tables, and the fix after them, wait for CI minutes.
  - **A1:** waits for the owner's "start the quiet window".
- **D236 — 9b B1: the tokens, the type and the brand, from `design/`** (owner's 9b prompt, 2026-10-24).
  - **A5 is done:** `design/` holds the Claude Design export's machine-readable files, byte for
    byte (`ui-tokens.js`, `code.js`, `examples.js`, the v2 SVGs). The pages are read from the
    project as each item is built, and `design/README.md` records each one's etag.
  - **Tokens:** `packages/ui/theme/tokens.css` is generated (`packages/ui/scripts/tokens.mjs`)
    from `design/ui-tokens.js` and `packages/ui/theme/foundations.js`:
    - the type, space, radius, control, inset and motion scales of UI Kit, and the code palette of
      Code;
    - light on `:root`; dark on `[data-theme="dark"]`, and under `prefers-color-scheme: dark`
      unless light was chosen.
    A test fails on drift, on any design contrast pair under its threshold (text-3 at 3:1, the
    rest 4.5:1) in either mode, and on any code colour under 4.5:1 on the code background.
  - **A deviation from the design:** the light code palette's `load` (#B86A00) and `effect`
    (#148A5C) read 4.12:1 and 4.36:1 on white. They are one step darker here, #8A4F00 and #0F6E49,
    as UI Kit already darkened the same hues for warning and success.
  - **Type:** self-hosted woff2 from fontsource (OFL-1.1), cut by harfbuzz (`subset-font`) to what
    each face is for. Each face has a `unicode-range`, so a page downloads a subset only when it
    shows one of its letters.
    - **Inter Latin** 41.7 kB, and **Inter's Azerbaijani letters and ₼** 5.3 kB. Inter keeps its
      optical-size axis (the display cut from 32 px), and its weight axis is cut to the scale's
      400–600. The docs site's few 700s became 600.
    - **Commit Mono** 400 and 500, about 20.8 kB each.
    - **JetBrains Mono** 1.3 kB.
  - **Who draws what:** the generator reads each subset's `cmap`, and fails when a face claims a
    code point its file does not draw. That check corrected the plan:
    - fontsource keeps `ı` with Latin, not latin-ext;
    - Commit Mono draws the arrows and math signs, and Ğ ğ İ Ş ş;
    - JetBrains Mono draws only Ə ə among the letters Commit Mono lacks;
    - neither mono font has ₼, so in code it is Inter's: a Commit Mono face, one per weight,
      pointing at Inter's Azerbaijani file, which is fetched once;
    - fontsource's Inter has no arrows or math signs in any subset, so prose shows those in the
      system face.
  - **No layout shift from the swap:** each face has a metric-matched local fallback.
    - `Inter fallback` is Arial, Helvetica or Liberation Sans with Inter's metrics (size-adjust
      107.12 %, ascent 90.44 %, descent 22.52 %).
    - `Commit Mono fallback` is Courier New, Liberation Mono or Cousine. They share Commit Mono's
      0.6 em advance, so only ascent (90 %) and descent (20 %) are set.
    - The docs preload Inter's Latin file.
  - **A toolchain convention, no config:**
    - A stylesheet's CSS import of a package (`@import '@qat/ui/theme/tokens.css'`) is inlined by
      `qat compress`, with the files its `url()`s name emitted under content hashes. `qat dev`
      serves it from `/@modules/`.
    - An `index.html` `<link rel="preload" href="pkg/file">` that names a package's file resolves
      the same way: to `/@modules/pkg/file` in dev, and in a build to the same hashed asset the
      sheet points at.
    - A nested import's placeholders survive the outer file's pass. A test found that bug.
  - **The playground's live code surfaces turn off contextual alternates** (the editor, its
    gutter, the output). Commit Mono's smart kerning re-shaped the whole 62 KB output on each
    compile result, and key presses waited up to 74 ms against the 50 ms gate. Docs code blocks
    keep the feature.
  - **The docs' size gates:**
    - The first-load gate stays at 60 kB for HTML, CSS and JS, as its title says (36.6–43.6 kB).
    - **Fonts have their own gate: under 95 kB per route, set as measured (68.6–89.7 kB).** They
      are cached across pages.
    - The playground's weight before the first edit no longer counts fonts (50.4 and 51.5 kB).
  - **Brand (`packages/brand`, private):**
    - the design's SVGs, as they are;
    - lockups with "qat" outlined from Inter SemiBold (opentype.js), and the dark app icon;
    - the signal (`signal.css`, once, still under reduced motion);
    - PNGs rendered by Chrome (favicons 16–512, the extension icon, a 1200×630 social card).
    The VS Code extension uses the 256 px icon. `qat init` writes the favicon.
  - **Third-party code installed** (pinned, `--ignore-scripts`, each over two weeks old):
    - `@fontsource-variable/inter@5.3.0`, `@fontsource-variable/jetbrains-mono@5.3.0`,
      `@fontsource/commit-mono@5.3.0`, `subset-font@2.9.0`, with `harfbuzzjs` overridden to
      1.6.3 because its range resolved to a release under two weeks old;
    - `opentype.js@2.0.0`, `@fontsource/inter@5.3.0`.
    All are devDependencies. The packages ship only the generated files.
  - **Font licenses:** all three faces are SIL OFL 1.1, with no Reserved Font Name, so the subsets
    keep their names. `packages/ui/theme/FONTS-LICENSE.txt` carries each package's LICENSE, as
    shipped, beside the files. The generator writes it, and the drift test checks it.
  - **Measured (this machine, quiet):**
    - Lighthouse on all 28 docs pages × light and dark: every one ≥ 95 in all four categories.
      Performance is 98–99, accessibility (axe, contrast included) 100, CLS 0 on all 56.
    - Docs e2e: 53 pass, with the new Azerbaijani-glyph test, which reads the faces Chrome drew
      each letter with.
    - Unit tests: 3130.
    - Sizes: no frozen package grew.
- **D237 — 9b B3: the event layer, `qat/events`** (owner's 9b prompt; additions §6.4, 2026-10-24).
  - **Built as written:**
    - parameterized modifiers (`|debounce:300`, `|throttle:100`, `|key:Ctrl+K`, `|long:800`),
      literal only, with no defaults and errors with fix-its;
    - the existing modifiers, unchanged;
    - the gestures (`on:outside`, `on:escape`, `on:enter`, `on:long`, `on:swipe:*`,
      `on:doubletap`, `on:drag`);
    - events as signals (`let y = on:scroll|throttle:100(window, map)`, with a third argument as
      another signal to write);
    - forwarding (`on:*={props}`);
    - React's names on elements;
    - `QX-EVENT-UNDEBOUNCED` and `QX-EVENT-UNTHROTTLED`, whose fix-its add the modifier;
    - the dev shortcut-conflict warning.
  - **What the compiler can say from literals, it says inline** (principle 3). This is how the
    layer fits the budget:
    - **compiled inline:** a `|key:` combination, `on:escape` and `on:enter` are a keydown test;
      `on:swipe:*` and `on:doubletap` are a test over `pointer`;
    - **runtime helpers:** `debounce` (with `|throttle` as its leading form,
      `debounce(f, 100, /* throttle */ 1)`), `pointer`, `long`, `drag`, `outside`, `listen`.
    The spec asked for "each a separate runtime unit". A swipe, a double tap and a key are not
    runtime units: each is a few characters of test in the output.
  - **The size gate measures the cost over the core.** `qat/events` costs **397 B** with every
    helper used. That is the gzip of the core and the entry bundled together, minus the core's own
    (`scripts/size/over-core.mjs`, in `pnpm size`, limit 400 B). Measured alone, the file is
    larger: most of it is the fixed cost of a separate small file (the gzip header, the import,
    the export list), which an app pays once. size-limit reports the file alone, with a limit set
    as measured (560 B).
  - **Algorithmic savings that paid for the bytes:**
    - `throttle` is `debounce`'s leading form, not an export of its own (−19 B);
    - the gestures share one `pointer` listener;
    - the dev conflict registry lives in `qat dev`'s HMR client, so builds carry none of it.
  - **A timed handler's `e.currentTarget` is the element.** The delegated dispatcher leaves
    `currentTarget` on the last node of the path, here the window. So the most common case,
    `on:input|debounce:300={(e) => (q = e.currentTarget.value)}`, would have read the window's
    `value`. `debounce` pins it when the call is delayed, after the dispatch is over. A
    synchronous call (throttle's first) changes nothing, so ancestors in the same dispatch still
    see their own `currentTarget`.
  - **Two handlers of one event on one element** (`on:escape` with `on:enter`, both keydown) listen
    directly. A delegated event has one handler slot per element, so the second would replace the
    first.
  - **`on:drag` is the gesture.** HTML's drag-and-drop `drag` event is reached through React's
    `onDrag`, or through the rest of its family (`on:dragstart`, `on:dragover`, …). Its type is
    left out of `on:`'s.
  - **`.tsx` spellings, for what TSX cannot write:** `on:swipe-left` (a TSX attribute name has one
    colon), `on:_={props}` for `on:*`, `withModifiers(fn, ['debounce:300'])`, and `listen(…)`
    from `qat/events` for an event as a signal. The `.qx` shadow maps to the same types.
  - **An event as a signal** starts as `undefined` (no hidden initial value). A space keeps
    `{ on: x }` an object key.
  - **React's names:** `onClick` and the rest compile to `on:<name>` (lowercased; `onDoubleClick`
    is `on:dblclick`). They take no modifiers (`QX-EVENT-ALIAS`, whose fix-it gives the `on:`
    form). On a component, `onClick` stays an ordinary prop. `qat migrate` stops rewriting them,
    except `onChange` on a text field: React's every-keystroke event is `on:input`, and leaving it
    would change what the page does.
  - **Tests:**
    - the corpus (`packages/compiler/test/corpus/events.test.ts`, 71): every modifier and
      parameter error, timing with fake timers, the gestures, events as signals and their
      disposal, forwarding, the aliases, both lints, the shortcut warning, and `.tsx`;
    - the runtime used directly (8);
    - the types in both surfaces (`packages/language/test/events.test.ts`, 11);
    - the grammar.
    The `qat/ui` dialog and combobox on `on:outside`/`on:escape` come with B2's first wave.
- **D238 — the handler is `(e, el, value)`** (owner, B3 acceptance, 2026-10-24).
  - **The extra arguments:**
    - A handler that declares more than the event also gets **`el`**, the element the attribute
      is on, bound at compile time and never `currentTarget`.
    - For `input`/`change`, it also gets **`value`**, the field's value, typed by its literal
      `type`: a number or range gives `valueAsNumber`; a checkbox or radio gives `checked`; a file
      input gives `files`; a `<select multiple>` gives the selected values; otherwise the string.
  - **Zero runtime:**
    - An inline function, or a function named in the same file, is counted by its parameters, and
      one that takes only `e` is output unchanged.
    - A handler the compiler cannot see (a prop, an import) gets all three.
    - Gestures get `el` too: `on:drag={(d, el) => …}`.
  - **Types:**
    - `.qx`: the shadow annotates `value` exactly from the literal `type`.
    - `.tsx`: `value` is what the element can give (`FieldValue<E>`, a union on `<input>`).
  - **The `currentTarget` fix stays**, for handlers that read `e`. With `el` the bug class is gone:
    `el` is the same after a `|debounce` as at the event.
  - **A component's event keeps its payload as the handler's argument**
    (`<Picker on:pick={(value) => …} />`). A component event has no DOM event and no element to
    bind. Making the payload third would break every existing handler and every tuple event
    (`emits<{ move: [from, to] }>`), so the payload is the argument, as before.
  - **Docs:** `docs/events.md` has a section on the signature, and one line separating `on:drag`
    (the pointer gesture) from HTML drag and drop (`on:dragstart`, `on:dragover`, `on:drop`).
- **D239 — 9b B2 wave 1: `qat/ui`'s first components** (owner's 9b prompt, 2026-10-27).
  - **Built:** button, link, segmented, toggle; the input family (TextField, TextArea,
    NumberField, PasswordField, SearchField, Field); Checkbox and RadioGroup; Listbox; Select and
    Combobox; Menu and ContextMenu; Dialog and Confirm (a bottom sheet on a phone or with
    `variant="sheet"`); Tooltip; `toast()` and Toaster; Tabs; the Table core. They follow the
    design's anatomy, variants, sizes, states and key maps. The overlays use the event layer
    (`on:outside`, `on:escape`, `|key:`), with no ad-hoc listeners.
  - **Layout:** `packages/ui/components/<name>/` holds the `.qx`, its `.tsx` twin and its theme
    `.css`. `_core/` (`core.ts`, `core.css`) is shared: ids, the floating layer, roving focus,
    typeahead and focus return. A folder whose name starts with `_` is not a component.
  - **The parity rule:** a `.qx` and its `.tsx` twin compile to the same output, byte for byte
    after the same esbuild formatting (`test/parity.test.ts`). A twin imports its sibling's twin
    (`select.tsx` imports `../listbox/listbox.tsx`), so either surface stands alone in a project.
    Three things keep the outputs the same:
    - The twin's formatting stays close to the `.qx` (esbuild keeps some line breaks).
    - Ids are written `${uid('…')}`, not `const x = uid('…')`. `.qx` reads the const through
      `u()`; a template literal is static.
    - Nothing looks an item up by identity across two reads of a literal array prop. Each read is
      a fresh array.
  - **Sizes, "own" and "alone"** (`scripts/size/ui.mjs`, in `pnpm size`). Each exported component
    is compiled, bundled and gzipped; `qat` is not counted. It is measured two ways:
    - **alone:** with everything it imports. This is what a lone `qat add` of it copies.
    - **own:** over the shared `_core` and the components it builds on. This is the cost of the
      component itself once a project has more than one.
    **The limit is on "own"** (2 kB; the table 5 kB). On "alone", the cost of `_core` and of
    Listbox or Menu would be counted again in every component that uses them. A project with a
    Select and a Combobox pays for Listbox once.
    - Measured, own: largest Table 1767 B, Menu 1630 B, ContextMenu 1516 B, Combobox 1229 B. All
      are within.
    - Measured, alone: Combobox 3608 B, Tabs 3398 B (it carries Menu for "More tabs"), Select
      3144 B, Menu 2483 B, ContextMenu 2369 B. These are over 2 kB alone. The owner decides
      whether the spec's "no single component over 2 kB" means own or alone (open).
  - **`<Listbox>` is its own component.** It is the list that Select and Combobox show, and wave 2's
    command palette will show it too. It is no longer a part of `select`.
  - **`qat add <component…>`** (`packages/toolchain/src/add.js`):
    - It copies the component's folder into `src/ui/<name>/` (or `--to`) in the project's surface:
      `.qx`, or `.tsx` when the project has `.tsx` files and no `.qx` (or `--qx` / `--tsx`).
    - It also copies every folder the component's relative imports reach (`_core`, the components
      it builds on), and the theme (tokens, fonts) once, into `src/ui/theme/`.
    - The code is then the project's. A file the project changed is kept, never overwritten.
      `--update` prints a diff against the current version; `--force` replaces the file.
    - It prints the gzip size it copied, with `qat` not counted. `--list` names the components.
    - Consumers need no runtime package beyond `qat`.
  - **`custom-elements.json`** (`packages/ui/scripts/elements.mjs`, with `--check`; a drift test).
    It is the standard Custom Elements Manifest, schema 2.1.0, with one module per `.qx`.
    - Each exported component is declared as the element `define('ui-<kebab>', Component)` makes
      of it: 23 elements. `toast()` is a function, not an element.
    - It is read with the same `componentInterface` that `qat federate` uses (9a B5).
    - A string, number, boolean or string-union prop is an attribute and a property. Anything else
      (a node, an array, a function) is a property only.
    - Events come from the component's own `emits<…>`.
    - `package.json` names the file in its `customElements` field and exports it.
    - `componentInterface` gained three things: props of an intersection type (each part a local
      type or a type literal; `Events<…>` adds no prop); the `emits<…>` of each component when one
      file holds several; and a `balanced()` that skips comments (an apostrophe in a doc comment
      opened a string).
  - **`QX-UI-FOCUS-REMOVED`** (an error). A rule that takes the focus outline away (`outline: none`,
    `0`, `transparent`, `outline-style: none`, `outline-width: 0`) must put a ring back. These count
    as a ring:
    - the same rule (`box-shadow` other than `none`, or a new `outline`);
    - the selector's rule on `:focus`, `:focus-visible` or `:focus-within`;
    - an ancestor in the selector with a ring on `:focus-within` (`.editor:focus-within` rings
      `.editor textarea`).
    A selector list needs a ring for each of its parts. A `:hover`- or `:active`-only part removes
    nothing. Where the ring is drawn somewhere the selector cannot show it, the rule says so:
    `/* qat-ignore QX-UI-FOCUS-REMOVED — why */`. There are two such rules: `.ui-input` (its
    `.ui-control` rings on `:focus-within`) and the docs site's `main:focus` (the skip link's
    target). The rule runs in two places:
    - over every `qat/ui` sheet, as a test;
    - over the project's own `.css` files in `qat check`, but not `node_modules`, `dist` or a
      dot-directory. Lint key `ui-focus-removed` (off, warn or error).
    One React fixture of the agent benchmark (`migrate-06-tag-input`, `.tags input`) breaks the
    rule. It is left as it is. That benchmark is graded by e2e tests, and an agent that carries the
    CSS into a Qat app is now told about a real accessibility problem, with the fix.
  - **Contrast deviations from the design (WCAG AA, 4.5:1):**
    - The danger button's text is `var(--on-accent)`. White on the dark scheme's danger is 2.3:1.
    - The select placeholder is `--text-2`, not `--text-3`.
  - **Bugs found and fixed during the wave:**
    - compiler:
      - The a11y label lint skips a control with a computed id, which a `<label for>` in another
        component names.
      - A `ref={x}` variable is never read through `u()`.
      - A generated wrapper's parameter (`e`; a swipe's `p`, `x`, `y`) is renamed when the handler
        reads an outer variable of that name. A `{for}` item called `e` read the event. `bind:`
        listeners read the element and take no parameter.
      - Hoisted templates are `/*#__PURE__*/`, so an unused component sheds them (an input family
        member alone: −30–40 %).
      - Auto-imports are emitted core first, then by name. Order of first use differed between
        `.qx` and `.tsx`.
      - **A D238 regression:** a handler made by a call (`on:submit={f.submit(cb)}`) was wrapped as
        `(e) => f.submit(cb)(e, el)`, which made a new handler on every event. The server's
        progressive form never saw `cb` (the edge-cloudflare adapter test answered 303 to the page
        itself). With modifiers, the same already happened before D238. The call is now made
        once, at setup, into a const before the listener.
    - toolchain:
      - A component's plain CSS import was dropped from builds. It is an empty module that
        Rolldown leaves out of the chunk, and before that it failed outright (`moduleType`). The
        stylesheet is now found through its importer and inlined once.
      - `componentInterface`: the three fixes above.
    - components:
      - A dialog's focus did not return: it was given back while the dialog was still modal.
      - Tab left the dialog. Focus is now trapped.
      - Menu and segmented items were looked up by identity in a literal prop.
      - A floating list stayed in the viewport when its anchor scrolled away.
      - A pointerdown on a menu's trigger counted as outside: the menu closed and the click
        reopened it.
      - The dark danger button and the select placeholder were under 4.5:1.
      - A separator was inside a listbox, and toast `<li>`s had roles.
    - prettier-plugin (a B3 gap found by the repo-wide idempotence test on the new components):
      the plugin restored only `|modifiers`. `|debounce:300` and `on:swipe:left|once` were a
      syntax error. `on:*`, `on:swipe:left` and `on:scroll|throttle:100(…)` were written back as
      the scanner's TSX, which compiles to another program. The layout now gives each such span
      (`QxLayout.events`), and the plugin maps it to a same-width identifier and back.
    - Tabs' "More tabs" items are written as Prettier settles them, in both surfaces. Prettier's
      own second pass differs on an object literal written on one line inside a member chain.
    - repository:
      - The ui harness's build output (`packages/ui/test/.out`, 1892 files) was committed in
        b0c8dcc. It is untracked and ignored now.
      - Typecheck and lint had stopped passing during the wave (`qat add` had no JSDoc types,
        plus an unused import and a null concatenation in tests). Both pass again.
  - **Tests:**
    - `packages/ui/test`: 113. These cover parity, behaviour in both surfaces, the 100-cycle
      listener-growth check on the dialog, the manifest drift test and the focus rule.
    - `qat check`'s focus rule: 2.
    - The compiler corpus gained the handler-made-once case.
    - `examples/ui-gallery`: axe (WCAG 2.1 AA) on every section, in the open states and in the dark
      scheme, plus keyboard-only flows. 45 pass, on `qat dev` and on the build (`QAT_SERVER=preview`).
- **D240 — 9b B2 wave 2: dates, the palette, the data grid, and what shows and discloses** (owner's 9b prompt, owner's go 2026-10-27).
  - **Built** (each a folder: `.qx`, its `.tsx` twin with identical output, its theme CSS):
    - `date/`: Calendar, DatePicker, DateRangePicker (presets: today, last 7 days, this month),
      TimePicker (hour and minute columns), RelativeTime;
    - `command/`: CommandPalette, a `<Listbox>` in place in a modal dialog;
    - `grid/`: DataGrid;
    - `list/`: List (reorderable) and DescriptionList;
    - `disclosure/`: Accordion, Tree and Disclosure ("Show more");
    - stepper, popover, banner (Banner, Callout), card, kpi, badge, avatar (Avatar, AvatarGroup),
      progress (Progress, ProgressCircle), skeleton, empty (EmptyState), timeline.
    With wave 1, that is 49 components in the manifest.
  - **Dates are ISO strings ('2026-10-23'), times 'HH:MM'.** No time zone is ever involved, and the
    values compare as strings (min/max, ranges).
  - **Names and the first weekday come from `Intl`; Azerbaijani has its own fallback.** Chromium
    ships a reduced ICU: for `az` it resolves the locale but answers with the root locale's data
    ("2026 M10", "Fri", "2026-10-23"). Node has full ICU, so the unit tests could not see it; the
    gallery in Chrome did. When `Intl` answers `az` that way (`bare()`: its month name is "M10"),
    the dates use their own month and weekday names, the 23.10.2026 order, "bu gün" and the
    relative-time words ("3 saat öncə"). Parsing takes the day/month/year order from the locale's
    own sample date, so it follows either source. Azerbaijani is Qat's own language, and the
    design shows it, so it is not left to the browser.
  - **The data grid has no page in the design.** It is built in the table's visual language, and its
    keys follow WAI-APG's grid:
    - only the rows in view are drawn (fixed height, aria-rowcount and aria-rowindex);
    - one Tab stop; the arrows move from cell to cell, the header row included; Home/End,
      Ctrl+Home/End, PageUp/PageDown;
    - Enter sorts a header or activates a row; Space selects;
    - a column is resized by dragging its edge, or by Shift+←/→ on its header.
  - **Deviations from the design:**
    - The calendar header's month and year are a label with prev/next buttons, not month and year
      views. PageUp/PageDown move a month, and with Shift a year.
    - Weekday abbreviations are CLDR's: "B.E." (the design has "B.e."), and in English "Mon" (the
      design has "Mo").
    - Neutral badges and avatar initials sit on `--surface-2`, not `--surface-3`. Text-2 on
      surface-3 is 4.4:1; on surface-2 it is 4.8:1.
    - A done step reads "Delivery (done)". Chrome's name for ", done" in a visually hidden span
      was "Delivery , done".
  - **Choices:**
    - **The popover's panel stays in the page while closed (hidden).** Opening it a second time
      would otherwise insert its children twice. The browser found this. What was chosen in it
      (filter checkboxes) is also still there when it opens again.
    - **The command palette's Ctrl+K / ⌘K uses `listen(window, 'keydown', …)`, written out in
      both surfaces.** `on:keydown(window, …)` in `.qx` auto-imports `listen` before the
      templates, while a `.tsx` import stays after them, so the outputs differed (open issue
      below). The palette can leave the key to the app (`hotkey={false}`).
    - **`<Listbox>` gains `inline`** (in place, not floating) and an option `hint` (a shortcut on
      the right), for the palette.
    - **The reorderable list's rows are keyed.** After a keyboard move the grip gets the focus back
      explicitly: a moved node can lose it.
  - **Sizes** (gzip, `qat` not counted). Own, with its limit, then alone:

    | component | own (limit) | alone |
    |---|---|---|
    | DatePicker | 2988 B (4 kB) | 4284 B |
    | DateRangePicker | 2560 B (4 kB) | 3856 B |
    | TimePicker | 1531 B (4 kB) | 2827 B |
    | Calendar | 988 B (2 kB) | 2284 B |
    | DataGrid | 2671 B (5 kB) | 2671 B |
    | CommandPalette | 1048 B (2 kB) | 2987 B |
    | List | 1353 B | |
    | Tree | 1073 B | |

    The rest are under 800 B. Every component is within its limit on "own" (D239). The Azerbaijani
    fallback costs about 300 B, and it puts DatePicker over 4 kB and Calendar over 2 kB on
    "alone". That depends on the owner's own/alone answer (still open, D239).
    - **The "own" number undercounts when a file's components import different things.** It
      subtracts everything the file imports from other files. Calendar uses neither Field nor the
      floating layer, yet both are subtracted, and RelativeTime shows a negative "own". The table
      above gives "alone" too for that reason.
    - The size script now counts only components (capitalised exports), not helpers such as
      `shownRows`.
  - **`QX-UI-FOCUS-REMOVED`:** a ring on the element's `::before` or `::after` counts. That covers
    a card whose title link is stretched over it.
  - **Tests:**
    - `packages/ui/test`: 194 (103 in wave 1). New files: display, disclosure, date, command, grid.
      The az fallback is tested by giving `Intl` Chromium's answer.
    - `examples/ui-gallery`: 73 pass on `qat dev` and on the build (45 in wave 1). They cover:
      - axe on every new section;
      - axe in the open states: popover, date picker (az), range picker with the end previewed,
        time picker, palette filtered, a list row picked up, accordion and tree all open, the
        grid with rows selected and a cell active;
      - the dark scheme, with the range picker and the palette open;
      - keyboard flows, plus two pointer flows in Chrome: dragging a list row past another and a
        grid column's edge.
    - Wave 1's e2e selectors are scoped to their sections, because "Select all rows" and "Clear"
      now also match the grid and the empty state.
    - The full suite: 3624 unit tests; typecheck, lint, sizes (no frozen package grew).
  - **Open issues:**
    - In `.tsx` a user import from `qat/events` is emitted after the hoisted templates, while
      `.qx`'s auto-import comes before them. Fixing the compiler's import order would let the
      palette use `on:keydown(window, …)` in `.qx`.
    - `on:drag`'s `dx` starts after the gesture's slop of a few pixels, so a dragged column edge
      trails the pointer by that much.
- **D241 — wave 2 accepted; the size gate, the az names, import order, the drag threshold** (owner, 2026-10-27).
  - **The size gate is "own"; "alone" is reported.** Each component is measured in its own app:
    - **alone** is the bundle of the component alone (`export { C } from F`);
    - **own** is alone less its app, which is exactly the exports of other files that bundle keeps:
      the core and the components it builds on.
    - A file's other components, and what they import, never count.
    - `own ≤ 0` fails the script, because then the method, not the component, is wrong.
    - The D239/D240 method subtracted everything the *file* imported. For Calendar that was 988 B;
      measured this way it is 1962 B (limit 2 kB). D240's table is replaced by the script's output.
  - **The Azerbaijani date names are `@qat/ui/intl-az`** (`packages/ui/intl/az.js`), a registry
    entry: `globalThis.__qat_intl.az = { date, today, ago }`.
    - The dates keep only the test for Chromium's root-locale answer (the month name "M10"), and
      ask the registry then.
    - `qat dev` and `qat compress` add `import '@qat/ui/intl-az'` to a module that reads the
      registry, only when the app is configured for az (`locales/az.json` or `<html lang="az">`).
      The import goes at the module's end: imports hoist, and source-map lines stay put.
    - An app not configured for az pays nothing. The gallery, an English page with an
      Azerbaijani picker, imports it itself.
    - The package's `exports` has `./intl-az`. The module comes from `@qat/ui`, which a project
      already has for `qat add`, and a build bundles it.
  - **Import order is identical in `.qx` and `.tsx` output.** A file's named imports from `qat`
    and `qat/*` join the auto-import block (core first, then by name, before the templates).
    Before, a `.tsx` import stayed after the templates while `.qx`'s auto-import came before them.
    The command palette is back to `on:keydown(window, …)` in `.qx`.
  - **`on:drag|threshold:<px>`:**
    - A literal; a whole number; on `on:drag` only.
    - The default is 0. `on:drag` never had a threshold: it starts at the pointerdown, and `dx` is
      exact. D240's "4 px of slop" was wrong: the e2e test pressed the column edge's centre, 4 px
      in. That test now expects exactly 170 px.
    - With a threshold, the drag starts when the pointer has moved that far (`start`, then that
      move). A press that moves less is a click, and fires no drag event.
    - It compiles to a test inline, so `qat/events` stays at 397 B over the core.
    - The list's grip uses `|threshold:4`, so a click that focuses it is not a drag. The grid's
      column edge needs none.
    - `.tsx` writes it as `withModifiers(fn, ['threshold:4'])` (the `Modifier` type has it).
  - **Calendar month/year selection** comes with wave 3: PageUp/PageDown with Shift is for
    keyboards, and touch needs a picker.
- **D242 — 9b B2 wave 3: the rest of the set** (owner's go with the wave 2 acceptance, 2026-10-27).
  - **Built** (each a folder: `.qx`, its `.tsx` twin with identical output, its theme CSS):
    - `kbd/` Kbd; `pagination/` Pagination; `breadcrumb/` Breadcrumb (its middle collapses into a
      `<Menu>` past four levels);
    - `otp/` OtpField; `color/` ColorField;
    - `slider/` Slider, RangeSlider and Rating;
    - `upload/` FileUpload;
    - `shell/` TopBar and Sidebar (collapsed to 56 px, each item named by a `<Tooltip>`);
    - `framework/` LoadState (a `load()`'s three states and its reload overlay), ErrorFallback (for
      `{try}…{catch}`), IslandMarker and Inspector (devtools' chrome);
    - `week/` WeekView (the design's week calendar).
    The set has 65 components in the manifest.
  - **The calendar's month and year are `<Select>`s** (owner, wave 2 acceptance: PageUp/Shift is
    for keyboards, not touch).
    - The grid is named by a hidden live title.
    - A date picker's popup does not close when a pick is made in their floating listbox.
    - Calendar's own size is 1781 B (limit 2 kB): Select and Listbox are code it builds on.
    - `@qat/ui/intl-az` gives the month on its own too ("oktyabr").
  - **Choices:**
    - **The rating is a slider** ("3.5 of 5": one Tab stop, ←/→ by a half), not the design's
      radiogroup. Halves as radios would be ten of them.
    - **FileUpload uploads nothing.** `add` gives the app the accepted files; `items` shows their
      progress and errors back, with Retry and Remove. Files too large, or of a kind `accept` does
      not name, are refused in place with the reason.
    - **WeekView:**
      - a drag down a day (`on:drag|threshold:4`) draws a new event, snapped to 15 minutes;
      - the keyboard's way is each day's "New event" button, visible when focused;
      - an event's own press stops at the event (`on:pointerdown|capture|stop`): the day's drag
        captures the pointer at the press, and the click would go to the day.
    - **Values that change are drawn by index, never by value: slider thumbs and OTP cells.** A
      `{for}` over primitive values re-creates the node whose value changed, and the focus goes
      with it. Each key press on a thumb lost the focus; the unit tests found this.
      **Pagination** redraws its window of pages, so after a choice the focus goes to the current
      page.
  - **Found in Chrome, fixed:**
    - A press on a slider's track gave the nearer thumb the focus, then the mousedown took it back
      to the page. The press is held back now.
    - A click on a week event went to the day (pointer capture, above).
    - A week event's `aria-label` differed from its visible text (axe). Its name is now its text:
      the title and the time.
  - **The compiler:**
    - **`QX-REDECLARED`:** a name declared twice in one scope is an error. Found writing the
      gallery: a second `let tab = state(…)` compiled without a word, and the module would have
      thrown a SyntaxError in the browser. The scope analysis records it; `var` twice, overloads
      and inner shadowing stay fine.
    - On the way: the upload's refusals are written as Prettier settles them (the repo-wide
      idempotence test).
  - **Sizes** (own, the gate; alone, reported):
    - the largest own: Calendar 1781 B, WeekView 1665 B, FileUpload 1656 B, RangeSlider 1312 B,
      Slider 1244 B, Inspector 1145 B; the rest under 1 kB;
    - alone above 2 kB: Breadcrumb 2987 B (it carries Menu), WeekView 2405 B (the date
      helpers), Calendar 5008 B, DatePicker 6142 B, DateRangePicker 6067 B (with the Selects).
  - **Tests:**
    - `packages/ui/test`: 234 (194 after wave 2). New files: inputs3, wave3; and the date header.
    - `examples/ui-gallery`: 94 pass on `qat dev` and on the build (73 after wave 2). They cover
      axe on every new section and in the open states (the breadcrumb's menu, the calendar's
      month list, a focused thumb, a refused file, the collapsed sidebar with a tooltip, the
      inspector on another tab), and keyboard flows, with pointer flows for a track press and a
      week drag.
    - Full suite: 3731.
  - **Not built:** the design's chips input, anchor nav and code block are not in the wave list.
    B5's docs site is where the code block and anchor nav belong.
- **D243 — B2 accepted; ChipsInput; `qat add` prints both sizes; a note for 9c** (owner, 2026-10-27).
  - **B2 is accepted: 65 components.** D239–D242 stand.
  - **ChipsInput** (`chips/`; design: "Chips input, Backspace removes the last"). It was in the
    design and missing from the wave list.
    - Pills on surface-2 inside the control, each with its remove button.
    - Enter or a comma adds what was typed; a pasted list adds each new value.
    - Backspace in the empty input removes the last.
    - `validate` refuses a value with a reason, said under the field; `max` caps the count.
    - Each change is said in a live region. `bind:values`.
    - Own 925 B, alone 1610 B. Tests in both surfaces; the gallery's axe (a refused value) and keyboard flow.
    The set has 66 components.
  - **`qat add` prints both numbers for each component** it copies (gzip, qat not counted):
    - **own:** what it adds once the app has what it builds on (the gate);
    - **as the first component:** everything it copies (alone).
    The gap is the sharing. `qat add --list` prints both too. The measurement moved into
    `measure()` in `packages/toolchain/src/add.js`, and `pnpm size`'s script calls the same
    function, so the number a user sees is the number gated.
  - **Carried to 9c:** `QX-FOR-KEY-FOCUS`, a compiler warning for a focusable element in a `{for}`
    keyed by a value that changes (the slider/OTP bug class, D242). It is recorded here, not in
    ROADMAP.md: that file is generated from the owner's prompts (`scripts/roadmap.mjs`).
- **D244 — 9b B4: every style a page loads is checked; `qat/ui` passes `qat check` with zero** (owner's 9b prompt, 2026-10-27).
  - **What was open from additions §5.1–5.3**, found by running `qat check` on the gallery (all of
    `qat/ui`, both surfaces): 854 `QX-CLASS-UNKNOWN`, 172 `TS2882`, 9 `QX-EVENT-UNDECLARED` and
    67 type errors.
  - **A stylesheet anything on the page loads is global, because CSS is not scoped.** The global
    stylesheets are:
    - the `index.html` links;
    - every plain CSS import anywhere in the import graph of its module scripts, a component's
      own `import './badge.css'` included;
    - the `@import`s inside them, relative or from a package (a package's stylesheet only:
      `@import 'tailwindcss'` resolves to its JS, and Tailwind is read on its own).
    Before, only the entry module's own CSS imports counted, so no component's classes were known.
  - The 11 unknown classes left were real hook classes with no rule. Each has a rule now (an
    explicit `.ui-size-md`; the list wrapper's and the context area's layout; skeleton rows
    without hover; the toggle's label).
  - **`QX-TOKEN-UNKNOWN` runs over the project's own `.css` files.** Every `var(--x)` without a
    fallback must name a custom property that some stylesheet declares: a global one (the theme's
    tokens through the graph) or any project sheet. Lint key `token-unknown`. `qat/ui`'s theme
    passes with zero. The toast's duration, set inline, gained its fallback
    (`var(--ui-toast-ms, 5s)`).
  - **TypeScript 6 checks side-effect imports.** `qat`'s types declare `*.css` (its CSS text) and
    the asset kinds (their URL), as the toolchain serves them (`types/assets.d.ts`). Every project
    that imports CSS got `TS2882` before.
  - **A component that forwards every event (`on:*={props}`) declares them all.** The compiler
    marks it (`forwards` in its meta), and `<Button on:click>` is no longer `QX-EVENT-UNDECLARED`.
  - **The types `qat/ui` needed, fixed in `qat`'s types:**
    - **An array payload is one value; a tuple is positional arguments.** `'update:values':
      string[]` was read as variadic strings. A tuple has a literal length; an array's length is
      `number`. The runtime always did it this way.
    - `Bound<T>` takes a signal that may hold `undefined`, so it can bind an optional prop.
    - `on:*`'s type has an index signature: a props object passed to it is never a weak type.
    - `withModifiers` takes `(e, el, value)` handlers.
  - **The components:**
    - Positional events are emitted positionally: the grid's `resize(key, px)`, the list's
      `reorder(from, to)`.
    - The range slider's value is declared `number[]`.
    - `.tsx` handlers name the field value's type (`v: string`), so D238's union is narrowed.
    - `!` where a closure loses TypeScript's narrowing; `autocomplete` as `AutoFill`.
    - The virtual list's scroll is `|throttle:16` (`QX-EVENT-UNTHROTTLED`).
  - **Variants and `@apply`** were done in Phases 3–4 (D91; the corpus covers string, union,
    boolean and nullable variants; Tailwind v4 `@apply` without `@reference`). They are unchanged.
  - **The gate:** `packages/ui/test/check.test.ts` copies every component into the gallery, as
    `qat add` does, and expects `checkAll` to report nothing.
  - **Tests:** language `styles-graph` (the import graph, the token check); compiler protocol
    (forwarding). The full suite is 3747; the gallery is 96 on dev and the build.
- **D245 — 9b B5, part 1: the docs on qat/ui — the chrome, the landing page, a page per qat/ui folder** (owner's 9b prompt, 2026-10-28).
  - **Routes.** The landing page (design "Home v2") is `/`; the introduction (docs/README.md) moves
    to `/docs`; every other docs page keeps `/<slug>`, so no link in docs/ changes. The docs layout
    sits under the key `''` (it adds no path), which the router's flatten already allowed.
    `/README` redirects to `/docs`.
  - **The chrome (design "Docs v2").** A 56 px top bar on surface: the mark, the search button (⌘K
    or Ctrl+K, and `/`) opening qat/ui's `<CommandPalette>` with its new `filter` over the docs'
    search index (no query: every page by group; a query: the index's best sections, then the qat/ui
    pages by component name), the theme and the language; on the landing page the site's sections
    and "Get started" instead. Sidebar 240 on surface, the current page surface-2 with the 2 px
    accent bar; page column 680 for text, 880 for code; "On this page" 200 with "Edit this page" and
    "Report a problem"; where the page is (group / page). On a phone the sidebar is the design's
    bottom sheet behind "Menu" (Close, Escape, a followed link close it).
  - **The palette loads on first use** (`<Dynamic>` over a dynamic import); ⌘K is the site's own
    listener, the palette's is off (`hotkey={false}`). A page that never searches never pays for it.
  - **Code blocks (design "Code"), at build:** a bar with the file (a fence's second word, else its
    language), the line count and the reactive names, "Open in the playground", Copy; numbered
    lines (a CSS counter: never copied); highlight.js's classes, then Qat's: every macro call in its
    concept's colour (state, derived, load, effect), every name a `state`/`derived`/`load` declares
    coloured and underlined where it is read, with a legend. Hovering a name lights its reads and
    says "tip is state, read in 3 places" (a delegated listener, src/code.js). A blockquote is the
    design's callout.
  - **The landing page:** every number is read or computed at build, never typed — the runtime
    from `scripts/size/frozen.json` (4,135 B → "4.1 kB"), the server render's p95 from
    `benchmarks/scale/results/phase-9a-a1-server.json` (20.9 ms) with the app's size from
    docs/scale.md, migrate's coverage from `launch/out/numbers.json` (118 of 122, 97 %). Bill.qx
    is a real component the hero renders; the mode table adds its compiled gzip (540 B) to the
    gated runtime and resume sizes; the diagnostic block is `qat check`'s real finding on a real
    search box (`QX-EVENT-UNDEBOUNCED`); the .qx/.tsx pair is compiled at build and says "the same
    output" only when it is (298 B); "Comes from React" is `qat migrate` run at build. Copy in az
    and en (`landing.*`, static keys, so the build files them under the landing page's catalog).
    **Deviations from the design:** its sample code used a fictional API — the page shows the real
    files. "Built for the long run" keeps route budgets and "nothing leaves your servers" (vitals
    post to your own origin only; anything else throws) and replaces "codemods with every breaking
    change" — there is no `qat upgrade` yet — with "components you own" (`qat add`). The footer
    keeps its links; the theme and language are the top bar's (one of each per page). No version
    select (there is one version).
  - **qat/ui's pages: one per folder of the set** (41 — what `qat add <folder>` copies), each
    component in its own section with its props and events (custom-elements.json) and its tag,
    the folder's live example (src/ui-examples/<folder>.qx, the page itself, rendered at build and
    resumed) above its source (shown as it reads after `qat add`: `./ui/`), the `npx qat add`
    command, and the keys it answers (plugins/ui-keys.js: content, never in the site's code). The
    sidebar lists them under the qat/ui index while one is open; elsewhere the index (`/ui`) and the
    palette find them. VirtualList has no page: it is not one of the manifest's elements.
  - **What running qat/ui on server-rendered (static) routes found, fixed:**
    - **`routes.route()` on the server kept the first request's route** (a `computed` over a plain
      variable): every prerendered page after the first rendered with the first one's path (the old
      sidebar's `aria-current` had it too). It is read each time now; test in router `server-once`.
    - **`on:update:open={fn}` on a component compiled to `'on:update-open'`** (the gesture spelling
      the scanner uses for one-colon TSX names): the emit never reached it. The written name is
      used now; test in the events corpus.
    - **The stylesheet graph follows dynamic imports and the route table** (`page()`, `layout()`,
      `catch:`): a route's components load their CSS into the same page. Before, every class of a
      route-split app's components was `QX-CLASS-UNKNOWN` (863 in the docs).
    - **qat/ui:** `href` props are `QatHref` (`qat` now exports the type): with typed routes a plain
      `string` was `TS2322`; the manifest generator reads `QatHref` as an attribute type. The
      palette's ⌘K listener and Popover's outside press moved into `mount` (setup has no `window` or
      `document` on a server; Popover's panel renders while closed). The dates' and week's default
      locale is `pageLang()` in `_core` ('en' on a server). Toast's module-scope list is marked
      `qat-ignore QX-SERVER-GLOBAL` (toasts come from events, which happen in the browser).
    - `qat/on`'s `outside()` itself still reads `document` at setup: changing it would grow a
      frozen package. Decision for the owner below.
  - **Sizes (gzip).** The site's code 47.6 kB (35.4 when set; gate 45 → 50 kB): the landing page,
    the palette (lazy) and the chrome. CSS 10.8 kB (gate 8 → 12 kB). The gallery is gated on its
    own: 65.4 kB JS in 60 chunks (gate 90 kB), 31.6 kB CSS (gate 40 kB). First load per route: docs
    pages 50–56 kB, `/` 51.9 kB (gate 60); a qat/ui page carries the component it shows, so its own
    gate is 80 kB (the week view 72.7). **The first-load gates no longer count the router's viewport
    prefetch** (IntersectionObserver stubbed in those two tests): it is idle work after the load,
    and the landing page's links lead to different pages where a docs page's share one chunk — with
    it, `/` is 68.6 kB. Two savings on the way: `pageName` writes its key inline (a variable key
    gave its chunk the whole catalog: /play's first load 62.5 → 59.6 kB), and each page's table of contents
    moved from the page index into the page's own chunk, read by the docs layout's load.
  - **Owner decisions:**
    1. The first-load gates without viewport prefetch (above) — or keep counting it and trim the
       landing page's links.
    2. For 9c: `on:outside` (and `on:<event>(window, …)` event signals) on a server route — make
       them inert on the server in `qat/on`, paying the bytes of a frozen package, or keep it a
       component's job (`mount`).
    3. For 9c: `QX-SEO-CLIENT-ONLY` flags the controlled-prop mirror (`watch(props.open, (v) => (open
       = v))`), which the server renders from the prop: 17 false positives in qat/ui. And qat/ui's
       own English words (aria labels, "New event") are `QX-I18N-BARE-TEXT` in an app with
       catalogs: 134 warnings in the docs.
  - **Tests:** docs e2e 101 (site: the palette, the landing page, a qat/ui page, the phone sheet,
    Copy); docs unit 46 (code blocks; every folder has a route, an example and the manifest's
    props); router, compiler and schema tests as above.
- **D246 — 9b B5, part 2: `examples/admin`, Kassa's orders page from qat/ui** (owner's 9b prompt, 2026-10-28).
  - **Built as an app builds it:** `qat add button shell input select table badge avatar breadcrumb
    dialog list timeline toggle toast empty --qx --force` copies the components (and what they
    reach, and the theme) into `src/ui/` (ignored by git; the scripts and CI run it), then `qat
    compress` and `qat preview`. One route, `mode: 'server'`: the orders come from the route's load
    (`src/data.js`, a backend's answer in memory); `?q=` and `?status=` are `query()` signals, so the
    server renders the list a shared link asks for. In the browser: search, the status filter
    (`<Select>`), selection with its bar, the order's side sheet (details, history, a note, the
    courier toggle), cancel behind `<Confirm>`, the toast whose Undo puts the order back. On a phone
    the table is cards (qat/ui's Table) and the navigation a sheet behind Menu.
  - **Deviations from the design:** a row click selects it (qat/ui's Table); the order opens from
    its number and from the row's Open action. The phone's navigation is a bottom sheet (qat/ui's
    Dialog), not a left drawer. The date-range button, rows-per-page and paging are left out (eight
    orders). The sidebar's footer ("Kassa 4.0.2, 41.2 kB") is left out: a number nobody measured.
  - **What it found, fixed:**
    - **Dialog's `slot="actions"` never rendered.** Slotted content arrives as `slots.<name>` (the
      compiler's protocol since Phase 2, in the corpus); Dialog read `props.actions`. It reads
      `slots.actions` (or the `actions` prop) now, both surfaces; test in `dialog.test.ts`. The
      gallery's dialog had no buttons. docs/components.md documented the same wrong form (slot
      content "goes to the prop of that name"): corrected to `slots.name`.
    - **`qat check` saw `on:update:open` on a component as `update-open`** (QX-EVENT-UNDECLARED): the
      checker's usages use the written name too (D245's fix covered the output only). Test in the
      events corpus.
    - **Dialog `variant="side"`:** the design's 560 px panel the page's height at the right, a bottom
      sheet on a phone (CSS; the body shrinks so the actions stay on screen).
    - `qat add`'s "with …" line lists the whole batch's folders for each component, not each one's
      own reach: cosmetic, noted for 9c.
  - **Tests:** admin e2e 5 — without JavaScript (the server's list, filtered by the URL), the desktop
    flow end to end, the phone, axe (WCAG 2.1 AA) in light and dark on the page, the sheet, the
    confirm and the phone. In CI after the devtools cases.
- **D247 — 9b B5, part 3: the owner's review of D245/D246, Lighthouse on every page** (owner, 2026-10-28).
  - **Owner's decisions:** D245 accepted — the first-load limits exclude the router's viewport
    prefetch, and the report gives both numbers. D246 accepted — the site 50 kB JS / 12 kB CSS, the
    gallery 90 / 40; the 80 kB first load of a qat/ui page is **provisional**: re-measured in 9c with
    the example's source lazy-loaded (a component page should not need 80 kB). The design deviations
    stand (the landing page's honest claim, row-click selection, the bottom sheet on a phone).
    QX-SEO-CLIENT-ONLY's false positive on controlled props goes to 9c. **qat/ui's own English
    strings as a catalog (`@qat/ui/intl-en`, intl-az's mechanism):** estimated over a day (about 80
    strings — 15 bare texts, 26 default labels, the aria labels — across some 30 components and
    their twins, an az catalog, a key check, sizes and gallery tests re-measured), so it is **the
    first item of 9c**.
  - **Lighthouse, run 1** (67 routes × light and dark, Lighthouse 13.5, mobile, simulated
    throttling): 126 of 134 runs ≥ 95; `/ui/checkbox` 84, `/ui/disclosure` 85, `/ui/select` 87,
    `/ui/input` 94 in both schemes, each from layout shift (CLS 0.11–0.27).
  - **The cause, fixed in the toolchain: a server-rendered page linked only its route chunk's own
    stylesheet.** A component the bundler moves into a shared chunk (checkbox, input, select, the
    accordion: used by more than one page) keeps its CSS there; the page painted unstyled and
    shifted when the module loaded the sheet. `moduleMap` (server-build.js) now lists the
    stylesheets of every chunk the route's module imports statically, once each. Every server and
    static app gets it. Test: `server-css.test.ts`. Those four pages: CLS 0, 95–97.
  - **Run 2, every page again** (results/lighthouse.json): 142 of 144 runs ≥ 95 (72 routes now);
    accessibility, best practices and SEO 100 everywhere; performance median 97. **Under 95:
    `/ui/week`, 84 in both schemes (CLS 0.238).** `/ui/grid` dark passes at 95 with CLS 0.10.
  - **Why: a server renders no style.** D132 keeps inline styles out of server HTML (the site's CSP
    is `style-src 'self'`), and `style:` bindings are applied through the CSSOM when the page
    resumes. A component whose layout comes from `style:` — the week view's height, columns and
    event positions; the grid's height and column widths; the slider's thumbs — is laid out without
    them until then, and moves. Not fixed in B5: the fix is the framework's, and the owner's call
    (below).
  - **Owner decision:** how a server-rendered page carries `style:` values under a strict CSP.
    Recommended: the server collects them into one stylesheet per page — `[data-qs="n"] { top:
    96px }` rules, the elements marked — linked as a file in a static build (`style-src 'self'`
    holds) or inline with the request's nonce in server mode, removed once the page resumes; as its
    own entry point with its own limit (`@qat/server` is frozen). Until then a component can keep
    its default layout in CSS (the week view's 7 columns and 384 px), which helps only when the app
    uses the defaults.
- **D248 — 9b B5, part 4: a server-rendered page carries its `style:` values; test servers on picked ports** (owner, 2026-10-28).
  - **Owner's decisions:** Lighthouse accepted (142/144); the shared-chunk CSS fix (D247) is a
    server/static bug, every app had it. `/ui/week` done now, before B6, as proposed: the server's
    `style:` values in one per-page stylesheet, removed after resume, a new entry point, no byte in
    `@qat/server`; gates — `/ui/week` ≥ 95, DataGrid CLS 0, Slider CLS 0, `style-src 'self'`
    unchanged on the static site, pages without `style:` values byte-identical. Every server a test
    starts on a port the system picks.
  - **`@qat/server/styles`** (new entry; limit 4.5 kB with the render core it reads, measured 4.18;
    `@qat/server` and every frozen package unchanged). It records the elements a pass gives a style
    (the `SNode.style` getter, per pass), and after it (`ext.done`, beside `@qat/server/form`'s:
    either order) marks each element still in the page `data-qs="n"` with one rule,
    `[data-qs="n"]:not([style]){top:432px;height:72px}`. **Removed after resume without a byte in
    the browser:** resuming sets the styles through the CSSOM, which gives the element a `style`
    attribute, so the rule stops matching by itself (resume's own head clean-up runs before the
    first pass applies styles: too early). Values with `;`, braces, `<`, `\` or `url(` are left to
    the browser.
  - **Never inline, so `style-src 'self'` holds:** a static page's rules are moved by `qat compress
    --static` to `assets/qs-<hash>.css` (linked with its integrity); a server's handler is wrapped in
    `withStyles`, which links `/__qat/qs/<rules>.css` and answers it itself — the rules base64url'd
    in the URL (no state: any instance answers), served only when they have exactly the shape it
    writes, so the endpoint can serve nothing else (tests: arbitrary CSS and a `url()` beacon are
    404). Rules over 6,000 bytes are dropped (the page behaves as without the module). **Deviation
    from "server: nonce inline":** an inline `<style nonce>` broke the shop's server-mode CSP test —
    `qat preview` and the default csp.json policy have no per-response nonce, so the block was a
    violation. The `<style>` the handler writes still carries the nonce placeholder, for a server
    that replaces nonces and does not wrap its handler.
  - **What the build writes:** every server preamble imports it; the node entry and both edge
    adapters wrap their handler (`withStyles(…, { base })`).
  - **Gates:** `/ui/week` 97 light / 97 dark (was 84); `/ui/grid`, `/ui/slider` and the other five
    pages with `style:` values CLS 0 (96–97); `style-src 'self'` unchanged and no inline style on the
    static site; of the docs' 73 pages the 65 without `style:` values are byte-identical (hashes
    compared before and after), the 8 with them gain a link and `data-qs`.
  - **Found on the way, fixed:**
    - **The week view loaded the date pickers' stylesheets** (input, select, listbox, menu, date) for
      three helpers: `add`, `format`, `iso` are in `date/days.ts` now (no stylesheet; `date.qx`
      re-exports them). `/ui/week` links 3 stylesheets instead of 7.
    - **`qat compress` gave the az registry import only to compiled components** (`.qx`, `.tsx`);
      `qat dev` gives it to every module of the app. A plain module that reads `__qat_intl` gets it
      in a build too now.
    - **The program-graph job read the route tables outside its retry** (`routeChunks`, the chunks'
      lazy value): when an incremental build's chunks changed and the route table had not, the build
      failed with "Symbol(missing)". Both reads ask for what they lack now. Test: a module two
      pages start sharing, incremental build byte-identical to a clean one (it failed before).
  - **Ports:** `scripts/test/free-port.mjs` picks a port (port 0) once per run and keeps it in the
    environment (Playwright's workers inherit it). Converted: every single-server Playwright config
    (admin, build-targets, devtools-cases, docs, lib-react, playground, plugins, report-cases,
    router-cases, shop and its devtools config, ssr, ui-gallery, vitals-cases), bundle-cases (its
    three servers), the docs-commands test (`--port 0` on every dev and preview command — it passed
    with a leftover process on 5173), devtools-build's generated configs. **Not yet: federation (three
    configs) and workerd** — their ports are in the apps' own configuration (the shell's
    `qat.federate.js` remote URLs, build.js) and in the specs' URL checks; next.
  - **Measured near the gate:** qat/ui pages score 95–97 (FCP about 2.0 s against the docs' 1.5 s:
    each links its components' stylesheets); `/ui/date` dark measured 94 once, 97 and 96 on re-runs.
    The 9c re-measure (D247) covers it.
  - **Tests:** server `styles.test.ts` 7, toolchain `static-styles.test.ts` 3, the incremental graph
    case; e2e green — docs 121, admin 5, ssr 13, gallery 96, shop server and static 25 each (its CSP
    test included), workerd 10, bundle-cases 5.

- **D249 (2026-10-28) — 9b B6: the editor and the diagnostics speak one template, in English and
  Azerbaijani.**
  - **Template:** every code's registry entry is `[severity, sentence, fix line]`. Rendered
    (`renderDiagnostic(d, locale)`): line 1 `QX-CODE` and one sentence — what, where, the
    consequence; line 2 `→` and the fix-its' titles joined by ` · ` (the registry's fix line where a
    diagnostic has none of its own). Sentence case, no final period, no "!", no "error:" prefix. A
    location (where a block opened, the file that declares a component) is a related location
    (`Diagnostic.related`, LSP `relatedInformation`), never written into the sentence. A diagnostic
    carries its placeholders (`args`), so any locale renders it from them.
    Reason: one shape for every surface (terminal, LSP, `--json`), and agents get the action without
    parsing prose.
  - **Azerbaijani catalog** (`messages-az.ts`, every code). The LSP renders in the editor's locale
    (`initialize` params: `locale`); `qat check` in English. Lint (`diagnostics-templates.test.ts`):
    both catalogs have every code, the same placeholders, the sentence rules; a snapshot of every
    code rendered in both locales — a changed message is a reviewed change.
  - **`qat check --json`: new optional field `action`** — the rendered `→` line. Additive to
    `check/v1` (no `additionalProperties: false`, required set unchanged). Reason: the remedies that
    lived inside messages (`use store.scoped(…)`) moved to the fix line; JSON readers keep them.
  - **QX-SNAPSHOT (new, warning):** `const x = <an expression reading state/derived/a prop>` in
    setup, then shown in the template or read in an effect, is read once. Fix-it: `let x =
    derived(…)`. Not reported: functions, values read only in setup, `.tsx` (reads are explicit),
    `qat-ignore`. Corpus: 11 cases including the fix-it round trip.
  - **Hover cards** (`@qat/language` `cards.ts`): name in mono · kind, a facts table, at most one
    code block, footer `Open · Explain · Docs`; Explain is a trusted `command:` link. **Inlay hints:**
    `· text`, ≤ 24 characters, one per node — the reader count on a reactive value, the source
    locale's text after `t('key')`. **CodeLens:** above a component `n readers · explain` (server);
    above a route in `routes.js` `mode · chunk size · budget` (extension, from `dist/report.json`).
  - **VS Code extension:** concept decorations in the docs' palette (state, derived, load, effect,
    error; weight 500; light and dark), gutter marks for an island's page and an `invariant(…)`,
    each switchable (`qat.decorations.*`); Explain webview (`qat.explain`) on qat/ui's tokens, badge
    and table styles, CSP `default-src 'none'`, no scripts.
  - **Deviations (to decide or 9c):**
    - `@qat/eslint-plugin` keeps the `code: message` one-line form (ESLint's own report shape).
    - Phrases computed into placeholders (e.g. "starts a request") stay English inside az messages.
    - Inlay categories not added: folded static, cache key, island (only reader count and i18n text).
    - CodeLens `golden states` omitted (needs the snapshot runner's index; 9c); the
      "unmodeled rule" gutter mark not added (no source of truth for it yet).
    - Devtools panel not restyled as a drawer; the extension README's screenshots not taken and
      its text not rewritten (screenshots need VS Code running on the owner's machine).
  - **Tests:** compiler 1330 + template lint over every code (2 × codes) + snapshot; language 167
    with `lsp-cards.test.ts` (shop: hovers are cards, hints ≤ 24, CodeLens); vscode
    `surface.test.ts`; whole suite 4311 passed. Sizes: no runtime change, frozen packages unchanged.

- **D250 (2026-10-28) — 9c A1: no test server on a fixed port.** Federation (three Playwright
  configs) and workerd now pick every port (`examples/federation/ports.js`,
  `examples/workerd/ports.js`, over `scripts/test/free-port.mjs`). The ports reach the apps through
  the environment (`QAT_TEST_PORT_FED_<APP>`, `QAT_TEST_PORT_WORKERD_<NAME>`): the shells'
  `qat.federate.js` and `build.js` read them, and keep their documented ports (4301–4304, 4393)
  when run by hand. The specs build every URL from `origin(app)`; the docs' robots.txt check reads
  the site URL from `prerender.mjs` (`SITE` is a site address, not a server). **Gate**
  (`scripts/test/ports.test.ts`): no literal port in any test, e2e spec or Playwright config.
  Eight unit-test files are listed as exempt, each with its reason: their URLs with ports are data
  no socket binds or reaches (a stubbed fetch, a parsed argument, the Vite port `migrate` converts).
  Reason: the owner's rule is about servers a leftover process could block; rewriting data URLs would
  test nothing more. The gate also fails if an exempt file stops having a port, so the list stays
  true. Runs: federation 15 passed + 1 skipped (devtools runs in its own config), dev 6, devtools 1,
  workerd 10.

- **D251 (2026-10-28) — 9c B1, first two debts (pulled ahead of A2; owner accepted the order):
  qat/ui's own words, and QX-SEO-CLIENT-ONLY on controlled props.**
  - **Words.** Every user-facing string of a qat/ui component (80: labels, aria-labels, defaults,
    status text) goes through `say('key', 'English', vars?)` in `_core` — the registry's word for the
    page's language (`__qat_intl.<lang>.words`), else the English written at the call, `{name}` holes
    filled. English stays in the components: zero bytes for an English app (owner: accepted). The
    lint sees no bare text in library code, because the text is an expression with its catalog key.
    `@qat/ui/intl-en` is the catalog only, generated from the components' say() calls by
    `scripts/words.mjs`. The toolchain never imports it (owner: accepted as catalog-only).
    `@qat/ui/intl-az` gains `words`, every key, the same holes; it replaces a word, never adds one.
    Test (`words.test.ts`): en.js is up to date, every .tsx twin says the keys its .qx says, az has
    every key with the same holes, say() on an az / other page. On the docs site, library bare text
    30 → 0. The site's own 103 remain: the rest of the 134 → 0 gate, later in B1. Sizes: every
    component within its limit (Table own 1,706 B, WeekView 1,678 B); frozen packages unchanged.
  - **QX-SEO-CLIENT-ONLY.** A `watch(src, (v) => (x = …))` whose write is the state's initial value
    with `src` as `v` (`let x = state(!!props.open)`, `x = !!v`) mirrors a prop: the server renders that
    value, so it is not reported. Text comparison, whitespace ignored; anything else is still
    reported. Corpus: four mirrored forms not reported, three near-misses reported. Tabs' width
    measure (`fit`, filled in mount) carries a `qat-ignore` with its reason (the server renders every
    tab, which is what a crawler should see). Library diagnostics on the docs site: 0.
  - **Template second locale: `az`** (owner): qat/ui has its words there.

- **D252 (2026-10-28) — 9c A2 (9b B7): `qat init --template admin | shop | docs`.**
  - **What a template is:** a whole app in `packages/toolchain/templates/<name>/`. Placeholders in it
    are `__APP_NAME__` (the directory's name in title case: the brand until yours), `__app_name__`
    and `__QAT_RANGE__`. `_gitignore` is written as `.gitignore`, because npm drops a package's
    dotfiles. `init` adds `.github/workflows/ci.yml` (`qat check`, then `qat compress`), AGENTS.md
    and CLAUDE.md. It copies the qat/ui components with `qat add` (`TEMPLATES` in init.js), so
    they are the app's own code. The app keeps `@qat/ui` as a dependency only for `@qat/ui/intl-az`.
  - **admin** (from examples/admin): the orders page with every text as `t('key', 'English')`.
    The sample data is neutral, and the mark and favicon are placeholders. Its routes are
    `'island'`, not `'server'`: on a server route `check` warned QX-SERVER-INTERACTIVE (avatars and
    the timeline resumed for nothing), and island keeps them HTML.
  - **shop** (examples/shop, stripped, on qat/ui): a TopBar layout with the cart's count, the
    front page and products as Cards, product pages, a cart (`store`, persist local), a checkout on
    `form()` with qat/ui's Field, and done. The catalog is `'island'`; cart, checkout and done are
    client pages. The checkout's inputs carry an aria-label beside the Field's label, because
    QX-A11Y-LABEL does not see the label across the component. B1's `<Field name>` replaces both.
  - **docs** (a stripped docs site): `content/NN-slug.md`, rendered by a local plugin
    (markdown-it 15.0.3, already pinned in the repo, raw HTML off). The file name gives the order and
    the address, and the first page is `/`. It has a sidebar, "On this page", previous and next,
    ⌘K search through qat/ui's CommandPalette, a phone sheet, and `'static'` pages
    (`compress --static`).
  - **i18n:** `en` holds every key, from the code's defaults (`qat i18n extract`). `az` is the
    second locale with every value `TODO` (owner). A language menu sits in each top bar.
  - **Compiler:** QX-HTML now honours `qat-ignore` (the docs page inserts its own build-rendered
    Markdown). Corpus case added.
  - **Gate, measured** (`templates.test.ts`, 15 tests): for each template, `qat check --json` has 0
    diagnostics; `i18n extract` has nothing to add, en has no TODO and every az value is TODO; no
    placeholder is left and the favicon is not Qat's; `qat compress` builds it (docs statically).
    `qat init` → first page in Chrome took admin 2.6 s, shop 1.9 s, docs 1.7 s. That is without
    `npm install`: the test links the workspace packages offline, and on the CI runner the install
    comes on top of these seconds.
  - **Not yet:** Lighthouse ≥ 95 on each template's first page. It is a gated number, so it waits
    for the owner's go on a quiet machine.

- **D253 (2026-10-28) — the core did not shrink: two measurements, both kept.** The 9b report quoted
  `core 3.93 kB of 4.06 kB` from `qat compress`'s summary line. That line is not the frozen-core
  measure:
  - **The frozen core** (size-limit, `pnpm size`, `scripts/size/frozen.json`): `qat` core 4,135 B of
    4,150 B, as in Phase 8, unchanged to the byte. This is the gated number, so the limit stays.
  - **`qat compress`'s line:** first, the core trimmed to the units this one app uses (the template
    apps: 3.90–3.94 kB). Second, the full core as compress builds it (Rolldown's minifier, Node's
    gzip: 4.06 kB). That is a different bundler and minifier from size-limit's, so it is ~75 B
    lower for the same code.
  Reports quote the size-limit number for the core. Where they quote compress's per-app trimmed core,
  they name it as that.

- **D254 (2026-10-28) — 9c B1: the docs site without bare text, `<Field>`, QX-FOR-KEY-FOCUS, and an
  index a key can read.**
  - **Docs: QX-I18N-BARE-TEXT 134 → 0** (the gate). The library's 30 went in D251. Of the site's own
    103:
    - the chrome (the qat/ui page layout and index) goes through `t()`, with en and az;
    - brand names carry `i18n-ignore`;
    - the live samples (src/ui-examples, home/Bill.qx) carry `i18n-ignore` on the element holding
      the text. The site shows a sample's source without the mark (`shown()` in plugins/docs.js):
      the mark is the check's and never reaches the output, so the source shown is the code that
      runs.
    The site's nine QX-HTML warnings are ignored where they stand, with the reason (its own
    build-rendered HTML). Left on the docs site, not gated: QX-SERVER-INTERACTIVE 48 (its `<Doc>`
    pages), QX-SEO-CLIENT-ONLY 2, QX-EVENT-UNTHROTTLED 1.
  - **`<Form>`, `<Field>`** (`qat/ui` `form/`, 67 components). `<Field name label help?>`:
    - the label, the control, the help or the error, and the required marker, bound to
      `f.field(name)`;
    - the control is an `<input>` whose type, required and limits come from the schema or the
      contract (f.field sets them), or the one control given as its child (`<textarea>`, `<select>`);
    - it is bound by `of={f}` or by the `<Form of={f} submit>` around it (context: `@qat/form` is
      frozen and cannot provide).
    Own sizes: Field 415 B, Form 368 B. Tests in both surfaces over a real form() (the source on the
    same runtime). It is in the gallery (axe, keyboard) and the docs (`/ui/form`).
    Uses:
    - the shop template's checkout: `<Form>` replaces the aria-label workaround (D252);
    - examples/admin: the note is a form() with `<Form>`;
    - examples/shop's checkout: `<Field of={f}>` inside its own `<form on:submit>`. The program
      graph, devtools and repro tests read that structure, so it stays.
    The shop copies `form/`, `input/` and `_core/` into src/ui and commits them (the code is the
    app's). It maps the tokens they read to its own palette in global.css; the copied theme is
    unused and ignored. Its esbuild build collects the components' CSS into dist/src/ui.css.
  - **QX-A11Y-LABEL:** a control given to a component with a `label`
    (`<Field label><textarea /></Field>`) is that component's to label.
  - **QX-FOR-KEY-FOCUS (warning, .qx).** It fires on a `{for}` over values (no key, or
    `key={item}`) whose row both holds a focusable element and changes its own value in place:
    it writes `list[…]`, or it edits a control bound to the value itself. A list of distinct values
    that rows only add or remove is keyed right by value and not reported. With every focusable
    row reported instead, qat/ui had 26 false findings; now it has 0.
    Fix-it: `{for (const [i, x] of entries(list))}` with `key={i}`. Corpus 14, including the
    OTP-cell round trip: before the fix the edited cell loses the focus, after it keeps it.
  - **Found by that fix-it, fixed: an index key was broken.** `entries()` with `key={i}` compiled
    to a key function that read `i` out of scope. `list()` now calls `key(item, index)`
    (`vals.map(key)`), and the compiler passes the index when the key reads it.
    **The core shrank 4 B: 4,135 → 4,131 B.** The frozen ceiling is lowered to the new size: the
    core's size-limit limit is now `4131 B`, `frozen.json` has core 4,131 and package 6,486
    (6,489 before). Freed bytes are not a budget (owner).
  - **Docs site JS:** 49.5 kB of 50 (the chrome's messages). `@qat/form` is counted with the gallery:
    only the Form example imports it.

- **D255 (2026-10-28) — 9c B1 closed: the remaining debts.**
  - **Azerbaijani phrases.** Every computed English phrase a diagnostic passes as an argument now
    goes through `phrase(template, args)`: 50 in the compiler (the modifiers' reasons, the
    forwarding and signal rules, the macro argument expectations, the SEO and server-global
    remedies, the policy hint) and the 5 modifier parameter descriptions. A diagnostic keeps them
    (`phrases`), and `render(d, 'az')` says each from `AZ_PHRASES`. A test finds every phrase()
    in the source and holds the catalog to it: every phrase, only those, the same holes. English
    output is unchanged.
  - **`on:outside` and events as signals set their listeners in the mount phase**, on every route.
    The client runs mount synchronously after insertion and before paint, so no user event is
    missed. A server render never runs mount, so it never reaches for `window` or `document`.
    Event signals compile to an inline helper over `listen()` and `onMount()`
    (`_on$(() => window, …)`; the target is read when the listener is set), so qat/events is
    unchanged to the byte. Tested: a server render in a node environment, with no `window` and no
    `document`; in the browser, the signal follows its event and on:outside closes.
    Not covered: `.tsx` code that calls `listen()` itself, which is explicit there.
  - **D210 in plain modules.** `instrument()` (dev, `--report`, repro) now also carries an event
    across each `await` in the app's own plain modules (`__qat_hot.w(__qat_hot.k(), await x)`), and
    into each iteration of a `for await` (an inline `__qat_pair` on the first line, so lines do not
    move). Package code is never instrumented: a package resolves no @qat/devtools, and the first
    attempt broke the `--report` build that way. Tests: two overlapping clicks through a store's
    async function, each write under its own click (it fails without the instrumentation); a
    `for await` loop's writes under the click that started it; compress output has no `hot.w(`,
    `hot.k(` or `__qat_pair`.
  - **graph.json:**
    - **an inject reads the value provided.** A `provide(T, value)` records its value: a store or
      signal by name, or the store a factory call makes, as in `provide(View, viewStore())`. At
      link time, each inject of T gets `reads` to it. On the shop:
      `List.inject:View → src/stores/view.js#viewStore`.
    - **type-derived value domains**, from the types written in the file (no type checker in
      compress):
      - props from their declared types, following this file's interfaces and aliases; an
        optional prop adds `null`;
      - a state started from a prop, a comparison or a negation (`!!props.open` → boolean);
      - a conditional of literals: widened to its kinds for a state, as TypeScript types a `let`
        (`state(0)` → number), kept as literals for a derived;
      - `a ?? b`: a's members with b in place of null.
      Imported and named-elsewhere types stay opaque.
  - **qat/ui pages' first load: the gate is the measured 63 kB** (was a provisional 80). Measured:
    /ui/date 62.5 kB (its calendar brings the select and the listbox); every other qat/ui page is at
    53.7 kB or less. **Target 50 kB not met.** What was tried:
    - The source block and the manifest tables are not in the first-load code: they are static
      HTML. Their copy sits in the resume state (12.6 kB raw on /ui/date), which counts as document
      bytes, so lazy-loading them does not move the gated number.
    - `island` mode for the qat/ui routes added 4 kB, and the state stayed the same: route data is
      serialized whole.
    A real cut needs per-component lazy resume, or route data split by use. Proposed for Phase 10.
  - **qat/ui's check test runs on a copy of the gallery** (test/.out). It used to rewrite the
    gallery's `src/ui` while the prettier suite read it, and the full run raced (two prettier
    failures, green alone).

- **D256 (2026-10-28) — the owner's B1 acceptance: where the 50 kB goes, and where a domain comes from.**
  - **Phase 10b, recorded here** (ROADMAP.md is generated from the prompts): route data split by
    its reader, from the graph, so a page resumes only the data its interactive parts read. It goes
    alongside cross-component constancy, and its gate is **/ui/date's first load ≤ 50 kB** (62.5 kB
    now, D255). Not Phase 10.
  - **`domainSource` on graph nodes** (graph v2 schema, additive): `'file'` for a domain from the
    types written in the file — what every compile (and `compress`) knows; `'checker'` for one from
    the TypeScript checker, with imported types resolved. `qat check --explore` (B6) has the checker
    and writes checker-derived domains; compress keeps the file-local ones. Every node with a
    `domain` now says `domainSource: 'file'`.

- **D257 (2026-10-28) — 9c B2: reactive-graph tests, `qat/test`, and `qat test`.**
  - **Where it lives: `@qat/test`** (JavaScript with JSDoc and .d.ts files, no build step). `qat
    test` and its plugin resolve `qat/test` to it. It is not an entry point of `qat`: `qat` is
    frozen, and its "all entry points" size is gated. It is never shipped to a browser: it is
    imported only by tests, and only the test transform names its counter.
  - **What an action updated:** a MutationObserver on the document body counts text, attributes and
    children. The records a delivery hands the callback while the test awaits are kept: happy-dom
    delivered them during a `setTimeout` and `takeRecords()` came back empty — found by its own
    test. A form control's `value` and `checked` are compared before and after, because a binding
    writes them as properties and no record says so. The control the user acted on is not counted
    for its own value.
  - **What a target is, and how a failure reads:** a target is a selector, a bound node's name in
    the graph, or an element. A failure lists `+ updated, not expected` and `- expected, not
    updated`, each with its graph id: components compile for a test as a recording build, and
    `@qat/devtools` gains `idsOf(el)`, which takes devtools from 6,918 to 6,950 B of its 7,000.
  - **Effects:** the test transform imports a component's `effect`/`watch` from `@qat/test/counter`
    (qat's own, each run counted), on the same line, so the lines do not move. The runtime does
    not change.
  - **Mocked calls, the sequence, messages:**
    - `render(C, props, { mock: { api } })` makes each function wait for
      `resolve('api.pay', v)` or `reject(…)`; the mock is undone at unmount.
    - Each action is a sequence v1 step (event, response, navigate, unmount); `r.sequence()`
      validates against the schema and is what `qat replay` and `qat repro` take.
    - `messages()` answers qat/i18n's dev catalog request, and `qat test` compiles the app's
      `locales/` for it.
  - **`qat test [dir] [--watch]`**: Vitest from the app (`vitest`, `happy-dom` and `@qat/test` are
    its dev dependencies), with the plugin and no config file. A project's own vitest.config is
    honoured; the plugin is then added to it. Tested on a fixture app: a pass exits 0, a failure
    exits 1 and prints the diff.
  - **Corpus:** 69 cases, one for every qat/ui component (open, close, select, type, or a prop that
    changes), each exact; 5 on examples/shop (a like with its effect, a search, the view toggle, a
    line removed, a store change from outside); and 7 tests of qat/test itself.
  - **Found by it, fixed:** choosing a day in `Calendar` (and so `DatePicker`) rebuilt the whole
    month: 6 rows and 42 cells re-created, because the grid was derived from the focused day. It
    is now derived from the month. A day click updates its two buttons and their two cells.
  - **Docs:** docs/testing.md, the reactive-graph section; B7 adds the rest of the family.

- **D258 (2026-10-28) — 9c B3: golden state tests.**
  - **`golden(Component, { props, states, extra, limit, mock, answers })`** in `qat/test`. Its
    dimensions come from the program graph's value domains:
    - each `state` with a finite domain (boolean, a union's members, null);
    - each prop not given whose declared type is finite (D255's type-derived domains);
    - each mocked call as pending, answered or failed.
    `{if}`/`{switch}` branches follow from those values; a branch that depends on data
    (`items`, a tab's id) needs explicit `states`. Combinations are taken in order up to `limit`
    (64, with a warning that names the total). Each is rendered on its own, its state set through
    the devtools registry (`restore(patch(id, v))`), and its normalized DOM held to a snapshot named
    by the state: `Dialog {"shown":true,"prop:variant":"side"}`. A change fails per combination.
    `qat test --update` (Vitest's `update`) accepts.
  - **How it knows the states:** the test transform compiles with the program graph and appends
    the file's nodes (kind, domain) to a test-only registry. It also gives each component its graph
    id (`X.qatId`), because the recording wrapper hides the name. A first attempt put `qatId` in
    @qat/devtools/hot: 6 B over its 7,000, so it moved to the test transform; devtools is unchanged.
  - **qat/ui:** all 67 components (69 cases), **955 states**, in
    `packages/test/test/__snapshots__/ui-golden.test.ts.snap` (870 kB). Deterministic: a second run
    writes nothing. Normalized: no generated ids (`menu-#`), no scope attributes, no markers.
    Components whose states are data-driven, or that have no state (Breadcrumb, Kbd, Timeline, …),
    have the one state their props give.
  - **CodeLens `golden states (n)`** (deferred from 9b B6): golden() writes
    `node_modules/.qat/golden.json` (component → test, snapshot file, count); the language server
    adds the lens above a component listed there; the extension's `qat.golden` opens the snapshots.
  - **Found on the way, fixed:** the CodeLens provider is called with an embedded document URI that
    holds the source's file URI, encoded twice. `pathOf()` now decodes it. Before this, Explain from
    the CodeLens got a broken path, `/file%3A%2F…` (B6's lens).
  - **Docs:** docs/testing.md, golden section.

- **D259 (2026-10-28) — 9c B4: `qat check --impact <base-ref>`.**
  - **Both sides built, compared:**
    - the base in a git worktree, and the head in the working tree or `--head <ref>` (another
      worktree);
    - each built by `qat compress`, `--static` when the app's adapter is static;
    - a worktree gets the checkout's `node_modules` and the packages' `dist` linked (neither is in
      git).
    A toolchain that lives in the repository (this monorepo) runs at each ref from its own sources.
    A change to it is part of the change, and the gate is one. An app outside it uses its installed
    toolchain.
  - **What it reports:**
    - per changed file of the app, from the head's graph (@qat/graph): the components it declares,
      the components and routes that render them, the components that hear its emits, the readers
      of its signals, store fields and loads, its importers, and the federation exposes that import
      it;
    - per route, from the two report.json, the chunk set by name (hashes stripped) and the gzip
      size, when either changed;
    - per page of a static build, the stylesheets, module preloads and scripts it links;
    - the changed files outside the app (toolchain, packages).
    Markdown for a PR comment, or `--json` (`{ schema: 1, base, head, app, changed, outside, files,
    routes, pages }`).
  - **GitHub Action:** `.github/actions/impact`, a composite. It runs `qat check --impact origin/<base>`
    and keeps one comment, found by its first line and edited on each push.
  - **Gate, met:** on this repository's history, the shared-chunk CSS fix (b8fb243, a toolchain
    change, D247) names **33 docs pages** whose links it changed — every qat/ui page whose component
    sits in a shared chunk, among them the four Lighthouse measured shifting (/ui/checkbox
    `checkbox.css`, /ui/disclosure, /ui/select, /ui/input). A page without qat/ui components is not
    named, and no page lost a link. Both builds take about 4 s. The test skips when the commit is
    not in the history (a shallow clone).
  - **Test on an app of its own** (its own git repository):
    - a changed component: it is rendered by both pages;
    - a module signal: its reader is the component it is passed to, where the graph says it is read;
    - a route whose chunks changed.
  - **Docs:** docs/testing.md, impact section.
- **D260 (2026-10-28) — 9c B5: `qat migrate --map`, the React state flow before the conversion.**
  - **What it reads** (oxc, statically; nothing of the app runs; tests, stories and `.d.ts` skipped):
    - components (PascalCase functions returning JSX, `memo`/`forwardRef` wrapped);
    - Contexts with their providers (`<X.Provider>`) and consumers: `useContext(X)` and also a
      custom hook that reads it (`useTheme()` → `useContext(ThemeState)`, followed through the
      hook's own calls);
    - Redux slices (`createSlice`) and their readers (`useSelector`, `useAppSelector`, `useStore`,
      `useAppState` selecting `s.<slice>`);
    - each `useReducer`, and each prop as passed from component to component.
    Imports resolve relative, by `baseUrl`/`src/`, with index files and the four extensions.
  - **What it proposes** (one rule each; the thresholds are the defaults the prompt left open):
    - **store:** Contexts provided by the same component, or each with ≥2 consumers sharing ≥50% of
      them (Jaccard) → one `store()`. Never safe: how a Context's value is built (a reducer, a
      memo) decides the store's shape.
    - **provide/inject:** a prop passed down ≥3 levels (origin → … → the leaf that reads it) by
      components that only pass it on. Safe only when all of these hold:
      - the same name all the way;
      - each forward is `x={x}` with destructured props;
      - each component in between has one parent, so no other caller loses the prop.
      Paths below different origins that are the same path are one proposal, unsafe.
    - **state:** a `useReducer` whose state and dispatch are not passed to a component (an element's
      own handler is fine) → component `state`, safe. A slice read by one component → `state`,
      unsafe: its actions may be dispatched elsewhere.
  - **Output:** Markdown (proposals with linked files, a Mermaid `graph LR` of renders, Context and
    prop edges) or `--json` (`schema: 1`).
  - **`--apply-map`:** the safe proposals, on the React source, then the conversion. All edits are
    gathered first and applied once per file, because several proposals touch one element, one
    pattern or one file. A prop passed down becomes `src/qat-map/<Prop>Context.ts`:
    - the origin wraps the element it rendered in the Provider;
    - the components in between drop the attribute and the destructured name (the original
      separator is kept);
    - the leaf reads `const x = useContext(XContext)`.
    migrate then makes these `provide`/`inject`. A local useReducer needs no edit: migrate already
    converts it.
  - **Found by the fixture, fixed in migrate (not only the map):** a hook statement followed by more
    code on its line (`const [n, d] = useReducer(r, 0); return …`) lost its `;`, and the output did
    not parse. The `;` is now kept when code follows on the same line.
  - **Corpus** (third-party; data in the scratchpad; read, never installed or run):
    - Conduit, angelguzmaning/ts-redux-react-realworld-example-app cb39756 (2022-02, MIT);
    - HospitalRun/hospitalrun-frontend c45aa100 (2022-02, MIT, 31.9k lines);
    - JordanKnott/taskcafe frontend 998db2a (2022-09, MIT, 30.1k lines).
    Results (benchmarks/migrate/map-*.json, `node benchmarks/migrate/map.mjs <dir>`):
    - Conduit: 42 components, 0 Contexts, 8 slices; 3 proposals (single-reader slices), 0 safe;
      25 ms; migrate 97.0%.
    - HospitalRun: 99 components, 4 Contexts, 6 slices; 4 proposals (2 State/Update Context pairs
      provided together → store, 2 slices), 0 safe; 104 ms; migrate 89.4%.
    - Taskcafe: 187 components, 2 Contexts; 5 provide/inject proposals (3–4 levels), 2 safe. Both
      were applied on a copy: it still parses, and migrate yields provide/inject. 120 ms; migrate
      86.5% before and after.
  - **Deviation:** the coverage number does not move on the corpus. The safe proposals change the
    shape (fewer props passed down), not what migrate can convert. The win is in the converted
    code, not in the percentage.
  - **Test:** packages/toolchain/test/migrate-map.test.ts. A fixture app with each proposal kind:
    - a Context pair provided together, and a pair sharing consumers;
    - a consumer reading through a custom hook;
    - a safe 3-level prop: applied, no longer proposed, and migrate yields provide/inject;
    - a local useReducer;
    - a single-reader slice;
    - the Markdown with Mermaid, and the JSON schema.
  - **Docs:** docs/migrate.md, "The state flow first: `--map`".
- **D261 (2026-10-29) — 9c B6: `invariant()` and `qat check --explore`.**
  - **`qat/invariant`, a new entry: 49 B gzip** (limit 60 B, measured as `import { invariant }`).
    - It holds no checking. It hands the rule to whatever checks it, through
      `globalThis.__qat_invariant` (lowercase: a `__QAT_*` name is a core unit flag):
      - `qat dev`'s client asserts it after each change, once the handler has returned (not between
        two writes of one handler), as QX-INVARIANT in the overlay and the console;
      - qat/test checks it after each action and throws QX-INVARIANT;
      - `explore()` evaluates it after each step.
      With none of them, it does nothing.
    - Not in "qat package, all entry points" (frozen, 6,486 B): dev-only, never shipped.
    - Core 4,131 B, unchanged; no frozen package grew.
  - **The macro** (`invariant` joins the reserved names; its import from qat/invariant is the macro
    in .qx and .tsx):
    - kept (dev, `invariant: true` — qat/test's compile): `invariant(() => cond, message,
      'file:line Component')`;
    - a build drops the statement and the import. The compress grep test on the shop finds no
      rule, no `__qat_invariant`, nothing of qat/test.
    - Only as a statement in a component body or at module scope (a store's rule), else
      QX-MACRO-PLACEMENT; QX-MACRO-ARGS otherwise.
    - In the condition: `now()` is `Date.now()` (the clock the explorer controls), and a load's
      `pending` is its `loading` (@qat/load is frozen; `startedAt` it does not keep, so it is
      unmodeled).
    - `meta.invariants` lists each rule with what it reads that is unmodeled.
    - In a plain .js store, the condition is passed as a function by hand.
  - **QX-INVARIANT-UNMODELED** (warning), never silent: the condition reads the outside world
    (`document`, `localStorage`), a plain variable, or a call of the component's own function — it
    runs, but no event changes it. Signals, props, imports (stores), what a package makes (`form()`)
    and literals are modeled. The VS Code gutter gets an "unmodeled" mark for such a rule, from
    the diagnostic (deferred from 9b B6).
  - **The engine (`@qat/test/explore`):** each sequence runs in the real runtime in happy-dom,
    through render(). It runs from a fresh instance, with:
    - the explorer's clock: setTimeout/setInterval/rAF/requestIdleCallback/Date.now;
    - the mocked calls as controllable promises; an aborted call may still answer, late;
    - with `reset`, the store state set back through a devtools patch, and storage cleared.
    The events are read from each state:
    - each element with an `on:` handler, at most two per handler (one row of a list; the test
      transform tags each handler with its graph id);
    - a value its field accepts, by type and pattern;
    - each waiting call answered ok or failed, in any order; abort;
    - the next timer, the unmount, and suspend/restore with `keep`.
    The write/call sets of graph.json are not used to prune. A state's fingerprint (its DOM, its
    signals, what is waiting) is: a state seen before is not expanded again.
    Search: breadth first to depth 5, then a seeded random walk. Time: at most 15 s per component;
    the search gets what the 10 s walk leaves, at least 2 s.
    A finding is minimized (ddmin) and replayed once more for its reason in signal terms: which
    signals changed, since which step, and what was waiting. Its fix comes from five patterns:
    missing-cleanup, stale-response, no-reset (incl. a manual load), stale-timer, double-submit.
    A `watch` runs synchronously with its write in Qat, so "a watch between a write and its read"
    is no separate interleaving.
  - **Output:** QX-INVARIANT-VIOLATED with file/line, the minimized sequence, the reason and the fix.
    Each finding also writes:
    - tests/explore/<component>-<n>.json: the sequence v1, the rule under `expect.invariant`, which
      `qat replay` opens;
    - tests/explore/<component>-<n>.test.ts: it replays the sequence and asserts the rule holds. A
      step the fixed code no longer offers is skipped, not an error.
    `--json`: `{ schema: 1, components, diagnostics, written }`.
    What a component is explored with comes from the app, not a config file:
    - mocks: the calls it awaits from the app's modules (`await api.pay()`, `load(() => api.get())`,
      `form(api.orders.create)`), only those paths;
    - a route page's `{ data }`, from its route's load in routes.js (not a redirecting one), and
      `keep` from there;
    - the app's router, created first.
  - **Gate — corpus (packages/test/test/explore.test.ts):**
    - **Twenty races, all found** by the search at depth ≤ 5, minimized, each with its pattern;
      ~0.3 s each. Ten are the additions' ten; ten mirror qat/ui and the shop (Combobox active
      option, Toast timer, Select value, closable Tabs, Table pagination, cart quantity, stale
      coupon, double add, token refresh twice, load more twice).
    - **Fourteen fixed twins, zero findings.** The explorer found real bugs in two of my first
      "fixed" twins: a failed search left stale results; an aborted download's late rejection
      marked a finished one cancelled. They were fixed before the gate.
  - **Gate — shop checkout and admin orders: three rules each, reports in benchmarks/explore/.**
    - **Shop checkout found a real bug:** with the button disabled, a second submit (Enter in a
      field) placed a second order (`'one order at a time'`: email → name → zip → submit → submit,
      double-submit). @qat/form's `submit()` has no re-entry guard. The shop now ignores a submit
      while the form is submitting; the guard in @qat/form is a carry-over (frozen package, bytes).
      After the fix: 0 findings; 23 states, search complete, 10.3 s.
    - **Admin orders: 0 findings.** 106 states, 610 sequences in the 15 s budget. The search did
      not complete at depth 5 (a big page, ~22 ms a run): bounded, as reported.
  - **Gate — the CLI loop (packages/toolchain/test/explore.test.ts):** on an app of its own, the
    double submit is found, then:
    - the generated test is red;
    - the component is fixed: the same test is green;
    - explored again: no finding.
  - **Found on the way:**
    - qat/test's plugin never handed the app's catalogs to its setup file: a `define` does not
      reach it, and the root was not passed to the plugin. Now `test.provide`, and the root is
      given to Vite.
    - The qat/ui golden snapshots marked "today" (Calendar's `aria-current`), so they failed the
      next day. They run at a fixed date now.
    - devtools.restore waits 30 ms per call; the reset uses a patch.
  - **Pending:** the ≤ 15 s per component timing on the CI runner, batched with the other
    measurements. It is 10.3 s (shop) and 15.0 s (admin, the cap) on this machine.
  - **Not in 9c, designed for:** intent extraction, `--verify`, the `verified` badge. They would
    sit on the same report: rules from intent instead of hand-written; a finding's sequence v1 and
    replay as the counterexample; `complete: true` with a depth as the bounded "verified". They
    would need checker-derived domains for the search's abstraction (graph `domainSource:
    'checker'`) and pruning by write sets.
- **D262 (2026-10-29) — owner, on B6:**
  - **@qat/form `submit()` re-entry guard → the first item of Phase 10a,** not Phase 14. It is a
    correctness bug in every Qat form: a second submit while the first is out runs the handler
    again. The shop's fix (D261) stays until then. In Phase 10a:
    - the bytes are found in @qat/form (1,205 B, frozen) by remedy order, algorithm first;
    - the semantic change is listed and tested: a submit while `submitting` is ignored, its event's
      default prevented.
  - **Admin orders "capped" → the motivating case for write-set pruning,** the `--verify`
    prerequisite, in the carry-overs: a large page whose bounded search does not complete at
    depth 5 in the budget (106 states, 610 sequences, 15 s).
  - **The ≤ 15 s per-component CI measurement** is batched with the other idle-machine runs; the
    owner says when.
  - **The 9c report opens with the corpus result and the shop finding,** the proof of the thesis.
- **D263 (2026-10-29) — 9c B7: the Testing docs, as tests against the shop; the Debug page's explore loop.**
  - **docs/testing.md:** reactive-graph tests, a store, loads and mocks, golden states, invariants
    and exploration (the macro, `qat check --explore`, `explore()` in a test, the shop's real
    finding), impact in PRs, and `migrate --map` (pointing to its section in migrate.md, whose
    commands docs-commands runs).
    - **Docs-as-tests:** every ```ts example is a test file of examples/shop, named on its first
      line (`// src/pages/cart.test.ts`). packages/toolchain/test/docs-testing.test.ts writes the
      five into a copy of the shop and runs them with `qat test`; all five pass. The copy has its
      own node_modules link and `--update`, for the golden example's new snapshots.
    - The ```jsx rule example compiles in docs.test (with its QX-INVARIANT-UNMODELED warning,
      which the page explains).
    - Not run: the ```sh blocks. `--impact` needs two refs (impact.test runs it on this
      repository's history), and `--explore` on the shop is the CLI test's loop and its reports.
    - The golden example says how an optional prop counts its absence: 4 sizes × 3 disabled = 12
      states.
  - **docs/debug.md, step 5 (explore → test → replay):** the finding, the generated test (red
    until the fix; a step the fix removed is skipped), and the replay file. In the browser,
    `qat replay` plays the user's steps, and the answers come from the app's backend as they
    arrive; the exact order of the answers is the test's to reproduce.
  - `qat/test/explore` is resolved by the plugin, as `qat/test` is.
  - **Found on the way:** golden()'s index (node_modules/.qat/golden.json) was read and written by
    several test files at once, and a torn read threw outside any test. It now reads what parses,
    writes a temporary file renamed over it, and never fails a test.
  - **Flakes seen under the full suite's load** (200 files at once; each passes alone and in 6
    parallel runs):
    - env.test's afterAll closing Chrome (10 s hook timeout; it was there before);
    - server router.test's 200 ms timing (204 ms);
    - shop.test's cart line, once;
    - the explore corpus's 07-lost-response, once (2 states: its click had no effect in that run).
    Open for Phase 10's first week. The explorer must not depend on load: the 07 run is the one
    to explain.
- **D264 (2026-10-29) — Phase 9 closed: tag `phase-9` (9a, 9b, 9c); carry-overs.**
  - **Phase 10a, first item:** @qat/form `submit()` re-entry guard (D262). Bytes by remedy order,
    the semantic change listed and tested.
  - **Phase 10b:** route data split by reader, with cross-component constancy, gate /ui/date
    ≤ 50 kB (D255, D256).
  - **Phase 10:**
    - the full-suite flakes (D263), with the explorer's 07 run first;
    - the CI-runner timing of `qat check --explore`, ≤ 15 s per component, in the next batch of
      idle-machine runs when the owner says (D262).
  - **Deferred by the owner (designed for, D261):** intent extraction, `--verify`, the `verified`
    badge. Prerequisites:
    - write-set pruning, whose motivating case is admin orders, capped (106 states, 610 sequences
      in 15 s, D262);
    - checker-derived domains in the explorer's abstraction.
  - **Phase 14:** 9b Part A's quiet-window and Windows / Node 22.12 runs, the devtools drawer
    measurement, the extension README screenshots.
