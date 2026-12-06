# Decisions

Every open point in the spec, resolved: decision — reason. The record is in [decisions/](decisions/),
one file per phase, and a phase is a topic: the runtime, the compiler, the server, qat/ui. This
file is the index — every decision by its number, in the order it was made, under the file it is
in. "DECISIONS.md D171" anywhere in the repository means: find D171 here, read it there.

A new decision takes the next number, goes at the end of the last file (or of a new one, when a
phase opens), and gets its line at the end of this index. An entry is never rewritten: a later
decision that changes it says so, and the old one gets a note that names the new one.

The entries `1`–`24` are Phase 1's, `A`/`B` items are the fix prompt's; a number listed twice was
revised, approved or continued under the same number.

## [Phase 1 — the runtime core](decisions/01-runtime.md)

Signals, ownership, the template runtime, the fix prompt, entry points and budgets.

- **1** — "No config file" applies to Qat apps, not to this monorepo
- **2** — Package names: `qat` for the runtime, `@qat/<name>` for everything else
- **3** — The 4 kB budget measures the `qat` entry point. Runtime code that only specific syntax reaches lives in subpath entri…
- **4** — Event modifiers are compiled, not interpreted
- **5** — `style={{ … }}` with an object literal compiles to one `style(el, prop, fn)` per key
- **6** — `root()` is detached from its parent scope
- **7** — Effects created during component setup first run after mount; elsewhere they run immediately
- **8** — Disposal order: children before parents; within one owner, reverse registration order
- **9** — Each component instance gets its own owner
- **10** — Deep reactivity
- **11** — The closure rule
- **12** — `list(each, map, key?)` item shape
- **13** — Renderer interface
- **14** — Event delegation
- **15** — Custom elements (`define`)
- **16** — Transitions
- **17** — `keep`
- **18** — `{try}` has no reset
- **19** — Async setup is a runtime error
- **20** — `selector(src)` is part of the core
- **21** — Equality
- **22** — Errors in effects during a flush
- **23** — TypeScript 6 is pinned
- **24** — Benchmark methodology
- **B1** — Reactive unwrapping is static for locals, runtime-tagged for everything else
- **B2** — B2/B3 — Shadow TypeScript
- **B4** — Deep reactivity
- **B5** — Reserved identifiers
- **B6** — CSS scoping
- **B7** — Federation singleton
- **B8** — Scheduling
- **B9** — Closure-rule lint
- **B10** — B10/B11 — HMR
- **D1** — Option 2: separate entry points, named by function
- **D2** — Users never import secondary entry points in `.qx` files
- **D3** — Budgets
- **D4** — Approved deviations
- **D5** — Benchmark
- **D6** — Commits
- **D7** — Environment prerequisite: Rust
- **D8** — Spec sources
- **D9** — `qat/deep/collections`
- **D10** — Thin-row profiling (D5 time box; done)

## [Phase 2 — the `.qx` compiler, types and the `.tsx` surface](decisions/02-compiler.md)

The language, macros, the type shadow, editor support.

- **D11** — `keep` leaves the core; package budget 6.1 kB
- **D12** — Compiler architecture
- **D13** — *(Revised by owner, see D13 revised below.)* Deep or shallow is decided by the initializer (B4)
- **D14** — `QX-REACTIVE-ARG` scope (B9)
- **D15** — Component events (A2/A3)
- **D16** — Children (A1)
- **D17** — `render(fn, root, { onError })`, not `mount(App, root, …)`
- **D18** — Error routing (A9)
- **D19** — Static values
- **D20** — Generated names
- **D21** — `define()` is a compiler global in `.qx` (D2)
- **D22** — CSS (B6)
- **D23** — `insert(parent, value, marker?)`
- **D24** — Keyed `{for}` items
- **D25** — Several roots
- **D26** — `qat check` arrives with the compiler
- **D27** — Constant bindings cost no memory; `text()` removed to pay for it (D3)
- **D28** — Benchmark parity for `.qx` (Phase 2 DoD)
- **D13** — D13 revised — deep-ness is decided per assigned value
- **D14** — D14, D17, D18 approved
- **B6** — B6 complete
- **D29** — Budgets, frozen
- **D30** — Volar, not a custom position mapper (evaluated as asked)
- **D31** — Shadow TSX design (qx2tsx, in `@qat/compiler`)
- **D32** — JSX typings (`qat/jsx-runtime`, shared by `.qx` shadows and `.tsx`)
- **D33** — Defaults without a tsconfig
- **D34** — Packages and layers
- **D35** — Static attributes (owner item 4, time-boxed)
- **D36** — `state<T>(…)` with a primitive-only `T` is a plain signal (refines D13 revised)
- **D36** — D36 approved
- **D3** — D3 clarified; D35 completed
- **D37** — Compile targets have no runtime code
- **D38** — Modifiers in `.tsx` are `withModifiers(fn, ['prevent', …])`
- **D39** — `x.set(fn)` with a function literal is an updater
- **D40** — `<For>`
- **D41** — Props are the same on both surfaces
- **D42** — Parity
- **D43** — Editor and migrate

## [Phase 3 — router, load, store, form, head](decisions/03-router-data.md)

And their budgets.

- **D44** — `@qat/router` ≤ 2.6 kB gzip
- **D45** — Variants in the core, paid for (D3)
- **D46** — Package names
- **D47** — Scheduling (B8)
- **D48** — Router
- **D49** — `load`
- **D50** — `<Head>`
- **D51** — `form`
- **D52** — Chunked frames (B8 benchmark)
- **D53** — `<VirtualList>`
- **D54** — Compiler
- **D55** — Binders cost one closure again (D35 follow-up)
- **D44** — D44–D55 approved
- **D56** — Paying for bytes with semantics
- **D57** — Core changes are net ≤ 0 B
- **D52** — D52 revised — the chunked frame test asserts script time
- **D46** — D46 naming approved
- **D48** — D48 viewport prefetch
- **D58** — Core ≤ 4.15 kB
- **D59** — `pending()` ≤ 70 B

## [Phase 4 — federation, migrate, init and the toolchain](decisions/04-federation-toolchain.md)

Bridges, HMR, dev, compress, env.

- **D60** — `@qat/router` ≤ 2.7 kB
- **D61** — `qat.federate.js` is the convention
- **D62** — What is shared
- **D63** — `qat.json`
- **D64** — The boot
- **D65** — Version rules
- **D66** — `remote(name, path)`
- **D67** — `@qat/bridge-react`
- **D68** — `@angular/elements` (evaluated, not built)
- **D69** — Test harness
- **D70** — Dev manifest
- **D71** — One client per page, many sockets
- **D72** — Update kinds across apps
- **D73** — Remote URL overrides in dev
- **D74** — `--shell` and `overrides`
- **D75** — Other frameworks
- **D76** — `qat migrate` is a codemod on the oxc AST
- **D77** — Coverage
- **D78** — Conversions that are not one-to-one in §11
- **D79** — Custom hooks follow the closure rule
- **D80** — styled-components / emotion
- **D81** — `--audit` verdicts
- **D82** — `navigate(to, { replace })` from `@qat/router`
- **D83** — `qat init [dir] [--shell | --remote <name>]`
- **D84** — `qat dev`
- **D85** — HMR mechanism
- **D86** — HMR latency
- **D87** — Package builds define `import.meta.env.DEV` as false
- **D88** — `qat compress`
- **D89** — Env
- **D90** — Plugins
- **D91** — Stylesheets (additions §5.3)
- **D92** — Fix found on the way
- **D60** — D60–D92 approved
- **D93** — `@qat/bridge-react` budgets
- **D94** — The compiler stays TypeScript for v1; no Rust port
- **D95** — HMR known limits
- **D96** — The benchmark is re-run at the end of every phase
- **D97** — `@qat/load` "+3 B" explained: no change

## [Phase 5 — scale, the playground compiler, the external migrate, env](decisions/05-scale.md)

And the decision not to port to Rust.

- **D98** — Scale results and the Rust decision
- **D99** — `@qat/compiler/browser`
- **D100** — A block can be a component's result
- **D101** — Honest coverage and the external app
- **D102** — What changed in migrate for it
- **D103** — `--write-package`
- **D104** — Hidden kept pages and route-page signatures
- **D105** — `@qat/bridge-angular`, built on the Angular CLI path of D68 (no stop needed)
- **D106** — The toolchain is checked JavaScript, not TypeScript
- **D107** — CLI arguments are parsed per command
- **D108** — Runtime variables: `PUBLIC_X=runtime`, read from `#qat-env` by an inline bootstrap
- **D109** — Precedence `.env.<mode>.local > .env.<mode> > .env.local > .env > process env`
- **D110** — Mode flags follow the command
- **D111** — Federation env isolation, explicit passing
- **D112** — `qat env [dir] [--mode m] [--build] [--show] [--json]`
- **D113** — Typed routes include `remote()` mounts
- **D114** — Approved: D98 (no Rust in the compiler; worker-thread type checking) and D104–D113
- **D115** — Standing rule: the remedy order for a missed performance target
- **D116** — Pre-launch: local-only artifacts
- **D117** — Node `>=22.12`

## [Phase 6 — launch: tools, security, accessibility, docs, benchmarks](decisions/06-launch.md)

Mcp, lint and format plugins, the editor, releases.

- **D118** — The playground compiler: the parser's WASM in its own file, the compiler loaded on the first edit
- **D119** — The first dev page: profile, then preload, a pool, a disk cache, HTTP/2 (no bundling)
- **D120** — Migrate: route guard wrappers and `HashRouter` are dictionary entries
- **D121** — TypeScript 7: the native compiler for `qat check` and `qat dts`; `qat lsp` as the editor path
- **D122** — `qat migrate --keep-unconverted`: what still holds React runs as a React island
- **D123** — `qat migrate --ai` goes through the running `qat mcp`
- **D124** — `qat mcp`: MCP over stdio, by hand (no SDK)
- **D125** — The reactive graph is the compiler's (`compile(…, { graph: true })` → `meta.graph`)
- **D126** — `<qat-outlet>` fills itself: the layout provides its level, the compiler injects it
- **D127** — What running a real app in `qat dev` found (Conduit, a create-react-app project)
- **D128** — `@qat/prettier-plugin`: formatting through placeholder TSX
- **D129** — `@qat/eslint-plugin`: a second front end, not a second engine
- **D130** — `npm create qat` is `qat init` without a global install
- **D131** — The editor packages
- **D132** — `qat compress` writes SRI, `csp.json` and `audit.json` (`src/secure.js`)
- **D133** — Route budgets
- **D134** — Styles through the CSSOM, never an inline `style` attribute
- **D135** — The security review (main §12 Phase 6): escaping, the HTML path, URLs
- **D136** — `qat init` writes `AGENTS.md` and a `CLAUDE.md` that includes it (`@AGENTS.md`)
- **D137** — `window.__qat.explain()` lives in the dev client (`qat dev` only, 0 B in builds)
- **D138** — Reactive-impact inlay hints and hover in the language server
- **D139** — CI, the platforms and paths
- **D140** — `qat check --unused`: dead code at the app level, never deleted
- **D141** — What finishing Conduit taught migrate and the checker
- **D142** — Accessibility (main §12 Phase 6c, additions §6.1)
- **D143** — Phase placement (owner item 7): nothing of additions §6.2–§6.5 or the lazy prompt is built in Phase 6a
- **D144** — The classic TypeScript is resolved on first use (`src/ts.ts`, a lazy proxy)
- **D145** — One version for every package, read from the toolchain (2026-10-20)
- **D146** — The release gate is an install into a fresh project
- **D147** — The boot follows the externals
- **D148** — License headers cost nothing
- **D149** — The Agent Benchmark is agent-agnostic, and the operator drives the agent
- **D150** — Phase 6 closes without the long measurements (owner, 2026-10-20)
- **D151** — Published benchmark numbers come from the official harness
- **D152** — The launch recording is measured live
- **D153** — The docs site is a Qat app over `docs/*.md`, prerendered, with no hydration
- **D154** — The Agent Benchmark ships 57 verified tasks; four Qat bugs the task authors found are fixed
- **D155** — Measurements deferred until every phase is complete (owner)
- **D156** — `@qat/router` may grow to 2.9 kB (owner; first set at 2.75 kB); silent rejections are never traded for bytes
- **D157** — B1 covers `load`'s function
- **D158** — `reload()` is a visible load
- **D159** — The route announcement
- **D160** — `qat check` is clean on both examples, and CI keeps it so

## [Phase 7 — server rendering, resume, islands, edge, compress at scale](decisions/07-server.md)

Render modes, pwa, deploy adapters, delta navigation.

- **D161** — A `load` key is reactive
- **D162** — An arrow-wrapped source is an error, `QX-ARROW-SOURCE`, with the expression as its fix-it
- **D163** — The VS Code extension is packaged on every CI run, never published
- **D164** — `@qat/vitals` is ≤ 650 B (owner; the spec's 300 B cannot hold the four metrics)
- **D165** — The first-party total (D3, 15 kB) measures what a typical app ships (owner)
- **D166** — `qat compress --pwa`: a route-aware service worker from compress's own route sets
- **D167** — A load's `stale` reaches the worker through its request
- **D168** — Offline forms are `@qat/form/offline`, an opt-in entry (D165)
- **D169** — The server/client boundary is a set of `qat check` errors
- **D170** — The core is trimmed to the app at build time (§6.2). Its units are modules plus build-time flags
- **D171** — Render modes: the server renders, the browser resumes, the DOM is never rebuilt (§6.2.0)
- **D172** — `QX-SERVER-INTERACTIVE` is a warning (owner, with D171)
- **D173** — The docs site's total budgets grow with its pages
- **D174** — 7a's second wave is built inside 7b (owner)
- **D175** — The config policy (7b §11): there is no config file
- **D176** — Every machine-readable output carries `$schema` and `version`; the schemas are `@qat/schemas`
- **D177** — Audience builds, locale-split messages and semantic shaking are compile-time mechanisms (§6.2.1)
- **D178** — Speculative navigation is an opt-in entry the compiler imports (§6.2)
- **D179** — `qat compress --base <path>` (7b §9) costs no router byte
- **D180** — The official benchmark has seven frameworks; the two React columns are two builds (D151)
- **D181** — Toolchain gaps (7b §10), and `migrate --config` (§12)
- **D182** — Progressive forms and federation SSR (§6.2.0; 7a gaps, D174)
- **D183** — The docs site's size gates measure code; its content is reported (owner; replaces D173)
- **D184** — Deploy adapters, `qat compress --static`, the sitemap (7a §2; 7b §14)
- **D185** — The compress core (§6.2.1): exact route sets, content addressing, incremental and provable builds
- **D186** — Delta navigation, SSR at scale, and the resume and SEO diagnostics (7b §8, §14, §15)
- **D187** — A load settled when the state is written is a seed (fixes D186's "streams" change)

## [Phase 8 — the program graph, budgets and devtools](decisions/08-graph-devtools.md)

Graph.json, `qat budget`, snapshots, replay, the panel.

- **D188** — Frozen packages (A6)
- **D189** — `check --json` compatibility and the `qat upgrade` ledger (A4)
- **D190** — Windows in CI (A5)
- **D191** — A load resolved at render time is seeded, not streamed (A2)
- **D192** — The edge adapter keeps no AsyncLocalStorage (A3, option b)
- **D193** — Incremental compress under 0.5 s (A1), by a different remedy than prescribed
- **D194** — Every tool from Phase 8 on reads `graph.json`; none derives structure from source (owner, B1)
- **D195** — The program graph (B1, §6.3)
- **D196** — The graph's cost
- **D197** — What moved onto the graph and what did not (B1)
- **D198** — B1 accepted, with conditions
- **D199** — The devtools panel (B5)
- **D200** — Graph parts and slices are content-hashed (D198's condition)
- **D201** — D36 primitive kinds are value domains
- **D202** — The graph worker gets only the graphs it reads (D198's remedy)
- **D204** — `qat budget` (B4, §6.3)
- **D205** — Snapshot, restore and `report()` (B2)
- **D206** — Action log, replay, repro (B3)
- **D207** — B2–B5 accepted; the owner's decisions
- **D208** — `edge-cloudflare`, one code path with `edge` (D207)
- **D209** — `ssr: 'fragment'` works on both edge targets; `ssr: 'import'` is client-rendered there (D207)
- **D210** — A write after an `await` is attributed to its event, carried per `await` (D207; deviates from "on the owner")
- **D211** — Route loads and keyless loads are in the snapshot (D207)
- **D212** — Slices name parts by chunk name; `graph/index.json` maps chunk → part (D203, D207)
- **D213** — `package.json#qat.vitals = { endpoint, window }` (D207)
- **D214** — D207's items accepted, with conditions
- **D215** — B6: the Debug page, the shop's `report()` button, a recorded bug
- **D216** — The devtools' dev cost
- **D217** — The devtools' dev cost, fixed: the leak, and the target's selector taken when the log is read
- **D218** — Phase 8's numbers re-measured, last
- **D219** — Phase 8 close-out
- **D220** — The devtools drawer's own events are not the app's
- **D221** — Time travel shows the frame: its action and what changed
- **D222** — The devtools panel, tidied
- **D223** — The signal graph, drawn properly; sections keep their state

## [Phase 9 — `qat api`, policy, i18n, qat/ui, testing](decisions/09-api-ui-testing.md)

CI, the design tokens, components, templates, graph tests, invariants.

- **D224** — Phase 9a A1 and A2
- **D225** — Phase 9a B1 `qat api` and B2 forms from the contract
- **D226** — A1's slow-vs-normal split; why `qat api` keeps its own OpenAPI layer
- **D227** — Phase 9a B3: `@qat/policy`, compile-time permissions
- **D228** — Phase 9a B4: `qat/i18n`, messages compiled at build (2026-10-23)
- **D229** — CI's first real runs: triage, cost, and qat/i18n's byte rule
- **D230** — Phase 9a B5: error adapters and Custom Elements Manifests (2026-10-23)
- **D231** — Phase 9a B6: the Backend docs, as tests (2026-10-23)
- **D232** — CI: perf gates, TS 6 = TS 7, no empty build
- **D233** — CI limits by formula, TS 7's plugin limit, Windows' chunk plan and public/
- **D234** — env.test on Windows is a real failure; the test log carries no expected noise
- **D233** — D233, amended — calibration over 5 runs per OS; the floor is 3 ms
- **D234** — D234, continued — env.test's launch cost on Windows; perf gates in the minimum-Node job
- **D235** — Phase 9b Part A, prepared; Part B waits for `design/`
- **D236** — 9b B1: the tokens, the type and the brand, from `design/`
- **D237** — 9b B3: the event layer, `qat/events`
- **D238** — the handler is `(e, el, value)`
- **D239** — 9b B2 wave 1: `qat/ui`'s first components
- **D240** — 9b B2 wave 2: dates, the palette, the data grid, and what shows and discloses
- **D241** — wave 2 accepted; the size gate, the az names, import order, the drag threshold
- **D242** — 9b B2 wave 3: the rest of the set
- **D243** — B2 accepted; ChipsInput; `qat add` prints both sizes; a note for 9c
- **D244** — 9b B4: every style a page loads is checked; `qat/ui` passes `qat check` with zero
- **D245** — 9b B5, part 1: the docs on qat/ui — the chrome, the landing page, a page per qat/ui folder
- **D246** — 9b B5, part 2: `examples/admin`, Kassa's orders page from qat/ui
- **D247** — 9b B5, part 3: the owner's review of D245/D246, Lighthouse on every page
- **D248** — 9b B5, part 4: a server-rendered page carries its `style:` values; test servers on picked ports
- **D249** — 9b B6: the editor and the diagnostics speak one template, in English and Azerbaijani
- **D250** — 9c A1: no test server on a fixed port
- **D251** — 9c B1, first two debts (pulled ahead of A2; owner accepted the order): qat/ui's own words, and QX-SEO-CLIENT-ONLY on…
- **D252** — 9c A2 (9b B7): `qat init --template admin | shop | docs`
- **D253** — the core did not shrink: two measurements, both kept
- **D254** — 9c B1: the docs site without bare text, `<Field>`, QX-FOR-KEY-FOCUS, and an index a key can read
- **D255** — 9c B1 closed: the remaining debts
- **D256** — the owner's B1 acceptance: where the 50 kB goes, and where a domain comes from
- **D257** — 9c B2: reactive-graph tests, `qat/test`, and `qat test`
- **D258** — 9c B3: golden state tests
- **D259** — 9c B4: `qat check --impact <base-ref>`
- **D260** — 9c B5: `qat migrate --map`, the React state flow before the conversion
- **D261** — 9c B6: `invariant()` and `qat check --explore`
- **D262** — owner, on B6
- **D263** — 9c B7: the Testing docs, as tests against the shop; the Debug page's explore loop
- **D264** — Phase 9 closed: tag `phase-9` (9a, 9b, 9c); carry-overs

## [Phase 10 — Vue and Angular, output optimizations](decisions/10-bridges-optimizations.md)

Bridges, migrate for Angular, the compiler's optimizations, `static()`, `mode: auto`.

- **D265** — Phase 10 A1: the explorer does not depend on the machine; no test is sometimes red
- **D266** — Phase 10 A2: @qat/form's `submit()` ignores a submit while one is pending; zero net bytes
- **D267** — owner: `pnpm size` runs on every push, in the branch workflow
- **D268** — Phase 10 B1: `@qat/bridge-vue` and `@qat/bridge-angular/island`, components of other frameworks inside the Qat tree
- **D269** — owner, on B1: Angular AOT is this phase's, not a carry-over
- **D270** — B2 finding: a derived may write to what it declares itself
- **D271** — Phase 10 B2: `qat migrate` for Angular
- **D272** — B3 finding: a custom element's static non-string or camelCase value is its property
- **D273** — Phase 10 B3: Vue and Angular remotes, their runtime once per framework
- **D274** — D269 done: Angular ahead of time in `qat compress`
- **D275** — Phase 10a: the gates every output optimization passes, and (e) the snapshot effect
- **D276** — Phase 10a (c): the selector in `{for}`, automatic
- **D277** — Phase 10a (c) in `.tsx` too; the equivalence gate checks that it compares two outputs
- **D278** — Phase 10a (d): one effect per element
- **D279** — Phase 10a (a): a state nothing writes is a constant; QX-STATE-NEVER-WRITTEN in `qat check --unused`
- **D280** — Phase 10a (f): cross-component constancy, from every call site
- **D281** — Phase 10a (b): a derived with one reader is its body, there
- **D282** — Phase 10a's measured rows (the owner's idle window), and (f)'s cost in `qat compress`, made smaller
- **D283** — Phase 10a closed: tag `phase-10a`; carry-overs to 10b
- **D284** — Phase 10b B1, first part: what nothing has opened yet is not in the first load. `/ui/date` 62.6 → 49.9 kB, every qat/…
- **D285** — The automatic deferral is `lazy({ on })`'s implementation; Calendar and Combobox are components of their own
- **D286** — Phase 10b B1, second part: the seed holds what the page cannot read back. Zero bytes in @qat/resume and @qat/server
- **D287** — Phase 10b B2: `static()`, build-time evaluation
- **D288** — Phase 10b B3 (cold signals): stopped, as the prompt says to — the hooks it needs are not in the core
- **D289** — Phase 10b B4: the local build profile
- **D290** — Phase 10b B5: `mode: 'auto'`
- **D291** — Phase 10b B6: incremental collection operators on `derived`
- **D292** — Phase 10b closed, provisionally: tag `phase-10b`; its timed gates not measured — pending Phase 14

## [Phase 11 — completeness and operations](decisions/11-completeness-operations.md)

Virtualization, the TanStack set, `qat upgrade`, live versions, governance.

- **D293** — Phase 11a A1: virtualization, `@qat/ui/virtual`
- **D294** — Phase 11a A2: DataGrid's options, the TanStack Table set
- **D295** — Phase 11a A3: @qat/load's three entries, the TanStack Query adapter
- **D296** — Phase 11a closed: completeness, the TanStack set
- **D297** — the owner on 11a: accepted (D293–D296), and decisions
- **D298** — 11b opening: `query()` and `pages()` read as a load; the shop's grid on both axes
- **D299** — 11b B1: `qat upgrade`, the ledger's runner; the public-surface check
- **D300** — 11b B2: the live version transition, its design; level 0 built
- **D301** — 11b B2 level 2: `store({ version, migrate })`, built
- **D302** — 11b B2 level 1: the live switch, `qat/version/live`; the shop's five scenarios
- **D303** — 11b B3: governance; channels, versioned docs; what it found
- **D304** — 11b B4: Vercel Edge verified; delta navigation on the edge targets; the platforms page
- **D305** — 11b B5: the case study's measurement kit, prepared; nothing measured
- **D306** — Phase 11b closed: governance and operations

## [Phase 12 — collaboration](decisions/12-collaboration.md)

The live switch, `qat/sync`, live server signals, scenarios, Yjs.

- **D307** — Phase 12 A3, A4: a store field named `name`; a store field in an object literal given to a call
- **D308** — Phase 12 A5: `{if}` and `{switch}` inside `<Head>`
- **D309** — Phase 12 A6: the public surface by signature
- **D310** — Phase 12 A1: server-rendered routes in the live switch
- **D311** — Phase 12 A2: federation remotes in the live switch, one at a time
- **D312** — Phase 12 B1: `qat/sync`, shared state that merges after time offline
- **D313** — Phase 12 B2: live server signals
- **D314** — Phase 12 B3: scenarios, `qat/scenario`
- **D315** — Phase 12 B4: the owner's two traces
- **D316** — Phase 12 B4: the Yjs adapter, `@qat/sync-yjs` (the owner's note on B1)
- **D317** — Phase 12 closed: collaboration

## [Phase 13 — secrets and the vault](decisions/13-secrets-vault.md)

`Secret<T>`, `@qat/vault`.

- **D318** — Phase 13.1: `Secret<T>`, build-time provenance
- **D319** — Phase 13.2: `@qat/vault`, device-encrypted and server-blind stores
- **D320** — Phase 13 closed: secrets and the vault. The last build phase

## [Phase 14 and after — verification and reviews](decisions/14-verification-reviews.md)

Measurement, the outside review, the package review, what 1.0 promises, examples/market, D329.

- **D321** — Phase 14 Part A, prepared: the measurement day, the run-memory share, the graph gate's method
- **D322** — Phase 14 Parts B and C: what verification found, fixed and left open
- **D323** — Before Part D: the owner's two items; Part D started
- **D324** — Phase 14 Part D: what the outside review found, what was fixed, the owner's decisions on it
- **D325** — A code review of the packages on the owner's request: what it found and fixed, what waits for the owner
- **D326** — After the review: the owner's decisions, what followed from them, and how sizes are measured
- **D327** — What 1.0 promises: stable and experimental pieces; the dev server's doors; the compiler's walk
- **D328** — examples/market: a shop written on Qat to find what an app finds; what it found
- **D329** — A function beside the JSX reads as one inside it (the owner's decision; D307's "a closure as written" is replaced)
- **D330** — One place where a request is read: `@qatjs/server/node`'s `pathOf`, `fileUnder`, `hidden`, `localOrigin`, `bodyOf`
- **D331** — One route matcher, written plainly, for the browser's router and the server's
- **D332** — What throws does not break what follows: the failure paths of each package, probed
- **D333** — Resume is tested in a real browser over generated shapes; a build that resumes makes its content in document order
- **D334** — The small defects left, and the resume test over a boundary, a Portal, a slot, a `<Head>` and islands
- **D335** — Failure paths of the server, the relay, federation and qat/ui; the router written out; what was read
- **D336** — The record is split: `DECISIONS.md` is the index, `decisions/` holds the entries, one file per phase
- **D337** — The examples' Playwright suites, run after the review's changes: what they found
- **D338** — A link to no route is said plainly in `qatjs check`
- **D339** — A build that resumes is trimmed like any other: the `dom` renderer used directly keeps its methods' units, not the whole core
- **D340** — A guard and a route load are given the request on the server
- **D341** — What the browser knows and the server does not: resume where the two disagree, and a delta navigation's rows
- **D342** — After the reviews: the whole gate, the examples' suites, the harness against Solid, and the "4 kB" of the spec
- **D343** — What was not read, read; what was not probed, probed; resume over kept routes and federation fragments
- **D344** — The owner's "check everything": a new app in Chromium, React migrated, the MCP server driven; what that found, fixed (`QX-HTML-NESTING`, `@qatjs/core/spread`)
- **D345** — The second pass on the owner's word: the language server completes Qat's syntax, React's attribute names are named, hooks beside their component, the formatter keeps `<pre>`; the bytes taken, listed
- **D346** — `qatjs compress` built again and again (integrity, source maps from the cache, relative `url()`s); a table's `<tbody>` written; migrate's class components and `defaultProps`; the repository formatted by its own formatter; a failed load with no catch page
- **D347** — The compiler's intermediate form, begun: the template IR (`compile(…, { ir: true })`), behind a gate over every output; the editor tested in a real VS Code, HMR on the dev server
- **D348** — The spec's budgets as measured; the template IR's operations emitted from their data alone; `qatjs compress` under a random walk (and what it found); qat/ui's fields read: a number that could not be typed, values from outside not shown
- **D349** — qat/ui read to its end (ten defects, eleven words that were English only); the passes' diagnostics in the order of the source; the IR's third stage: a component's call, a block and an expression are data, written by one function — 0 of 4,695 outputs differ. → [decisions/14-verification-reviews.md](decisions/14-verification-reviews.md)
- **D350** — The IR's last stage: a macro's site is data, written by one function (0 of 4,695 outputs differ); `qatjs migrate` on three real React apps with every output file compiled — ten defects in migrate, three in the compiler (an arrow component with `...rest`, an expression or a comment among the roots, `expose()` in `mount()`). → [decisions/14-verification-reviews.md](decisions/14-verification-reviews.md)
- **D351** — The gates and every example suite again (a guard that rejects stops its navigation; two stale devtools suites); `migrate-config`, `migrate-map`, the chunk plan (packages that import each other), the cache's browsers, the replay — read and fixed; the editor's link message; an expression as the first root, `enum`, `NavLink` in migrate; examples/market on a static host and at the edge (an error's `status`, a static page opened with a query); the bytes raised, listed. → [decisions/14-verification-reviews.md](decisions/14-verification-reviews.md)
- **D352** — A link to the page being shown is marked `aria-current="page"` by the router (the owner's go; +60 B, 3,174 B); migrate converts a `NavLink` that only links. → [decisions/14-verification-reviews.md](decisions/14-verification-reviews.md)
- **D353** — No package is frozen (the owner's decision): the freeze scripts and the pre-push hook are gone, the sizes are held by `size-limit`'s budgets with room, the total stays ≤ 15 kB. → [decisions/14-verification-reviews.md](decisions/14-verification-reviews.md)
- **D354** — What the freeze had kept from being done: a chain of derived values as long as a list (marked and checked in a loop), a route whose `paths` are given and none, links that come later marked and prefetched, a build that says what only dev said, room for the entries at their byte; the deep-proxy hook and a rewrite of the router's source not done, with the reasons; the bytes. → [decisions/14-verification-reviews.md](decisions/14-verification-reviews.md)
- **D355** — Qat tried with what nobody writes on purpose: an object as a child, `class={undefined}`, `disabled={0}`, a Date in a load's value across resume, a route in Azerbaijani letters, a store over foreign storage, files named with `#` and `%`, markup that cannot be what it says — sixteen defects fixed, each with its test; what was tried and held; what was left. → [decisions/14-verification-reviews.md](decisions/14-verification-reviews.md)
- **D356** — What D355 had not probed, tried the same way: forms (radios, a name on two inputs, `message: ''`, a schema's issue of no field), a load (`stale: Infinity`, a Set in a key, a commit that throws), i18n (a message ICU cannot read was never reported; `{d, date}`; `en_US`), federation (one malformed remote ended the boot; `^1.2.0`), sync (two tabs offline, a full storage, keys with `/`), qat/ui (a list not there yet, `pages={Infinity}`, "NaN %"), the devtools agent (`a = b = 0`), the server's `query()`, the market in the Edge Runtime — each with its test; what held; what was left; the bytes (14.81 kB of 15). → [decisions/14-verification-reviews.md](decisions/14-verification-reviews.md)
- **D357** — What D356 left, done: `env.d.ts` from the `.env` files alone, compress's cache keyed by `bridges`, a derived value that reads itself said, a persisted store's Date, another tab's write and a full storage, a list with a null entry in qat/ui, the form's controls in Chrome; the vault probed around its cryptography and not changed, its findings for the owner and the auditor (a recovery code with commas, a passphrase in another normal form, a server that sends junk or never answers); the first-party total at 15,000 B of 15,000. → [decisions/14-verification-reviews.md](decisions/14-verification-reviews.md)
- **D358** — The nine things D357 named as still to check: the vault's recovery code, timeout and junk keys (its cryptography as it was); WebKit run (no Qat defect; Firefox does not start here); seeded fuzz of the matcher (`/a*b`, `/x/**/y`) and the compiler (`<For>` with no `each` threw); a long session (no leak found); the market by keyboard (a screen reader not run; `#hash` links marked current, not fixed for 3 B); migrate on 24 pieces of React (three silent mis-conversions marked); the leftovers; Windows and CI not done. → [decisions/14-verification-reviews.md](decisions/14-verification-reviews.md)
- **D359** — One small app measured end to end on a slow phone; found by it: a route's files are preloaded as the page arrives (first paint 636 → 476 ms). → [decisions/14-verification-reviews.md](decisions/14-verification-reviews.md)
- **D360** — A page comes with its layouts in the chunk plan (a route's 9 files → 7); the build starts 20–25 ms sooner; what is installed counted properly (124 names, 88 MB); the router keeps an `aria-current` the app set. → [decisions/14-verification-reviews.md](decisions/14-verification-reviews.md)
- **D361** — A new project is given TypeScript 7 (`qatjs init` and the templates): `qatjs check` on the native checker, 0.45 → 0.16 s on a new app; the 6.x copy stays for editors. → [decisions/14-verification-reviews.md](decisions/14-verification-reviews.md)
- **D362** — The same app rendered at build: the rows there in 256 ms. Fixed by it in `qatjs compress`: a small stylesheet in the page, the entry asked for from the head, the layout rule where a page resumes whole. → [decisions/14-verification-reviews.md](decisions/14-verification-reviews.md)

- **D363** — The repository as it will be published: the owner's working files and the outside reviews are out of git (kept locally); the README and docs describe Qat in its own words; no phase in a path or in the docs. → [decisions/14-verification-reviews.md](decisions/14-verification-reviews.md)
- **D364** — An outside review's fifteen claims read against the code: a rejected optimistic draft no longer cuts what a later draft appended; a live session's resolves are one at a time (the older value was pushed last); an effect stopped alone leaves its owner's list (first-party total 15,032 B, limit 15.04 kB); the rest answered. → [decisions/14-verification-reviews.md](decisions/14-verification-reviews.md)
- **D365** — A second outside review, run before it was believed: the server's shared cache by where a load is written and the whole address (it was path + position: one visitor given another's value); a load's record across a request's passes; federation's unit check against the map the page runs; one expansion of a lazy route table; a page and a script of two builds; seven compiler defects and a differential test; deep lists' keys; HMR's store fields; identity by position as one cause. → [decisions/14-verification-reviews.md](decisions/14-verification-reviews.md)
- **D366** — A third outside review, six findings fixed: a vault merge kept what was written while it saved; a relay room waits for its save and saves a version that moved alone; an offline form's submission goes behind the ones queued; a cold record's kept parts come back under their names; a BigInt key is no string's; and the sizes D365 left are raised (server 9,300 B, delta 7,200 B, federate/live 910 B, form/offline 2,530 B, total 15.05 kB). → [decisions/14-verification-reviews.md](decisions/14-verification-reviews.md)
- **D367** — The third review's second round, thirteen fixes in the client packages: rows pushed to a `chunked()` list show; a schema's checkbox starts checked; a closed Yjs room stays closed and lets its document go; a rejected mutation's error stays with its key; a failed compile worker rejects its compiles; and eight smaller ones (toast, Angular slots, `constructor` as an attribute, budget cycles, head keys, a store's version, a thrown BigInt). → [decisions/14-verification-reviews.md](decisions/14-verification-reviews.md)
- **D368** — The review's third round, four fixes: the relay's Postgres store reads an operation's place before it waits (one taken meanwhile was left out of the log); a form's handler is given what its Standard Schema made of the values; a paged list lets go of its cursors while a new key's first page loads; a closed Yjs room lets go of what it watched. → [decisions/14-verification-reviews.md](decisions/14-verification-reviews.md)
- **D369** — D368 read again: the relay's saves are one path (one at a time per room, a refused save tried again with its operations, Postgres keeps the greater version); a paged list lets go of its cursors at a new key, not at a reload (a failed one left none); beside a contract a schema's output is laid over the body (it replaced it, and the contract's other fields were not sent). → [decisions/14-verification-reviews.md](decisions/14-verification-reviews.md)
- **D370** — The same events in every order, searched: `explore()` for the load, form and query components, an order search (`packages/test/test/orders.ts`) for the relay, sync-yjs, the vault and the live hub; ten defects found and fixed (the vault saving an older record over another device's writes; the relay's join, flush and release; the live hub pushing to a closed session; a Yjs reconnect wait that never grew; a paged list taking the key before's page), five left as `it.fails`. → [decisions/14-verification-reviews.md](decisions/14-verification-reviews.md)
- **D371** — `qatjs federate check`: whether a remote's new build fits a shell's, before the deploy and by what the shell uses — compatible, incompatible or unknown, per finding; a shell's `consumes` and a prop's `required` are written for it. → [decisions/14-verification-reviews.md](decisions/14-verification-reviews.md)
- **D372** — `QX-SERVER-GLOBAL`: a guard's or a route load's reads are its own route's — a guard on a client route is not a read on the server route beside it; the table's facts keep them per function. → [decisions/14-verification-reviews.md](decisions/14-verification-reviews.md)
- **D373** — One copy of each `@qatjs/*` package in a build: every import of one resolves as the app resolves it (an app with its own node_modules below the toolchain's answered 500, two cores); `QX-COMPRESS-DUPLICATE`, `QX-INSTALL-DUPLICATE`; routes.json's `mode` and `pages` described, not renamed. → [decisions/14-verification-reviews.md](decisions/14-verification-reviews.md)
- **D374** — What an outside agent's app met on rc.5, fourteen changes: `QX-INSTALL-DUPLICATE` as one note; a link's type lets through non-literal strings and links the router leaves alone; `qatjs test` names what is missing; `create-qatjs --template`; the i18n checks follow `qat.lint`; `<RelativeTime>` follows the clock; an offline form keeps what got a 5xx; `<Head>` link keys; `ws` 8.23.1. → [decisions/14-verification-reviews.md](decisions/14-verification-reviews.md)
- **D375** — The second report of an outside agent's app, item by item on rc.6: `--help` per command; the dev cache by time and size; a store's Date mark and a text that starts with it; `ref={variable}` typed as an assignment; a query read before its first result; a React expose by a named export; the dev import map per entry; `qatjs compress` records `consumes`; sync-yjs large updates and the epoch; an override names this machine only; `constructor.prototype` in a form's path; the first-party total at 15.1 kB. → [decisions/14-verification-reviews.md](decisions/14-verification-reviews.md)
- **D376** — What D375 left to the owner, done: a form's `validate` may return a promise (`checking`, asked once a value, the older answer dropped, submit waits); the `|window` modifier (`on:escape|window`); `hydrate(store)` and `dispose(store)`. → [decisions/14-verification-reviews.md](decisions/14-verification-reviews.md)
- **D377** — The kinds of fault of D373–D375, looked for where nobody had reported them: `qatjs test` runs with one copy of each `@qatjs/*` package, the app's (aliases, as a build's `resolveQat`); the dev import map takes the app's copy; three caches keyed by time alone take the size too. What was looked at and left: listed in the entry. → [decisions/14-verification-reviews.md](decisions/14-verification-reviews.md)
- **D378** — A look over everything after rc.7: the templates are translated into Azerbaijani (D252's every-value-TODO gave a new app 43 warnings and a menu of TODOs); the nightly benchmark, red every night since the launch, measures a row that is over once more and holds the chunked creation to the machine it runs on; Windows CI workers get 6 GB. Left to the owner: when the full matrix runs. → [decisions/14-verification-reviews.md](decisions/14-verification-reviews.md)
- **D379** — The matrix, run twice: the vault's orders test gave up waiting after 5000 turns of the loop (64 ms here), not when nothing was on its way — a runner's thread pool kept a WebCrypto call longer, and the scenario was "not the same each run"; it waits by what is on its way now, and says so after 30 s. The 6 GB of D378 is taken out: the Windows Node 24 workers die of the machine's memory, not the heap's limit — open. → [decisions/14-verification-reviews.md](decisions/14-verification-reviews.md)
