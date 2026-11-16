# Decisions · Phase 5 — scale, the playground compiler, the external migrate, env

Part of the record that [DECISIONS.md](../DECISIONS.md) indexes: and the decision not to port to Rust. Oldest first; every
entry is as it was written.

## 2026-10-20 · Phase 5 scale (source: the owner's Phase 5 message, item 1)


- **D98 — Scale results and the Rust decision.** On a generated 103k-line app (1,000 routes, 300
  components; `benchmarks/scale`): dev cold start 12 ms, HMR 18 ms (leaf) / 38 ms (shared),
  compress 2.8 s, check 11.1 s, VS Code completion 98 ms median (2,045-line `.qx`). `check` first
  missed (22 s): the profile put 70% in TypeScript's checker, 14% in Qat's compiler, I/O at noise —
  not a compiler hot spot, so **no Rust**. Fixed in TypeScript: tag attribute types are flattened
  (`Flat<>` inside `ElementAttributes`, messages keep the alias name), and projects of more than
  200 files are type-checked in up to 8 worker threads (`QAT_CHECK_WORKERS` overrides), each
  program rooted at its shard of files plus the project's `.d.ts`; the diagnostics equal a serial
  check (test in packages/language/test/corpus.test.ts; TypeScript may print a large type's
  members in another order).

## 2026-10-20 · Phase 5 playground compiler (source: the owner's Phase 5 message, item 2; D94)


- **D99 — `@qat/compiler/browser`** (`dist/browser/qat-compiler.js`, built by
  `packages/compiler/build-browser.mjs` as part of the package build): the same TypeScript
  compiler — `compile`, `check` (the compiler's diagnostics, no TypeScript language service),
  `compileRoutes`, `qx2tsx` — in one ESM file with no imports. What the compiler took from Node
  now sits behind `src/platform.ts`, with `platform.browser.ts` swapped in for the browser (POSIX
  paths, no file reads — `options.readFile` — and no TypeScript stripper: its safety net reports
  `QX-TS-UNSUPPORTED` instead). The parser is oxc's own WASM build
  (`@oxc-parser/binding-wasm32-wasip1`; preview1, no threads, so no cross-origin isolation),
  inlined as base64 so the file needs nothing beside it. This is a dependency of the parser, not a
  WASM port of the compiler (D94). **Size: 2.33 MB, 774 kB gzip, of which the WASM is 1.47 MB
  raw.** In Chrome: loaded in ~95 ms, a 12-line component compiled in ~11 ms. Output and
  diagnostics equal the Node build's (test). `examples/playground` is the page (editor, output,
  diagnostics as you type; Playwright). pnpm installs the wasm32 binding through
  `supportedArchitectures` in pnpm-workspace.yaml.

## 2026-10-20 · Phase 5 language addition found by the external migrate (source: the owner's Phase 5 message, item 3)


- **D100 — A block can be a component's result.** React apps return early (`if (!user) return
  <Login />`) and return conditionals at the root; after migrate those became a root `<If>`/`{if}`,
  which the compiler rejected (`QX-CONTROL-ROOT`, a parse error in `.qx`). Now `return <If …>` in
  `.tsx` and `return ({if (…)}…{/if})` in `.qx` (also `{for}`, `{switch}`, `{try}`, and next to
  other roots) render the block as the result: `branch(…)`/`list(…)` is what the component returns.
  `.qx` mechanics (offsets kept): the scanner writes a synthetic fragment over the block's own
  tags — `{if (x)}` → `<>{0   }`, `{/if}` → `{}</>` (a closing placeholder may be an empty
  container) — recognized only where an expression starts (after `return`, `(`, `=>`, `,`) and only
  when the head is followed by the tag's `}` (a function body `{ if (x) … }` is not a block). The
  shadow types the block the same way (narrowing works). Anywhere else outside JSX children a
  control component is still `QX-CONTROL-ROOT`. No runtime change.

## 2026-10-20 · Phase 5 external migrate validation (source: the owner's Phase 5 message, item 3)


- **D101 — Honest coverage and the external app.** Coverage now also counts what migrate does
  not know: a scan of each converted file counts React still present (imports of React packages,
  `React.*` types, unconverted `use*` hooks, `className`/`htmlFor`/`onX` on elements, React
  components left undefined, `.map` in JSX, class components) and every compile error of the
  output, all as left by hand; each construct is counted once. Test files (`*.test.*`, `*.spec.*`,
  `setupTests`, `__tests__`) are left as they are and listed. On
  angelguzmaning/ts-redux-react-realworld-example-app (RealWorld/Conduit, React 17 + Redux
  Toolkit + react-router 5, MIT, commit cb39756; 44 files / 2,423 lines + 18 tests / 2,352
  lines): **first run 245/281 (87%), 36 left; after 291/303 (96.0%) to .tsx, 12 left; 291/304
  (95.7%) to .qx, 13 left.** These numbers, not the sample's, are the launch figures. Saved in
  `benchmarks/migrate/realworld-*.json`.
- **D102 — What changed in migrate for it** (each tested on the sample or the app): React types →
  DOM/Qat types; react-router 5 (`<Switch>`, `<Route>` with a child/`component`/`render`, route
  wrappers kept as routes with a guard TODO, `<Redirect>` → a `redirect()` route, `exact`-less
  paths get `/**`, named-export pages and layouts loaded as `import(…).then((m) => m.X)`);
  `.map` rows with statements before the return, conditional rows, nested maps, destructured
  items, `&&`-guarded lists; object-literal spreads on elements expanded; `useLocation()` →
  `window.location` (a page is created per navigation); a project hook's parameters are accessors
  only where they are values (a parameter typed as a function or called in the body is passed as
  is — decided per hook in a project pre-pass); destructuring a hook's result reads its accessor;
  React's early return and a render that returns a computed expression become a function result
  (`return () => { … }`), statements before the first early return staying setup; render props
  and children as a function are recognized, and a component returning `children(value)`
  re-renders when the value changes; names colliding with Qat's include function declarations;
  `HashRouter` is counted as left by hand (hash links). Compiler support this needed: D100 (a
  block as the result) and a zero-parameter function as a component's result (reactive content;
  a function with parameters — a HOC's — is not).
- **D103 — `--write-package`** rewrites package.json from the audit: "replaced by" packages go,
  their Qat packages come (`qat`, `@qat/router`, `@qat/store`, `@qat/load`, `@qat/form`,
  `@qat/head`, `@qat/toolchain`; `@testing-library/dom` for `@testing-library/react`), "keep via
  bridge-react" adds `@qat/bridge-react`, everything else stays; `start`/`dev`/`build`/`preview`
  scripts move to `qat dev`/`qat compress`/`qat preview`; `react-scripts test`/`eject` are
  reported as having no equivalent. Audit verdicts revised: `redux`/`@reduxjs/toolkit` work as is
  (framework-independent; `@qat/store` noted), `@testing-library/react` → `@testing-library/dom`,
  `@types/x` follows `x`.

## 2026-10-20 · Phase 5 HMR polish (source: the owner's Phase 5 message, item 4)


- **D104 — Hidden kept pages and route-page signatures.** A swap of an instance not in the
  document marks it stale; the dev client (a MutationObserver, dev only) re-renders it when its
  markers are back, and from then on makes sure a `keep` cache re-inserting the nodes it saved
  gets the instance's current nodes instead. A signature change of a component without a parent
  instance — a route page — re-renders that instance in place at the outlet (the router passes
  the same props), its own state reset and a toast saying so, instead of a full reload; the
  "outlet as the parent" fit in the day. Both in the shop's HMR matrix (now 10 tests).

## 2026-10-20 · Phase 5 bridge-angular (source: the owner's Phase 5 message, item 5; D68)


- **D105 — `@qat/bridge-angular`, built on the Angular CLI path of D68 (no stop needed).** The
  Angular CLI builds the remote (`@angular/build:application`, zoneless, no index.html); its
  output keeps the entry's `export default`, so the expose module *is* the bridge contract and
  `qat federate` compiles no Angular: for `framework: 'angular'` (any framework other than qat and
  react) it finds each expose's file in `build` (hashed names match) and writes `qat.json`,
  leaving the build as it is. Remote side (`@qat/bridge-angular/remote`, 251 B of 300): `adapter(
  createCustomElement(Cmp, { injector }), tag)` defines Angular's element once and mounts it in
  the shell's element, inputs as properties, outputs re-dispatched. Shell side (732 B of 1 kB):
  the same element code as bridge-react, bundled from its source (no runtime dependency between
  the two). `examples/federation/angular-widgets` (Angular 21.2.25: Angular 22's CLI needs Node
  ≥ 22.22.3 and this machine has 22.22.0; the code is the same) with four tests: isolation (its
  own Angular, nothing Angular in the shell's import map), props in / events out, a shell signal
  reactive inside it, and a framework remote's manifest never affects the shared `qat`. pnpm:
  `lmdb` and `msgpackr-extract` builds declined; the Angular CLI cache is off in angular.json.
  Effort: within the 2-day estimate.

## 2026-10-20 · Phase 5 toolchain hygiene (source: the owner's Phase 5 message, item 6)


- **D106 — The toolchain is checked JavaScript, not TypeScript.** `packages/toolchain/tsconfig.json`
  runs `checkJs` with the repository's `strict` settings over `src` and `test`, and `pnpm
  typecheck` includes it (808 errors to 0). Public functions are typed through JSDoc from
  `src/types.d.ts` (`DevOptions`, `CompressOptions`, `MigrateReport`, …), so the tests are
  type-checked against them; values that are untyped by nature (oxc and Rolldown AST nodes, Vite
  plugin objects) are explicit `any`. Kept as JS because it runs unbuilt (bin/qat.js imports the
  sources) and a TS port would add a build step for no checking gained over this.
- **D107 — CLI arguments are parsed per command** (`parseArgs` in cli.js): each command's options
  with a value and without; a positional argument is never a value and vice versa
  (`qat init --shell my-app` = `qat init my-app --shell`; `--shell` takes a URL only for `dev`);
  `--sourcemap` takes `hidden` only; repeatable options; `--name=value`; an option a command does
  not take, a missing value or two directories exit 2 with a message. `test/args.test.ts`.

## 2026-10-20 · Phase 5 env across builds and deployments (source: the owner's Phase 5 message, item 8)


- **D108 — Runtime variables: `PUBLIC_X=runtime`, read from `#qat-env` by an inline bootstrap.**
  `qat compress` defines `import.meta.env.X` as `globalThis.__qat_env.X` for runtime names and
  inlines the rest; `dist/index.html` carries `<script type="application/json" id="qat-env">{}</script>`
  and a fixed inline script that parses it into `globalThis.__qat_env` (build-time values plus
  runtime ones) before the entry is imported. A missing or empty runtime variable is a
  `QatEnvError` naming it: logged, shown in `<pre data-qat-env-error>`, and the entry is not
  imported (the federation boot rethrows it before importing the shell's entry). Where the reader
  lives: **in the toolchain-injected bootstrap**, only in apps that declare a runtime variable —
  0 B in core (4,138 B, unchanged). Why: one audited artifact; the deploy edits only the JSON
  element, so asset hashes, SRI values and a CSP's script hashes stay identical across
  environments. `dist/env.json` lists every variable with its source (runtime ones as `runtime`).
  Deploy recipes in docs/dev.md: nginx `sub_filter`, a Docker `envsubst` entrypoint, an edge
  worker (`HTMLRewriter`). In `qat dev`, the element is filled from `QAT_X` / `X` in the process
  environment.
- **D109 — Precedence `.env.<mode>.local > .env.<mode> > .env.local > .env > process env`.**
  The process environment contributes only `QAT_PUBLIC_X` → `PUBLIC_X` (the prefix keeps a CI
  machine's own variables out of the browser) and is the lowest layer, so a committed file is
  never silently overridden by the machine; `qat env` shows which source won. `qat init` adds
  `.env.local` and `.env.*.local` to `.gitignore`.
- **D110 — Mode flags follow the command.** `MODE` is the mode name; `DEV` is `qat dev`, `PROD`
  is `qat compress`, whatever the mode is called (`qat compress --mode staging` → `PROD: true`),
  typed in `env.d.ts`. `qat check` now writes `env.d.ts` too, so `import.meta.env` types match the
  files without a `qat dev` run first.
- **D111 — Federation env isolation, explicit passing.** Each app's `import.meta.env` is its own
  build's. A shell lists the names its remotes may read (`env: ['PUBLIC_API_URL']` in
  `qat.federate.js`; only `PUBLIC_` names defined by its files); the boot freezes them into
  `globalThis.__qat_shell_env` (a runtime one read from `#qat-env`), and `remote()`'s outlet
  provides it as `ShellEnv` (`Symbol.for('qat.shell-env')`, so a remote's own copy of
  `@qat/federate` names the same token; `ShellEnvValues` types it). `@qat/federate` 1,891 B of
  2 kB. A remote's `env: [...]` is recorded in its `qat.json`; `qat check` on a shell fetches each
  remote's manifest and reports `QX-FEDERATION-ENV` (error) for a name not passed,
  `QX-FEDERATION-UNREACHABLE` (warning) for a remote that does not answer. A remote cannot declare
  runtime variables (it has no page): `qat compress` fails with the way to pass them instead.
- **D112 — `qat env [dir] [--mode m] [--build] [--show] [--json]`**: every variable of the mode,
  its value (non-`PUBLIC_` masked unless `--show`) and its source, with the precedence line.
- **D113 — Typed routes include `remote()` mounts.** `'/pay/**': remote(…)` adds `` `/pay` `` and
  `` `/pay/${string}` `` to `QatRoutes.href` (the remote's pages are typed in the remote; no `to`
  helper). Found while making `examples/federation` check clean; the examples now pass `qat check`.

## 2026-10-20 · Owner review of Phase 5 (source: the owner's Phase 6 message)


- **D114 — Approved: D98 (no Rust in the compiler; worker-thread type checking) and D104–D113.**
- **D115 — Standing rule: the remedy order for a missed performance target.** First an
  algorithmic fix (measure, profile, change what the profile names). Then parallelism (a worker
  pool). Rust only for a hot spot that profiling attributes to our own code, ported alone through
  napi. Each step is tried and measured before the next one. Phase 5's `qat check` (22 s → 11 s:
  flattened types, then worker shards) is the reference case.
- **D116 — Pre-launch: local-only artifacts.** In Phase 6 nothing leaves this machine:
  - **CI:** the workflows are written for the full matrix (Node 22/24 × TS 6/7 × Linux/Windows) and
    validated by running each job's steps locally (macOS, and Linux in Docker). Windows stays an
    open issue until a remote exists.
  - **`.vsix`:** the release workflow is prepared, not run.
  - **npm:** nothing is published. Every package is packed into `release/0.9.0-next/`, and the
    tarballs are installed into a fresh project (`npm create qat` from the local tarball). The
    provenance workflow is kept ready.
  - **`SECURITY.md`:** the address is `security@<domain-tbd>`.
  - **Docs site:** built to `examples/docs/dist/`, served with `qat preview` and measured with
    Lighthouse there. The deploy workflow is a template with the host unset.

  Publishing is a separate step the owner triggers.
- **D117 — Node `>=22.12`.** `engines.node` is `>=22.12` in every published package. Tests run on
  Node 22 and 24, and nothing may require 24. The Angular example moves to Angular 22, now that
  the machine has Node 24 and Angular 22's CLI (Node ≥ 22.22.3) can run.
