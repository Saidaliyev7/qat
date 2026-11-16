# Decisions · Phase 10 — Vue and Angular, output optimizations

Part of the record that [DECISIONS.md](../DECISIONS.md) indexes: bridges, migrate for Angular, the compiler's optimizations, `static()`, `mode: auto`. Oldest first; every
entry is as it was written.

## Phase 10 — Vue and Angular, output optimizations

- **D265 (2026-10-29) — Phase 10 A1: the explorer does not depend on the machine; no test is sometimes red.**
  - **The cause of 9c's case 07 (and of shop.test's cart line, and of render.test's mocked pay):
    two instances of one module.** packages/test's harness imported its compiled files with
    `Promise.all`. The component's own `import { api }` and the test's import of the same file ran
    at once, and Vitest's module runner could make two instances. A probe of 300 such pairs made
    3 duplicates on an idle machine and 10 under load. The mock then replaced one `api`, the
    component called the other (the real one, which answers at once): "a click with no effect",
    fewer states, no finding. In shop.test, the store was added to in one instance and the page
    read the other. The harness now imports one file after the other.
  - **A second cause, in the explorer:** @qat/devtools' per-event context clear
    (`clearing ||= setTimeout(…)`) was caught by the explorer's clock. That timer never fired, so
    devtools never set it again: the first run of a process differed from the rest (a 0 ms timer
    in its states). The clock is the app's: a timer whose immediate caller is an instrument
    (@qat/devtools, qat/test's sources) runs on the real one. The explorer's own ids are far from
    the platform's, and a clear goes to whichever owns the id.
  - **The bounds that decide a result are counts:** states (4000) and walks (2000, seeded:
    `--seed`, default 1, printed in every report, in `stats.seed` and the `--json` envelope).
    The search is no longer cut by time. The walk is a number of runs, not a time. Time (15 s
    budget, `--walk` 10 s) only stops a run that would not end, and the report then says
    `capped: 'time'`: such a result is the part it reached.
  - **What a run leaves behind is restored and counted (`stats.leaks`):** the clock, or a host;
    a Session that fails to render undoes its clock, mocks and patches. A fingerprint the
    devtools cannot take is reported (`stats.hashErrors`), never silently dropped. The corpus test
    asserts `capped: null, leaks: 0, hashErrors: []`.
  - **Gate:** packages/test/test/explore-determinism.test.ts explores the twenty races 20 times
    with every core but one kept busy by worker threads. All 20 results are identical (states,
    sequences, walks, findings minimized to the same steps), in about 30 s. Because it holds the
    CPU, it runs alone: `pnpm test` is `vitest run` and then this file
    (`QAT_DETERMINISM=1`). Beside the suite it starved the timing-sensitive tests: dev cold start,
    init's browser, the language smoke.
  - **The other flakes, each fixed with its reason:**
    - server router.test: parallel loads were asserted by wall-clock (< 200 ms). Now by order:
      both loads start before either ends.
    - env.test: the teardown (Chrome, then the server, which waits for its connections) ran
      under the 10 s default hook timeout. It gets the launch's 30 s.
    - shop.test cart: the duplicate store instance above.
    - dev.test HMR (seen while fixing): a write can fire the watcher twice, and index.html's
      second reload answered for the `.env` edit. `after()` now waits for the message of the
      file it edited.
    - schemas-emitted `unused` (seen while fixing): `qat check --unused` walked every directory of
      the shop, including build outputs that other tests create and delete. It crashed on a
      vanishing one (empty stdout). It now skips build outputs (build/, dist-*, test-results/,
      playwright-report/, coverage/), as dist/ already was, and a directory or file gone mid-walk.
      That is also correct: compiled output is not the app's modules.
    - Test output paths made unique beyond the pid (packages/test and packages/ui harnesses,
      units.test, ui form and check tests): a recycled pid must not reuse another run's files.
  - **Result:** six consecutive full runs (`pnpm test`, both steps) green after the fixes.
- **D266 (2026-10-29) — Phase 10 A2: @qat/form's `submit()` ignores a submit while one is pending; zero net bytes.**
  - **The semantic change:** a submit while `submitting` is true does nothing but prevent the
    event's default: no validation, no handler. `f.submitting` is the only state; no queue, no
    flag of its own. Before, every Qat form ran its handler again: Enter in a field submits the
    form even with its button disabled (the shop's finding, D261). The shop's own guard is removed,
    and its checkout explores clean with the plain `f.submit(place)`: 0 findings, 22 states, search
    complete, seed 1.
  - **The bytes, by simplification, not by a cut:**
    - "a field with a message" (`messages[k] || forced[k]`) was written three times: the `valid`
      getter, the first invalid field on submit, and `aria-invalid` in the check. It is one
      function now.
    - The cleanup removed both an `input` and a `change` listener where only one was added. It now
      removes the one it added.
    Sizes:
    - @qat/form 1,205 → **1,204 B**; the frozen baseline is lowered to it (a freed byte is not a
      budget);
    - @qat/form/contract 1,083 → 1,083;
    - @qat/form/offline 2,141 → 2,141.
  - **Tests:**
    - form.test: a second submit while the first is pending runs no handler, `submitting` stays
      true, and its default is prevented; the next submit after the first ends runs.
    - The explore corpus gains clean/21-form-submit (@qat/form's own `submit`, as the checkout
      writes it). With the old @qat/form it is found in 3 steps (input → submit → submit,
      `'one payment at a time'`); with this one there is no finding.
    - docs/form.md and docs/testing.md say so.
  - **Found while measuring — my error in B6, now fixed:** the size gate was not run again after
    `__QAT_INVARIANT__` was renamed `__qat_invariant` (D261). The B6 commit left the core at
    **4,132 B** and the qat package at 6,487 B, one byte over their frozen 4,131 / 6,486. The cause:
    esbuild minifies the split build's shared chunks with one name assignment for all entries, so
    the text of `qat/invariant`, which shares no code, moved a byte of the core.
    - Fix: an entry that says so (`// (built apart: …)`) is built alone, so its text cannot reach
      the core's minification. The core is back to 4,131 B and the package to 6,486 B, whatever
      the name.
    - qat/invariant alone is 47 B (limit 60).
    - The lesson: the size gate runs after every runtime edit, rename included.
- **D267 (2026-10-29) — owner: `pnpm size` runs on every push, in the branch workflow.**
  B6's core overshoot (4,132 B over a frozen 4,131, D266) reached main because the size gate ran
  only in the full matrix, at a phase's tag. The gate takes seconds: size-limit, the frozen
  packages, the core's cost over units, qat/ui's per-component limits. `.github/workflows/branch.yml`
  now runs `pnpm size` after the build and the typecheck on every push. A frozen package that grows
  fails the push.
- **D268 (2026-10-29) — Phase 10 B1: `@qat/bridge-vue` and `@qat/bridge-angular/island`, components of other frameworks inside the Qat tree.**
  - **Recognition (the compiler, from the toolchain's `bridges` option):** a package is a
    framework's when its package.json names `vue`, `@angular/core` or `react` as a peer or a
    dependency; a local file is Angular's when it declares `@Component` from `@angular/core`. The
    framework's own packages and Qat's are never wrapped. A binding from such a source, used as a
    JSX tag, is wrapped where it is imported (`const X = vue(_b$X)`; React: `island(X,
    { createElement, createRoot })`); anything else from the same source is left alone.
    `QX-BRIDGE-ISLAND` (info) names each, with its framework and cost.
  - **Runtime (opt-in, outside the 15 kB total):**
    - bridge-vue **715 B**: props, attributes falling through, emits as the handler and a
      `CustomEvent`, slots (`slot="name"`), `bind:modelValue` as v-model;
    - bridge-angular/island **1,063 B**, zoneless, one application per page: inputs by
      `setInput`, other props as host attributes, outputs, `ng-content` by selector, `bind:x` on a
      `model()` and `bind:value` on a ControlValueAccessor. A CVA's view is marked for check
      after `writeValue`: an OnPush component does not see a field otherwise.
    Both have limits of 1.5 kB.
  - **Types (zero runtime bytes):** `qat/jsx-runtime`'s `JSX.ElementType` takes a Vue component
    and an Angular class. `LibraryManagedAttributes` derives a Qat component's props:
    - Vue: from its `$props` (kebab event names camelized);
    - Angular: from its fields (`emit` → output, `set`+`subscribe` → model, a signal → input; a
      CVA's `value`).
    `qat check` types `on:`/`bind:` with them. A wrong value or an event the component does not
    emit is TS2322 (tested on both examples).
  - **Local Angular components compile for JIT,** with Angular's own transform
    (`@angular/compiler-cli/private/tooling`, as the Angular CLI's JIT build), in dev, compress
    and the server build. The bridge loads `@angular/compiler`.
    - **Decision, v1:** JIT, not AOT. A library's partial declarations and the local templates
      compile on the page. The JIT compiler is 132 kB of Angular's 275 kB runtime (with
      `ngDevMode: false`, which `qat compress` now defines: −42 kB).
    - Build-time linking (`@angular/compiler-cli/linker`) plus AOT of local components is a
      carry-over. The prompt's "≈ 60–90 kB" is the AOT figure.
  - **The toolchain's own fixes, found by the examples:**
    - dev serves a package's stylesheet imported by a module as a module (`?import` under
      `/@modules/`);
    - `style` is an export condition, in compress and the server build (Material's themes);
    - dev bundles an ESM package whose relative imports have no extension (rxjs's esm5) once,
      like CommonJS;
    - Vue's bundler flags are defined (`__VUE_OPTIONS_API__` true, the others false).
  - **SSR, both resumed in place:**
    - **Vue:** `@qat/bridge-vue/server` (aliased by the server build) renders Vue's own SSR as a
      `stream: 'critical'` load, so the server's second pass writes it. The browser's bridge
      makes a load at the same place (loads are matched by position).
    - **Angular:** the server writes the host, with its attributes and `aria-busy`. Angular's
      own SSR of a component with inputs is a carry-over.
    - The host comes from a template on both sides, so the resume claims the server's (a static
      `style` would not match: the server writes none, D132). A `<qat-kids>` placeholder stops
      the children's claims at the host. Before it, they reached past the empty host and claimed
      the next `<p>`.
    - The server entries use `qat`'s `template()`, not `@qat/server`: a second copy of
      @qat/server in the bundle registered its own load hook and never saw the pass.
    - Streaming inside a bridged subtree is not supported (documented).
  - **HMR:** an edit of a local bridged component reaches its importing `.qx` as a module update.
    The island is swapped, the page is not reloaded, and Qat's state stays (e2e).
  - **Cost, said:** `report.json#bridges` gives each framework's runtime (the chunks of only its
    packages; pnpm store paths read by their last node_modules), its components, its routes, and
    the routes only bridged. The compress log prints it. `qat check --impact` shows the runtime
    before → after with the components. `QX-BRIDGE-ONLY` (info) marks a route page with a
    bridged tag and no handler of its own.
  - **Examples, with real third-party components and e2e in build and dev:**
    - examples/bridge-vue (@vuepic/vue-datepicker 14.0.0): props, v-model, an event, attributes,
      SSR without JavaScript, resumed, axe clean;
    - examples/bridge-angular (a local standalone component on Angular Material 22.2.3's table):
      inputs, an output, projection, a Qat change of the rows, the host's role and label, the
      server's host, resumed, HMR, axe clean.
  - **Third-party, all ≥ 14 days old, installed with `--ignore-scripts`:**
    - vue 3.5.44 and @vue/* 3.5.44 (2026-10-13);
    - @vuepic/vue-datepicker 14.0.0 (2026-06-02), date-fns 4.4.0, @date-fns/tz 1.5.0;
    - @vueuse/core, metadata and shared 14.4.0, vue-demi 0.14.10;
    - @floating-ui/vue 1.1.11, @floating-ui/core and dom 1.8.0, @floating-ui/utils 0.2.12;
    - @angular/cdk, forms and material 22.2.3 (2026-10-14, 14 days), with the Angular already in
      the repository (22.2.3);
    - @standard-schema/spec 1.1.0, @types/web-bluetooth 0.0.21, estree-walker 2.0.2.
    Vue's compiler wanted @babel 7.29.11 (5 days old) and a re-resolution moved lighthouse's
    legacy-javascript to 0.0.4 (5 days). Both are held by overrides at older releases (@babel
    7.29.9/7.29.8/7.29.7; legacy-javascript 0.0.3). `scripts/deps/age.mjs` lists every package
    the lockfile gained since a base, with its age, and fails on one younger than two weeks.
    pnpm's own `minimumReleaseAge` was tried and not kept: it re-resolves the whole lockfile and
    flags tools installed before the rule (vitest 5.0.5, sass-embedded 1.105.2).
- **D269 (2026-10-29) — owner, on B1: Angular AOT is this phase's, not a carry-over.** 275 kB with
  JIT is not shippable. After B2 and B3 (B2 first: the heavier work), `qat compress` gains an Angular
  plugin:
  - Angular's linker for partial-compiled packages (Material);
  - ngtsc for the app's local components.
  Gate: the Angular runtime ≤ 100 kB gzip, and no JIT compiler in the bundle (a grep). Until
  then, `QX-BRIDGE-ISLAND` names the measured cost, ≈ 275 kB, its JIT compiler included.
- **D270 (2026-10-29) — B2 finding: a derived may write to what it declares itself.**
  `QX-DERIVED-IMPURE` flagged every assignment inside a derived. So it refused pure code, such as
  an Angular `computed` body with `let data = …; if (f) data = data.filter(…); return data`.
  Not an error any more:
  - an assignment to a binding declared inside the derived's own expression;
  - a property write to an object made there (`const s = { n: 0 }; s.n += x`, and also
    `Object.assign({}, …)`).
  Still an error:
  - a write to anything from outside;
  - a property write through a local alias of an outside object (`const a = o; a.n = 1`);
  - a state write, and a call to a known impure API.
  Six corpus cases in macros.test.ts. The same corpus run found a printer bug, fixed in the same
  commit: an attribute's object literal (`title={{ … }}`) was thunked as `() => { … }`. With one
  property that is a labeled block whose value is undefined, so the attribute was silently not
  set. With two it is a syntax error, reported as `QX-TS-UNSUPPORTED` at 1:1. Such an expression
  is now `() => ({ … })`, with a test in jsx.test.ts.
- **D271 (2026-10-29) — Phase 10 B2: `qat migrate` for Angular.** On an Angular 17+ standalone app
  (detected by `@angular/core` or an `angular.json`), the same command and flags as for React:
  `--dry --json --audit --write-package --keep-unconverted --ai --map --apply-map`.
  The converter is packages/toolchain/src/migrate-angular/:
  - `template.js`: Angular's template syntax;
  - `expr.js`: expressions and pipes;
  - `streams.js`: what each RxJS stream is;
  - `material.js`; `map.js`: the DI graph; `cli.js`; `index.js`.
  docs/migrate.md "From Angular" has the full mapping table and the limits.
  - **The rules that decide (each the smaller or the honest choice):**
    - **RxJS by what the stream is.** The services are read first, to a fixpoint: their state
      fields (a BehaviorSubject and what derives from it) and the methods that return a request.
      - a request becomes a promise;
      - state becomes a signal or a computed; its `subscribe` is an `effect` in setup (it re-runs,
        as the subscription did), and its current value in a handler or with `take(1)`;
      - a stream over time stays, named;
      - requests mixed with state read the state once, named.
      The first version turned every chain into a promise and counted it converted. That was wrong
      for state (`isAuthenticated.pipe(…)`), and is the reason for this rule.
    - **`ngOnInit` → its statements in setup, in a block.** Setup runs once with the props set, as
      ngOnInit does, and an `effect` is not allowed inside `mount`. It stays `mount` when it has a
      top-level `return`.
    - **`ngOnChanges` → `onChanges`, and an `@Input` setter → `onInput`.** Both are a first call at
      setup, before ngOnInit's block (Angular's order), then a `watch` of the props.
    - **The route streams** (params, queryParams, paramMap, data, NavigationEnd) are read after
      `routeChanged()`, a `query()` of the active route that the effect tracks. So they re-run on a
      navigation. `params()` alone is a lazy proxy, and reading it in `untrack` tracks nothing.
      A resolver becomes the page's `load`, and the page reads it as `data`.
    - **Guards and resolvers run through `ngGuard`/`ngResolve`.** `urlTree(path)` throws
      @qat/router's redirect. The router runs guards before the URL changes, so `state.url` is the
      current URL (named where read), and `false` goes to `/`.
    - **Interceptors keep their own code.** `http.use(fn)`, with `next(req)` a promise and Angular's
      `req.clone({ url, setHeaders, params })`. `app.config.ts`'s `withInterceptors` order is kept.
    - **App initializers run before render and are not awaited.** An `EMPTY` in a converted chain
      is a promise that never settles, so the steps after it do not run, and awaiting one would block.
    - **An error by validator** (`errors?.required`) is `invalidBy(form, name, kind)`: the field
      has an error and its element's ValidityState flag. @qat/form keeps one message per field.
    - **Material:** the styled components become HTML elements with Material's class. Checkbox,
      toggle, radio group, button-toggle group, menu, tabs, table, date picker and slider become
      qat/ui or native elements. The rest is named. FontAwesome's `<fa-icon>` becomes its own
      svg-core.
    - **`--keep-unconverted`:** a component not converted in full stays Angular, mounted through
      @qat/bridge-angular (B1). The app's components its template uses stay with it, because an
      Angular template renders Angular components only.
    - **`--apply-map` edits no Angular source.** Migrate writes Qat directly, and the safe
      proposals are what the conversion makes, so `--apply-map` lists them. It differs from React,
      where the source is edited first (D260).
  - **Corpus** (data in a scratchpad, pinned, never installed; `node benchmarks/migrate/angular.mjs`;
    numbers in benchmarks/migrate/angular-*.json). Every construct met is counted. Each output's
    compile errors count too (a `.qx` through the compiler, a module through the parser).
    - realworld-apps/angular-realworld-example-app `dd99ed2` (MIT, Angular 21, 2.5k lines):
      **97.8%** (620/634). The 5 left by hand in the template are the source's `<img>`s without
      alt, which Qat refuses. Every other category is ≥ 97%.
    - ng-matero/ng-matero `d351bf5` (MIT, Angular 22 + Material, 16.4k lines): **89.5%**
      (2,740/3,061). Material 88%, RxJS 57% (router events, onLangChange, Subjects, timers),
      services 81%, third-party 0 of 60 (@ng-matero/extensions, ngx-permissions, formly).
    - jhipster/jhipster-sample-app `6b000b5` (Apache-2.0, Angular 22, 13.1k lines): **96.1%**
      (2,480/2,581). RxJS 85%, ng-bootstrap 0 of 13.
    `--keep-unconverted`: 98.6%, 95.6% and 96.4% of the rest, with 339, 2,419 and 1,977
    constructs running as Angular. `--map` takes 20–54 ms; migrate takes 112–268 ms.
  - **It runs (beyond D260's measure).** RealWorld, converted, was built (`qat compress`: 0.26 s,
    22 chunks, 7.8 kB initial JS) and driven in Chromium against the live RealWorld API, in dev and
    in the build. The feed, an article, a failed sign-in with the API's error, and a tag filter all
    work. The person's part was 5 alt texts. Running it found 14 converter bugs that compiling
    each file did not show:
    - an unattached resolver;
    - a type imported as a value;
    - a named component as a route module;
    - locals shadowing members (destructured and typed parameters);
    - a pipe instance named as its function;
    - `throwError`'s parentheses;
    - the `inject()` alias of a chained call;
    - the stylesheet import form (`.tsx` only);
    - `@qat/load` missing from package.json;
    - `query()` before the router exists;
    - `children` not among the props;
    - an `@Input` setter;
    - a self-assigned import field;
    - `signal<T>(` not seen as a use.
    All are fixed, with cases in the fixture (packages/toolchain/test/fixtures/angular-app, 16
    tests). The test converts it, adds the qat/ui components it names, and builds it.
  - **Deviations:**
    - The prompt asks for 20–60k lines; the apps have 2.5k, 16.4k and 13.1k. RealWorld is small by
      its spec, though the prompt lists it.
    - The e-commerce candidates found (Angular-ShoppingCart, angular-ecommerce) are Angular 8 and
      10 NgModule apps, not 17+ standalone. jhipster-sample-app (entity CRUD, admin, i18n) was
      taken instead.
    - `test/fixtures` is left out of the toolchain's typecheck (it is Angular source, without
      Angular installed).
- **D272 (2026-10-29) — B3 finding: a custom element's static non-string or camelCase value is its
  property.** `<vuedates-picker autoApply={true} max={5}>` was written into the template as HTML
  attributes. The parser lowercases `autoApply` to `autoapply`, which no property reads: the value
  was lost. And `max` arrived as the string "5". Dynamic values on custom elements were already
  properties. Now:
  - a static value that is not a string, or that has a camelCase name, is set as the property,
    typed;
  - its attribute is written too, kebab-cased (`auto-apply=""`, `max="5"`). The server's HTML has
    it, and so do a bridge's observed attributes. ssr.spec caught the first version, which dropped
    the attribute, so a server-rendered React remote lost its `max`.
  - Global attributes (`id`, `class`, `slot`, `part`, `hidden`, `role`, …), `aria-*` and `data-*`
    stay attributes only.
  The bridges' shared element (@qat/bridge-react's `define`, used by Vue and Angular too) ignores
  an attribute that repeats a number or a boolean already set as the property. Upgrading an element
  delivers its template attributes after the property, and they had overwritten the typed value
  with its string. Shell side 777 B (≤ 1 kB). Test in jsx.test.ts.
- **D273 (2026-10-29) — Phase 10 B3: Vue and Angular remotes, their runtime once per framework.**
  - **A remote qat builds** (`framework: 'vue' | 'angular'` without a `build` of its own tooling;
    packages/toolchain/src/federation-bridged.js):
    - each expose is the component behind its bridge's remote adapter: @qat/bridge-vue/remote,
      258 B; @qat/bridge-angular/mount, 530 B, with one zoneless application for every Angular
      remote on the page;
    - Vue SFCs are compiled with the remote's own `vue/compiler-sfc` (script setup, scoped styles);
      Angular components with B1's JIT path until D269; an expose's CSS is added by its module;
    - the runtime (vue and @vue/*; @angular/*, rxjs, tslib) and the bridge are left external and
      built once into `assets/shared/`: the closure of what the exposes import, each package's
      entries;
    - `qat.json` declares that runtime `shared`, `singleton: true`, with its `gzip`;
    - props and events are inferred from the component (Vue's defineProps/defineEmits or options;
      an Angular class's input/model/@Input/output/@Output), unless declared, and go into `qat.json`
      and a typed `custom-elements.json`.
  - **The boot gives every remote's `shared` to the import map**, not only Qat remotes'. So two Vue
    remotes load one Vue (the highest version), and another major is a `QatFederationError` naming
    both. This replaces the Phase 5 rule "framework remotes share nothing". A remote built by its
    own tooling (the Angular CLI one, the React one) declares nothing, so it still carries its own,
    and it gets its own row in the report. @qat/federate went 1,954 → 1,947 B: the condition was
    removed.
  - **A shell's shared build keeps every framework runtime import external** (`FRAMEWORK_RUNTIME`),
    including in the core-trimming scan. The first run bundled Vue and Angular into the shell's
    `@qat/bridge-*` modules, and the remote's adapter then ran on the shell's copy: NG0203 and Vue's
    `ce` of null. A shell that depends on Vue or Angular itself shares them as singletons too.
  - **The cost:**
    - `qat federate shell` reads the remotes' `qat.json` and logs each framework's runtime once,
      with the remotes that share it;
    - `--analyze` adds a "framework remote" table;
    - `report.json#bridges` gets the rows.
    On the example: Vue 52.52 kB, shared by vuedates and vuewidgets; Angular 366.86 kB for
    ngorders, its JIT compiler 163 kB of it. A shared runtime keeps each package's whole entry, so
    Vue shared is 52.5 kB where one component bundled alone was 32 kB (B1).
  - **The contract:** `qat check` on a shell writes `remotes.d.ts` from each remote's
    `custom-elements.json` (`interface QatRemoteElements`, a new global hook in qat's JSX types,
    `RemoteElement<props, events>`). A wrong prop type, an undeclared attribute or an undeclared
    event is a TS error in the shell. The remote's own types become their outline (`Order[]` →
    `any[]`), and a prop or event declared without a type is `any`.
  - **HMR through the host:**
    - in `qat dev`, a bridged remote serves each expose as a wrapper (`/@qat/expose/<name>.js`)
      that mounts the newest component;
    - the component module ends with a footer that registers it and remounts the expose's
      instances (props kept) when a newer version runs;
    - the HMR server treats that module as its own boundary, kind `module`, through a new
      `decorate` hook so the footer is in the code it records;
    - the dev manifest shares the runtime from the remote's dev server as singletons.
    An edit to the Vue SFC remounts it in the shell without a reload, and the shell's state stays.
  - **SSR is `fragment` only:** `qat check` refuses `ssr: 'import'` for a bridged remote
    (`QX-FEDERATION-SSR`), so no runtime byte is added. In a server-rendered page the server writes
    the element with its attributes (D272) and the browser renders the component. No Vue or Angular
    fragment server is built for bridged remotes (open).
  - **The example** (examples/federation) gains three remotes and a `/bridged` page:
    - vuewidgets: a Vue SFC;
    - vuedates: @vuepic/vue-datepicker, third-party;
    - ngorders: an Angular standalone component on Material's table.
    e2e:
    - bridged.spec, 5 tests: one runtime per framework; Vue props, events and a re-passed shell
      signal; the third-party picker with v-model and its CSS; Angular Material's input and output;
      a second Vue major stopping the boot;
    - a Vue HMR test in the dev config;
    - built 20/20, dev 7/7, devtools 1/1.
    The devtools config's first server is now the devtools shell. `build.js` answers remotes'
    `qat.json` on their ports while it builds, so a remote listed first looked ready too early.
    That race predates B3 and now lost every time. Tests restated for the new rule: angular.spec
    (the import map's Angular is ngorders' only; the CLI remote declares `shared: {}`), plan.test,
    and federation.spec, whose `/react/` regex matched `@vue/reactivity`.
  - **No new third-party package:** the lockfile gained importers only, with versions installed
    in B1 (age check: 0 added).
- **D274 (2026-10-29) — D269 done: Angular ahead of time in `qat compress`.**
  packages/toolchain/src/angular-aot.js does what the Angular CLI's build does:
  - the app's Angular components are compiled by ngtsc (`@angular/compiler-cli`'s program), in
    full and in one program, made on the first one the build meets; template errors stop the build
    with Angular's diagnostics;
  - packages published partially compiled (Material, the CDK: `ɵɵngDeclare*`) are linked by
    Angular's linker. Its Babel plugin runs on @angular/compiler-cli's own @babel/core, so nothing
    is installed;
  - `@angular/compiler` resolves to an empty module (the island's side-effect import included),
    and `ngJitMode` is false.
  `qat dev` keeps JIT (one file at a time). The server build keeps it too: the server never renders
  an Angular island.
  - **Gate:**
    - examples/bridge-angular's Angular runtime: **97.98 kB gzip**, from 275 kB (≤ 100 kB);
    - its route: 307.46 → 127.39 kB;
    - none of four strings only @angular/compiler has (its lexer's and parser's) is in any file of
      the build. bridges.test.ts asserts both, with a control that the strings are in the compiler.
    The example's e2e passes in build and dev (6/6 each).
  - **The federated Angular remote** (ngorders, D273) is AOT too: its component through ngtsc, its
    shared runtime linked, the wrapper without `@angular/compiler`. Its shared runtime is
    **197.72 kB** (from 366.86 kB). That is above 100 kB because a shared runtime keeps each
    package's whole entry (core alone 109 kB): another Angular remote may use any export. The
    100 kB gate is the app bundle's, as D269 set it. Federation e2e: built 20/20, dev 7/7.
  - `QX-BRIDGE-ISLAND` names the new cost ("≈ 98 kB measured, compiled ahead of time"). The
    compress log, `--analyze` and `report.json#bridges` show the measured number.
  - **docs-commands, while there:**
    - every port a documented command names becomes `--port 0`, and a later command's
      `localhost:<port>` follows to the port picked, so no fixed port (4180, 5174, 5180) is left;
    - its compress.md failure in the full suite was not a port: `writeGlobTypes` read a file
      another test had just removed (`examples/shop/test-results/contract-drift/`). Glob scanning
      now skips `test-results/` and a file that vanishes.
- **D275 (2026-10-29) — Phase 10a: the gates every output optimization passes, and (e) the snapshot
  effect.**
  - **The three gates:**
    - **The corpus** (packages/compiler/test/optimize.test.ts): each optimization has a folder,
      packages/test/test/optimize/<optimization>/. Each file there compiles differently with the
      optimization than without it, and its `meta.optimized` names the optimization. Each file of
      its `untouched/` folder compiles byte for byte the same both ways. The compiler's
      `optimize: { <optimization>: false }` option exists for these gates only; apps never set it.
    - **Model equivalence** (packages/test/test/optimize.test.ts): every corpus component is
      explored compiled with and without the optimization, with `explore(…, { model: true })`, a new
      option. It returns each observable state and the event leading from one to another, by the
      bounded search alone. "Observable" means the page (comments stripped), its fields' values,
      what waits; never the signals, which (a) and (b) remove on purpose. The two models must be
      equal. A mutant (e) that inserts a wrong value fails all three cases.
    - **Do not touch, over the repository** (scripts/10a/untouched.mjs): every component module of
      examples/*, the scale app and qat/ui (1,716) is compiled as `qat compress` compiles it and
      hashed. A snapshot is taken with the compiler before the item; after it, a module whose output
      changed must be one whose `meta.optimized` names the item. This compiler-output comparison
      stands in for the whole-build one, since an item changes only compiled output.
  - **(e) `QX-SNAPSHOT`, the effect.** A `const` holding a value taken once, shown as a child, is
    inserted once: no thunk, no effect. The `const` qualifies when its initializer only reads,
    computes and chooses (identifiers, literals, member reads, operators, conditions, templates; no
    call, function, JSX or `new`). Its thunk could only ever return that value. The diagnostic is
    9b's, unchanged. Attributes are left as they are, since (e) is about text.
    - corpus: 3 changed, 4 untouched (a derived, a const from a call, a const function, a snapshot
      in an attribute);
    - models: equal;
    - repository: 1 of 1,716 modules changed (router-cases' heavy.qx, `{name}` of
      `const name = data.kind + ' ' + data.id`), 1,715 untouched;
    - row: none (corpus only, as the prompt says).
- **D276 (2026-10-29) — Phase 10a (c): the selector in `{for}`, automatic.** A row's attribute,
  `class:`/`style:` value or `{if}` condition that is exactly `sel === item.id` becomes a call of a
  selector: either order, `!==` too. `sel` is a state, a derived or a prop; `item.id` is the row's
  item, a part destructured from it, or a plain member chain of one. One selector per signal is
  made where the list is (`(() => { const _sel$1 = selector(() => sel()); return list(…) })()`),
  owned by it, so a change of `sel` touches the two rows whose answer changes, not every row.
  - Not optimized: anything else in the expression (`sel === r.id && open`), a computed member
    (`r[key]`), a comparison outside a row or inside a handler, a component's prop. A nested list's
    item is not the outer list's.
  - **One difference from `===`, stated:** the selector compares with `Object.is`, so a `NaN` key
    matches `NaN`, and `0` and `-0` do not match. Row ids are neither in practice.
  - Zero runtime bytes: `selector` is the core's.
  - **Gates:**
    - corpus: 3 changed (class:, {if} with a destructured item, an attribute on `!==` with a
      derived), 3 untouched;
    - models: equal;
    - repository: 5 of 1,716 changed (the docs home, the checkbox in qat/ui and its two copies,
      router-cases' heavy page), 1,711 untouched.
  - **The benchmark** writes the selection as it reads (`class:danger={selected === id}`), without
    the hand-written `selector()`. It compiles to the same selector. qat-qx is now 10,323 B, with
    the `class` unit. The select-row timing and the scale app's 10k-row selection are measured in
    the batched window (Part C report).
- **D277 (2026-10-29) — Phase 10a (c) in `.tsx` too; the equivalence gate checks that it compares
  two outputs.** D276 recognized `sel === item.id` only as .qx writes it. In .tsx a signal is read
  explicitly, `selected() === id` (and an item accessor `o().value`), so the .tsx builds of the
  checkbox and of the benchmark lost .qx/.tsx parity (the parity suites caught it). The selector
  now recognizes both forms, and the .tsx benchmark writes `class:danger={selected() === id}` like
  the .qx one; both compile to the same selector again.
  - repository against D276's build: 3 changed (the checkbox's .tsx and its two copies), all
    by the selector; 1,713 untouched.
  - **The gate's blind spot, closed.** The model-equivalence test compiles through the built
    compiler (`@qat/compiler`'s dist). With a stale build both of its outputs were the old one, and
    two equal models proved nothing. It now asserts first that the item changes each corpus file.
    A mutant that never writes the merged bindings of (d) passes the old test and fails the new one.
- **D278 (2026-10-29) — Phase 10a (d): one effect per element.** Adjacent bindings of one element
  (attribute, property, `style:`, `class:`) whose signal sets are known and equal are one effect.
  The last binding's binder gets a getter that first computes the others and writes each through
  its own binder with the plain value, only when it changed. A `prev` record per group holds the
  last values (`const _prev$1 = [{}]`; a fresh object never equals a value, so the first run writes).
  - **Known set:** the expression reads only states, deriveds and props by name (in .tsx their
    explicit `n()` reads), constants, literals and operators. A call or a member read makes the set
    unknown, and that binding stays alone. Different sets stay separate effects (granularity is kept).
  - **Order kept:** the others are written first, in source order, and then the last binding. So
    `max` is still set before `value`. Only adjacent bindings merge: nothing (`bind:`, a ref, an
    event) comes between them.
  - **Two exclusions, from the binders:** a `class:` toggle is only ever the last of a group,
    because a plain `toggleClass` call cannot take its previous class off. And a binding written
    with a plain value must never hold a function, because binders take a function for a getter.
    So the others are only expressions whose value is never a function (operators, templates,
    literals, and conditions or logic over those). A bare `{n}` stays its own effect.
  - Zero runtime bytes: the binders are called as they are; `renderEffect` stays private.
  - **Gates:**
    - corpus: 3 changed (two attributes, a style and an attribute with a class last, a
      component's props with a state), 3 untouched (different sets, calls and member reads,
      non-adjacent or a bare state or a class first);
    - models: equal. A mutant that skips the writes of the merged bindings fails;
    - repository against D277's build: 6 of 1,716 changed (qat/ui's framework inspector tab,
      `aria-selected` with `tabindex` on `t === tab()`, .qx and .tsx, and its two copies), 1,710
      untouched.
  - **The row, stated before it is measured:** the js-framework-benchmark row's elements have one
    binding each (`class:danger` is the selector, `textContent={id}` is static, `textContent={label()}`
    is a call). So (d) does not change the benchmark's output: qat-qx and qat-tsx are byte-identical
    with and without it. Create 1k/10k and run-memory cannot move from (d). They are measured in the
    batched window to show that, not to expect a change. The prompt's expectation came from Solid's
    rows. Solid merges a row's bindings because it compiles `class` and `textContent` as two effects.
    Qat already emits neither as an effect.
- **D279 (2026-10-29) — Phase 10a (a): a state nothing writes is a constant; QX-STATE-NEVER-WRITTEN
  in `qat check --unused`.** A `state` (or a `shallow`) that nothing in its module can write compiles
  to what the fix-it would write: `const x = init`, read as a plain value. A literal constant folds
  into the template (`<h2>Menu</h2>`, `title="Menu"`), so its effects are gone too. In .tsx its reads
  `x()` become `x`, and the JSX layer folds them the same way, so .qx/.tsx parity holds.
  - **Write paths (any one keeps the signal):** an assignment or update (`=`, `+=`, `++`), a
    destructuring or `for…of` target, `bind:` on it, `ref={x}`, `ref(x)` (the signal handed on),
    `expose(…)` or `store(…)` around it, or an export (`export let`, `export { x }`). In .tsx,
    anything but an explicit read `x()` hands the signal on.
  - **Deep states never qualify.** A deep state's value can change in place through any alias
    (`const first = list; first.push(…)`), and following aliases is not this item. So only states
    whose value is never a mutable object qualify: a primitive literal, a primitive-only type
    argument (D36), or a `shallow` (in-place changes of a shallow value notify nothing either way).
  - **Off in dev and recording builds unless asked** (`optimize: { constState: true }`). There,
    devtools edits (`restore(patch(id, v))`) and qat/test's golden() write registered states, an
    indirect write path. The equivalence gate asks for it, so it explores (a)'s real output.
  - **The diagnostic belongs to the `check --unused` family**, as the prompt files it. It is
    reported by `qat check --unused`, as kind `state`, certain, with the compiler's fix-its in
    `--json`: "make it `const x`" (the type argument kept as an annotation; in .tsx the reads lose
    their `()`), plus "remove it" when nothing reads the state. A plain compile does not warn.
    The compiler emits it when asked (`unused: true`). Every compile would otherwise warn on code
    that declares a state before its writes exist: the editor, eslint and `qat check` alike. The
    round-trip test checks the fix-it: the fixed source compiles to the output the build already
    gave. `// qat-ignore state-never-written` silences it (the shop's HMR matrix subject).
  - **The rest of the compiler follows the constant.** A constant has no program-graph node, and
    an element it alone filled is static. The closure lint (QX-REACTIVE-ARG) and QX-SNAPSHOT no
    longer fire on it: a constant cannot go stale. QX-INVARIANT-UNMODELED counts it as modeled,
    like a literal. (f) reads this from graph.json: a prop passed such a constant is static.
  - **The test corpora.** Many fixtures declare a state as "the reactive value" and never write
    it. The compiler corpus harness and the program-graph helper turn (a) off, with the reason
    stated where they do. Six fixtures got the write they lacked (api, modes, protocol, output's
    blocks sample, eslint's warn.qx, the LSP impact file). (a)'s own tests turn it on.
  - **Gates:**
    - corpus: 3 changed (a string in text and attribute, a typed state choosing a branch, a
      shallow list and a module-level state), 3 untouched (written four ways; handed on, exposed,
      in a store; deep, aliased, exported);
    - models: equal. A mutant constant fails;
    - unit: 27 (positive, negative, the recording default, `--unused`-only, fix-it round trips);
    - repository against D278's build: 1 of 1,716 changed (the shop's likes, `label`), 1,715
      untouched. One never-written state in the whole repository: real code writes its state.
  - **The row (sizes, not timings):** `qat compress` with (a) and without it. Shop: 74,992 →
    74,977 B raw (−15 B), 35,775 → 35,774 B gzip (−1 B), all in the home chunk where Likes is.
    Admin: byte-identical (it has no such state). The row is small because the repository's code
    writes what it declares. (a)'s value is in the code it meets elsewhere, and in what (f) builds
    on it. Shop e2e: build 22/22, dev 34/34 (the HMR matrix renames `label`: dev keeps its signal).
- **D280 (2026-10-30) — Phase 10a (f): cross-component constancy, from every call site.** Before its
  build, `qat compress` reads every component's call sites (static-props.js, the program graph of
  each file through the incremental cache). Each prop as passed is one of three things: a value
  that never changes (a literal, a constant, (a)'s constants included), the enclosing component's
  props it is computed from (`label={props.label + '.183'}`), or anything else (may change). A
  fixpoint runs down the tree. A prop is static when no site passes it a changing value: either
  directly, or through a prop of the parent that changes. The child then reads it once:
  `insert(el, props.label)`, `attr(el, 'data-depth', props.depth ?? 0)`, no effect. Destructured
  props and `props.x` reads both count.
  - **Off where the graph cannot see every use:**
    - a component a route renders (a route table names pages as strings: every relative string
      in a plain module takes its target off);
    - a module imported lazily, or imported or re-exported by a plain .js/.ts module;
    - a federation expose;
    - a component used as a value (`<Dynamic component={C}>`, `define()`, `{ C }`);
    - a spread at any site;
    - .tsx (compiled on its own terms) and files with a bridge or a `define(`;
    - a component no site renders.

    `children`, `bind:` and function values are never static.
  - **Incremental:** what the plan reads of a file (its graph, or a plain module's specs) is kept
    by the file's digest. An unchanged file is neither read nor compiled for the plan, and the
    incremental tests still see "no change compiles nothing; one change compiles one". A changed
    file is read once per build: `inc.source()` now answers each file once per build, so the plan
    and the transform share the read. The plan's analysis compile of a changed file is not counted
    among `compiled` (it makes no module).
  - **Where the data lives:** each file's graph carries `sites` and `values` (FileGraph). graph.json
    does not (its schema is strict and published; the linker copies nodes and edges only). The
    prompt's "from graph.json" is read as "from the program graph graph.json is made of". The
    compiler takes the plan as `staticProps` (component → the props some site passes a changing
    value). Without it nothing changes, so per-file builds, dev and tests are byte-identical.
  - **The server build gets the same plan.** Found by admin's e2e, not by the equivalence gate.
    The server compiled Button without the plan, so `{props.iconEnd}` was a range there, which the
    resumed client (static) never claimed. Every later node of the row went out of step: one button
    landed inside another (axe: nested-interactive). The server transform now passes the client's
    plan, and admin is 5/5 again. The rule: the server and the client must compile a resumed
    component the same way.
  - Zero runtime bytes.
  - **Gates:**
    - corpus: 3 changed (literals at every site; constancy two levels down; one static prop beside
      one passed a state), 2 untouched (a prop passed a changing state at one site; a spread, a
      component used as a value, a page's own props). plan.json is the plan the gates compile
      with, and a toolchain test checks that static-props.js makes exactly it;
    - models: equal. A mutant that makes every prop static fails (mixed.qx);
    - plan: 8 toolchain tests (across files; off for a route, a plain module, lazy, a value, an
      expose, .tsx, an unrendered component);
    - repository, per file: 0 of 1,716 changed (the plan only exists in a build);
    - e2e on builds: docs 123/123, admin 5/5, shop 22/22.
  - **What the plan finds:**
    - scale app: 300 of 1,301 components eligible (the 1,000 pages are route-rendered), 599
      static props over 3,295 sites;
    - docs: 71 of 208 eligible, 159 static props;
    - admin: 23 of 35, 32;
    - shop: 3 of 27, 1.
  - **Sizes:**
    - /ui/date: 39,458 → 39,436 B gzip in its route's chunks (−22 B). The site's first-load
      metric (size.spec) is 62.6 kB code. (f) is not the path to ≤ 50 kB; the 10b route-data split
      is.
    - Scale-app create and memory, and compress's cost of the plan (cold and warm), are timings:
      the batched window.
- **D281 (2026-10-30) — Phase 10a (b): a derived with one reader is its body, there.** A `derived` read
  in exactly one place is inlined into that reader: `insert(el, () => (price() * qty()))`, one node
  instead of two. Its statement goes. The reader must sit where a binder compares what it gets:
  an element's attribute (`class:`, `style:` too), an element's child, an `{if}` test or a `{switch}`
  value, never inside a function. There the memo's only other effect, fewer evaluations, cannot be
  seen. The body must be cheap and pure: reads (members with a literal key), operators, conditions,
  templates; no call (in .tsx, explicit reads `n()` only). Both forms compile the same.
  - **Kept:**
    - two readers; a call in the body;
    - a reader in an effect or a watch (the memo's equality decides when those run, and without it
      they would run more);
    - a reader in a handler;
    - a component's prop (a getter the child may read anywhere);
    - an exported derived;
    - a body name that another binding of the file shares (a row's item could shadow it at the
      reader).
  - **Off in dev and recording builds unless asked**, as (a) is: devtools shows a derived by name.
    The corpus harness and the program-graph helper turn it off for their fixtures, which
    read their deriveds once.
  - Zero runtime bytes.
  - **Gates:**
    - corpus: 3 changed (a text child; an `{if}` test and an attribute; members and a condition),
      2 untouched (two readers, a call, an effect, a handler, a component's prop; a shadowing row
      item). Plus unit cases for .qx = .tsx, exported, and the recording default;
    - models: equal. A mutant that inlines a wrong value fails all three;
    - repository against D279's build: 301 of 1,716 changed (each scale-app component's
      `title = derived(`${props.label} (${total})`)` read once in its `<h3>`, and the docs home's
      Bill), 1,415 untouched;
    - e2e on builds: docs 123/123, shop 22/22, admin 5/5.
  - **The row:** the shop's node count is unchanged: it has no derived that qualifies (its
    deriveds have calls or several readers). On the scale app, 300 computeds fewer at creation,
    one per component instance kind. What that buys in create time and memory is measured in the
    batched window, with (f).
- **D282 (2026-10-30) — Phase 10a's measured rows (the owner's idle window), and (f)'s cost in
  `qat compress`, made smaller.** One run, `sh scripts/10a/window.sh`, load average 2–4. The
  "before" builds are the commits themselves (git worktrees), building the same scale app.
  - **js-framework-benchmark** (15 runs, medians; `qat-qx-10a-off` is the same .qx app with every
    10a item off):

    | row | qat-qx | qat-qx-10a-off | qat (hand-written) | solid | qat-qx / solid |
    |---|---|---|---|---|---|
    | 04 select 1k | 0.54 ms | 0.94 ms | 0.53 ms | 0.52 ms | 1.029 (10a off: 1.800) |
    | 01 create 1k | 16.65 ms | 16.81 ms | 16.79 ms | 16.11 ms | 1.034 |
    | 07 create 10k | 173.0 ms | 170.0 ms | 172.5 ms | 169.1 ms | 1.023 |
    | 22 run-memory | 3.131 MB | 3.004 MB | 3.137 MB | 2.920 MB | 1.072 |

    - (c): the selection written as it reads costs 0.54 ms, as the hand-written selector does,
      and 0.94 ms without (c) (−43 %). "Below 0.59 vs Solid" is **raised, as measured**: in this
      window the unchanged hand-written qat is itself at 1.010, so the 0.59 of the earlier window
      does not reproduce. Selecting is at Solid's speed, ±0.03 ms.
    - (c)'s price: the app takes the core's selector unit, 10,034 → 10,323 B (+289 B in the app,
      no runtime byte). Run-memory is 3.004 → 3.131 MB (+4 %): a selector keeps a subscription per
      key, where a row effect kept one closure.
    - (d): the output is byte-identical (D278), and create 1k/10k and run-memory sit within noise
      of the 10a-off build. As stated beforehand, they cannot move.
  - **Scale app** (scripts/10a/scale.mjs):
    - (c) a 10k-row table's selection: **1.47 ms → 0.006 ms** per selection (16d0899, before
      (c) → HEAD; median of 20 batches of 50).
    - (f) + (b) /p500 (the header's 300-component subtree), median of 7:

      | build | script | JS heap after GC |
      |---|---|---|
      | before (f) (810ddd5) | 54.4 ms | 7,547 KB |
      | (f) (7c6f363) | 50.9 ms (−6.4 %) | 6,990 KB (−7.4 %) |
      | (f) + (b) (HEAD) | 49.2 ms (−9.6 %) | 6,886 KB (−8.8 %) |
  - **(f)'s cost in `qat compress`, found by the window and made smaller** (algorithm first):
    - In the window, cold went 3,827 → 5,471 ms (+43 %) and warm 656 → 695 ms. The plan was
      compiling every component a second time.
    - Now the plan compiles a component as the build does (the same options and cache, so the
      build reuses it; `compileQx`, shared by both). Only the files the plan gives static props
      compile twice: on the scale app, the 300 components. The plan also keeps, per file and by
      digest, only the part of the graph it reads (exports, components, sites, values, lazy
      imports), so an unchanged file costs neither a compile nor its graph's parse. The one-file
      test now says it: an edited component the plan gives static props compiles twice.
      A build keeps its own fresh results: the cache's copy has no source map, and the
      core-trimming report places its findings by the map. units.test caught the transform taking
      the map-less copy after the plan.
    - After both, interleaved with the before build (3 pairs; load 6–8, a browser and Spotlight
      busy):

      | build | before (f) | HEAD |
      |---|---|---|
      | clean | 3,850–4,340 ms | 4,340–4,930 ms (about +13 %) |
      | no change | 550–610 ms | 600–650 ms (+30–90 ms) |
      | one file | 590–620 ms | 650–700 ms (+30–110 ms) |

      **Raised, as measured.** The one-file gate (≤ 0.5 s, D193's 0.41 s on a quiet machine) cannot
      be judged at this load: the before build reads 0.6 s too. From 0.41 s plus this delta it
      would be about 0.45–0.48 s. To confirm on a quiet machine (10b's first window). What is left
      is the route table's ~1,000 page strings, resolved on the file system each build. Cached,
      they could leave a newly added page's component eligible, so they are not cached.
  - **`qat check --explore`** (D262's ≤ 15 s per component; on this machine, as the CI runner's
    proxy): shop checkout 4.5 s (22 states). Admin orders reaches the explorer's time cap,
    15.1 s ("capped: time", 274 states): it is at the cap, as D261 found. Its remedy, write-set
    pruning, is deferred by the owner.
  - **/ui/date:** 39,458 → 39,436 B gzip in its route's chunks with (f); first load 62.6 kB
    (size.spec). The ≤ 50 kB gate is 10b's, with the route-data split.
- **D283 (2026-10-30) — Phase 10a closed: tag `phase-10a`; carry-overs to 10b.** The six items:
  (e) D275, (c) D276–D277, (d) D278, (a) D279, (f) D280, (b) D281; the rows in D282. Each has its
  own commit, a change corpus and a do-not-touch corpus. Each passed the model-equivalence gate,
  hardened in D277 to check that the item changes its corpus, with a mutant per item that fails
  it. The deterministic build is identical outside the corpora (1,716 modules). Zero runtime bytes;
  frozen packages unchanged. Full suite 211 files, 4,858 tests; docs 123, admin 5, shop 22 e2e on
  builds.
  - **To 10b, as the prompt lists:**
    - the route-data split by reader, with /ui/date ≤ 50 kB (today 62.6 kB first load; (f) gave
      −22 B there);
    - `mode: 'auto'`;
    - PGO (`compress --profile`);
    - incremental collection operators on `derived`.
  - **To 10b, what (f) could not do without a profile:**
    - pages: a route renders them, so their props (route data, params) are the router's. A route
      profile could show the data a page actually gets;
    - components used as values (`<Dynamic>`, registries) and lazy boundaries;
    - function props and `children`;
    - .tsx components;
    - a prop static in all but a rare branch (a profile could split the component).

    (a)'s deep states (alias analysis) are 10b's too.
  - **Open, measured or seen:**
    - the one-file compress gate (≤ 0.5 s) under (f), to confirm on a quiet machine (D282:
      ≈ 0.45–0.48 s by the delta, unjudgeable at load 6–8);
    - the select-row baseline: 0.59 vs Solid did not reproduce in this window even for the
      unchanged hand-written qat (1.010);
    - the explorer at its cap on admin orders (15.1 s, D261's write-set pruning, deferred by the
      owner);
    - one full-suite run (load 6–8) where bundle-compress's determinism test hit an ENOENT in its
      own .qat-det-* folder. Not seen again in the next run: logged, not explained (A1's rule).
- **D284 (2026-10-30) — Phase 10b B1, first part: what nothing has opened yet is not in the first
  load. `/ui/date` 62.6 → 49.9 kB, every qat/ui page ≤ 50 kB.**
  - **The mechanism (compiler + the plan, automatic).**
    - Each call site in the program graph records its tag and whether it is *closed*: inside an
      `{if}`'s first branch whose test is a state that starts falsy and is written only inside
      functions. Such a branch is closed at setup and on the server.
    - The plan (static-props.js) finds the *closed-only* components, those every site of which is
      closed or inside another closed-only component (a greatest fixpoint, whole program). It defers
      a file's import when every tag of it there is such a site.
    - The compiler (`deferred`) then drops that static import and renders the tag as a getter over a
      module-level loader (`import()` once, its module held in a signal). The component comes when
      its module does: its code and its CSS are a chunk of their own.
    - The server compiles with the same plan, so the markup matches what the client resumes.
    - No runtime byte: the core's `signal` and `untrack`, and a dynamic import. The prompt's "Phase 7
      `lazy({ on })` mechanism" was only ever reserved (`NOT_AVAILABLE`). This is its first use, and
      it is automatic, not an API.
    - In docs it defers Select in the calendar, the Calendar in the pickers' popups, and Listbox in
      Select's and Combobox's panels.
  - **What else it took, each measured:**
    - **qat/ui:**
      - `<Calendar>` is its own module, `date/calendar.qx` (+ .tsx). `firstDay` and `weeks` moved
        with it; `today` and `cap` moved to days.ts.
      - date.qx no longer imports select's, listbox's and menu's stylesheets, and select.qx not
        menu's: each comes with its component.
      - A copy-installed library, so the import path of Calendar moved. custom-elements.json was
        regenerated.
    - **@qat/ui/intl-load-az:** the toolchain imports it (not intl-az) into the modules that read
      the registry. An az page awaits the words before those modules run, as before; a page
      switching to az loads them then; an English page pays only the loader. Shop /checkout
      −1.2 kB.
    - **The planner:** a split point every importer of which holds a module statically does not
      count in that module's route set (it is loaded first). The plan cache key now carries the
      planner's version (`PLAN_VERSION`): a changed planner made its plans again only after that.
    - **The manifest** keys a module outside the app by package (`@qat/ui/intl/az.js`), not by a path
      from the app. The determinism test caught the path differing with the app's depth.
    - **Docs site:**
      - the palette's search code loads with the palette's index;
      - the code blocks' listeners load on the first pointer or focus in a block (`html.js` stays
        eager, so Copy shows as before);
      - site.css is split, rule for rule, into home/play/benchmark stylesheets that only those
        pages load: 30.7 → 20.1 kB raw. Only rules that can match no other prerendered page moved;
        `@media` rules moved with their group, keeping cascade order. A computed-style snapshot of
        12 routes at three widths is identical before and after.
  - **The table (first load: HTML, CSS, JS on the wire, without the page's own content and fonts):**

    | page | before | after |
    |---|---|---|
    | /ui/date | 62.6 kB | 49.9 kB (49,902 B) |
    | /ui/select | 53.8 kB | 46.5 kB |
    | /ui/listbox | 53.5 kB | 46.3 kB |
    | /ui/dialog | 51.0 kB | 47.4 kB |
    | /ui/form | 50.4 kB | 46.8 kB |
    | /ui/command | 50.0 kB | 46.1 kB |

    Every other qat/ui page lost about 2.7–3.5 kB. Shop: every route smaller (−5 B to −1.2 kB);
    admin 31,503 → 30,576 B. /ui/date's margin is 98 B.
  - **Not yet, in B1:** the seed partitioned per component and route data deferred to the first
    interaction (the seed is the document's, which the first-load gate does not count), and code
    "below the fold" (that needs layout; only closed overlays are known statically). The
    model-equivalence gate for deferral: a deferred component renders a tick later by design, so
    a model compares after its load. To come with the data part.
- **D285 (2026-10-30) — The automatic deferral is `lazy({ on })`'s implementation; Calendar and
  Combobox are components of their own.** The owner accepted D284.
  - **`lazy`** stays a reserved word with no API. What it was reserved for, "a component loaded when
    it is first needed", is D284's deferral from the graph. docs/compress.md now says so
    ("On first render": what is deferred, why, its compiled form, a compiled example), and no doc
    names `lazy()` as a split point. The README's reserved words say what `lazy` is.
  - **Calendar's own folder** (accepted path change): `components/calendar/` (calendar.qx, .tsx,
    calendar.css with the month's and the header selects' rules, which left date.css). date.qx
    imports it from there. It has its own docs page, `/ui/calendar` (`qat add calendar`), its own
    keys, and its own entry in custom-elements.json (`components/calendar/calendar.qx`).
  - **`qat add --update` names what moved:** an export that left one of the app's copied files for
    another file of the same update is reported first ("Calendar: moved from src/ui/date/date.qx to
    src/ui/calendar/calendar.qx — import it from there"), then the new files ("new in qat/ui"), then
    the diffs. Tested on an app holding phase-10a's date folder.
  - **Combobox, the same way:** with Calendar inline on its own page, /ui/calendar loaded select.qx
    whole, Combobox included: 50.3 kB. `components/combobox/` (+ .tsx, combobox.css with the chips)
    now holds it, and a page with a `<Select>` alone loads neither. Its own docs page `/ui/combobox`;
    the select page shows Select. Importers updated: the docs' select and listbox examples, the
    gallery, the test cases.
  - **Every qat/ui docs page ≤ 50 kB, measured:**

    | page | first load |
    |---|---|
    | /ui/date | 49,272 B |
    | /ui/calendar | 49,111 B |
    | /ui/dialog | 47.2 kB |
    | /ui/combobox | 45,672 B |
  - **`qat check --impact` builds the past with the past's packages.** Its worktree linked the
    checkout's node_modules whole, and pnpm's workspace links in there point at today's packages/.
    So the docs at b8fb243^ copied today's qat/ui and failed (their select example imports
    Combobox from select.qx). Each node_modules folder is now linked entry by entry, and a workspace
    package resolves to the worktree's own packages/<name>. This was latent since --impact existed:
    no earlier change broke a past build.
- **D286 (2026-10-30) — Phase 10b B1, second part: the seed holds what the page cannot read back.
  Zero bytes in @qat/resume and @qat/server.** The owner chose to pay inside those packages rather
  than raise their limits. It turned out to cost them nothing: both sides are compiler output.
  - **What leaves the seed:** a route-data path that the page's (or layout's) default component
    reads only as an element's whole `innerHTML` or `textContent`. That is the program graph's
    `dataOmit` (`<article innerHTML={data.html} />` → `html`; the qat/ui layout's `source` and
    `addCode`). A path stays when it, its parent or `data` itself is read any other way: passed
    on, spread, in a template, a computed key, a component's prop.
  - **The server** (its route table, `seedOmit`): the level's load result keeps those keys and
    makes them not enumerable (`__qat_hide`, inline in the compiled table). The render reads them;
    the seed's JSON skips them. A streamed level (`stream: 'deferred'`) keeps all, since its data
    arrives before its DOM.
  - **The client** (`domData`): the binding becomes `() => (data.html) ?? el.innerHTML`. On resume
    the value is what the server wrote, so nothing is written. A later navigation loads the whole
    data, as before. If a claim ever fell back to a fresh render (a mismatch, itself a bug), such
    an element would be empty; recorded, not hidden.
  - **Measured (docs, prerendered):**

    | page | HTML gzip | seed gzip |
    |---|---|---|
    | /reactivity | 29.0 → 23.2 kB (−20 %) | 7.9 → 0.5 kB |
    | /ui/date | 20.4 → 19.6 kB | 2.5 → 0.8 kB |
    | / | unchanged | unchanged (its data is passed on whole: `ships(data)`) |

    The first-load gate (which counts code, not the document) is unchanged by this part.
  - **The deferral's equivalence gate** (the owner: observable output, not timing). The
    optimize corpus has `deferred/`: a closed-`{if}` component in `parts/` and a `deferred.json`.
    The gate loads the deferred module with the rest, so the deferred render lands inside the
    explorer's settle: the same model. A mutant that renders it with other props fails. `deferred`
    is an `optimize` switch for the gates.
  - **Also fixed:** the code blocks' first hover was lost once their listeners loaded on it (D284);
    it is replayed. The landing test caught it.
  - **Not in B1, stated:** "below the fold" needs layout, which no static view of the program has.
    It is carried to the profile (B4: `component visible ratio`).
- **D287 (2026-10-30) — Phase 10b B2: `static()`, build-time evaluation.**
  - **In .qx:** `static(() => …)`. `static` is a strict-mode reserved word, so no JavaScript parser
    reads it as a call. The scanner writes it `_qstat` (same length, positions kept) where an
    expression starts and a `(` follows, and the compiler knows that name as the macro. A member
    `o.static(`, a class's `static` and strings stay as written. `static` joins the reserved words.
    .tsx has no `static()`: the name cannot be an identifier there.
  - **The compiler** finds each call (`meta.statics`: an id hashed from its code and imports, the
    function's code, the imports it reads). It refuses what cannot run at build:
    - `QX-STATIC-RUNTIME`: a browser-only global (`window`, `fetch`, `localStorage`, …);
    - `QX-STATIC-FREE`: a value of the file;
    - `QX-MACRO-ARGS`: anything but one function without parameters.

    Given the results (`statics`), it writes each literal in place of its call, drops imports
    only resolved calls read, and makes the binding a `const` holding that literal. A string,
    number, boolean or null folds the `{if}`/`{switch}` it decides (B2's branch fold: only the
    chosen branch is emitted, no `branch()`). Without results (a test, the playground), `static(f)`
    is `f()` at run time: the same value.
  - **The toolchain** (static-eval.js; static.js stays `--static`'s prerender): each call's function
    and imports are bundled (esbuild, .qx compiled, packages external) and run in a worker. It is
    stopped after 5 s. The value is checked and written as a literal: JSON, NaN/±Infinity/−0,
    bigint, Map, Set, Date, typed arrays. A function, a class's instance or a cycle is
    `QX-STATIC-VALUE` with its path (`the result.run`).
    - Results are kept by the bundle's hash, in memory and in the incremental cache.
    - `qat compress` knows by a file's digest whether it has static() calls and then always runs
      them (cheap when nothing changed), so an import a call reads changing recompiles the file.
    - The server build runs them too, so its markup is what the client resumes. `qat dev` runs them
      when the file changes.
  - **Corpus:**
    - toolchain: a menu from routes (literal, imports gone), an i18n table (a Map from JSON), a
      config object (Date, Set, Uint8Array, NaN, −Infinity), values no literal can be (a function, a
      URL instance), a runtime global and a file value, a branch fold, the fallback, the 5 s stop,
      the cache;
    - compiler: the macro, the scanner's limits, arguments;
    - equivalence: `optimize/static` (`statics.json`, checked against what runStatics gives), the
      same model with and without.
  - **Applied, the bytes it removes:**
    - **docs:** the qat/ui list (`COMPONENTS`) in the site layout (sidebar and palette) and in the
      /ui index is written into those modules. The data module and its chunk are no longer loaded:
      every page −363 B (/ 42,874 → 42,511; /docs 34,408 → 34,045; /ui/date 49,327 → 48,964); /ui
      +456 B (33,264 → 33,720), as the index holds its own copy. (Exporting the layout's copy for
      it made every page 20 B larger: a static import of the layout moves how it is placed.)
      The benchmark pages are not converted: their data comes through the docs plugin's
      `readData`, which reads a file the bundle does not hold, so its hash would not see the data
      change.
    - **admin template: 0 B.** Its nav needs `t()` and live order counts, and its other tables
      (`STATUSES`, `TONES`, `MONTHS`) are literals already: nothing there runs at build.
  - **Also:** the transition pair of the .tsx corpus now toggles its `open`. A `state(false)` nothing
    writes is a constant (10a (a)), and a constant `{if}` now folds, which took the transition away
    with the branch it was in.
- **D288 (2026-10-30) — Phase 10b B3 (cold signals): stopped, as the prompt says to — the hooks it
  needs are not in the core.** Cold signals need three things of the core:
  - a hook on a signal's read (its last read time, and a synchronous restore before the value
    returns);
  - its subscriber count ("no subscribers");
  - releasing its value without notifying.

  None is public. A signal is a closure returning `node._value`. Its observers are `node._obs`.
  Both are internal fields, and the build mangles their names (`mangleProps: /^_[a-z]/`), so
  `qat/cold` cannot reach them in a production build. The prompt: "if they do not, stop and report
  rather than adding to core".
  - **Options, for the owner:**
    - (A) add the hooks to the core (an estimated 60–100 B), paid by savings found in the core
      first, as D286 was;
    - (B) zero core bytes: the compiler routes `state()` in kept instances and `store({ cold: true })`
      to a cold-capable signal of `qat/cold` (the core's public `signal` underneath). Cold would
      then be "no read for `cold.after`", without "no subscribers", because a wrapper cannot count
      them: a deviation from the spec. A kept page's bound signals would go cold too, which is where
      most of the memory is. @qat/store would also need the `cold` option, and it is frozen;
    - (C) carry B3 to Phase 11.
  - Nothing of B3 is built. B4 follows.
  - **The owner's choice (2026-10-30): option B.**
    - The compiler emits a qat/cold wrapper for `store({ cold: true })`, with zero bytes in the
      core.
    - If cold for `keep` instances needs the frozen router, v1 is stores only and keep-cold goes
      after Phase 14. It does: a kept page's states live in instances the router's `keep` and
      qat/keep own, both frozen. So v1 is stores only.
    - The heap gate is measured in a second, short window.
  - **What is built (B3, v1):**
    - **The route** (compiler cold.ts, `coldStores`): a module whose `store({ … })` (or
      `store.scoped`, or the dev instrumentation's call passing `store` along) has a `cold` key in
      its literal gets `import { coldStore as store } from 'qat/cold'` in place of @qat/store's
      `store`, on the import's own line. Every store of that module follows. A `cold` the
      compiler cannot see (a definition in a variable) is not routed.
      - `qat dev` applies it to every served module;
      - `qat compress`, to the client build (a transform after load) and the server's;
      - @qat/store's `StoreDef` gains the `cold` option (types only: its bytes are unchanged, and
        frozen.mjs passes).
    - **`coldStore`** (qat/cold, 1.54 kB, size-limit 1.6 kB) is @qat/store's behavior re-built:
      fields, derived, batched actions, scoped, persist, devtools. @qat/store cannot take a signal
      factory without growing. Its state fields are cold-capable signals: the value in a closure,
      a core `signal` only as the notifier, which is what tools see as the field.
      - **Going cold:** a sweep every `after`/2 advances a clock; a field unread for three ticks
        (at least `after`) is put into IndexedDB as a structured clone of its raw value, one
        database per page. The next page deletes a closed page's database (deleting one an open
        page holds waits until it closes). Only a WeakRef is kept, plus WeakRefs to its
        first-level elements. The signal is not written, so nothing bound to it reruns.
      - **Restore:** while the WeakRef holds (the in-memory index), synchronously. Else from
        IndexedDB, asynchronously: the read returns a copy of the initial value and
        `pending(store)` is true; then the field is set and its readers rerun. Elements still
        referenced elsewhere are grafted back, so their identity and later writes hold. A `set()`
        while pending wins. A write in place into the stand-in is lost, and `qat dev` warns.
    - **Deviations, stated:**
      - "No subscribers" is not checked: a wrapper cannot count them. "Cold" is "no read for
        `after`", harmless because release writes nothing.
      - A field's initial value stays in memory (the stand-in needs it).
      - Never cold: what IndexedDB cannot clone, `redact` fields, primitives, a server or a browser
        without IndexedDB.
      - The snapshot mechanism is IndexedDB's structured clone, not @qat/devtools' snapshot JSON:
        the clone keeps Map, Set and Date.
    - **Devtools:** the panel's agent reads a cold-capable field with `peek()` (no read, so it
      stays cold) and lists a cold one greyed, "in IndexedDB · <size> B".
    - **Tests:**
      - packages/store/test/cold.test.ts (8), with an in-memory IndexedDB and a stub WeakRef:
        store parity; cold and an immediate restore; read keeps it hot; collected, pending, rerun;
        grafted rows with a write made while cold; release reruns nothing; write while cold; never
        cold.
      - compiler test/cold.test.ts (3: routed, the forms, left alone).
      - toolchain cold-build.test.ts (the shop's cart cold: the build's bundle and `qat dev`'s
        module).
      - no-network.test (the IndexedDB is the device's own).
    - **The gate** (scripts/10b/cold.mjs, second window): the scale app with a store of 50 pages'
      data, CPU ×4, 5 min idle; the data's share of the heap against the same store without cold
      (≥ 60 % lower), and a restore from the in-memory index ≤ 20 ms. A smoke run, 25 s idle
      (`after` 4 s), not a row: 85 % lower (381 KB against 2,476 KB); in-index 0.7 ms; from
      IndexedDB 37 ms.
    - **Carried:** keep-instance cold (after Phase 14, with the router unfrozen); cold for a
      component's `state()`.
- **D289 (2026-10-30) — Phase 10b B4: the local build profile.**
  - **The format:** `profile/v1` (@qat/schemas). Counters only: route visits and `from -> to`
    transitions by pattern, each component's rendered and ever-seen element counts, signal
    writes. No ids, URLs or values. The app's file is `qat.profile.json` (git-ignored).
  - **The producer, `qat dev --count`:** a dev-only client (client/count.js). It hooks the dev
    client's `hot.r` (the router: each route by pattern) and `hot.d` (each bound element, observed
    by an IntersectionObserver), and posts its counters to the dev server's own `/@qat/count`,
    which adds them to the file (`addCounts`). Signal writes and load cache hits are not counted
    by it: that needs the devtools registry. A profile may carry them, and `--suggest` reads them.
    `scripts/10b/profile-shop.mjs` records the shop's (`test/fixtures/shop-profile.json`).
  - **The consumer, `qat compress --profile <file>`:** `dist/report.json` gains `decisions`
    (`by`, `kind`, `target`, `applied`, `reason`).
    - The plan's, with or without a profile: `static-props` (10a (f)), `deferred` and
      `seed-omit` (10b B1).
    - The profile's: `prefetch` (most of a route's navigations go there), `lazy-visible`
      (rendered, mostly outside the viewport: B1's "below the fold"), `merge` (routes visited back
      and forth).
    - **Those three are proposed, not applied, each saying why.** Prefetch at idle would load on
      routes the profile has not seen. A server-rendered component is resumed where the server
      wrote it, so it cannot wait to be seen. A merge would put each route's code in the other's
      first load.
    - An audience build lists only what it holds: decisions of modules or routes it left out are
      dropped. The audience test caught `user-table` in the officer build's report.
  - **`qat check --suggest`** (`--profile`, or the app's file): the profile's rarely-seen
    components and never-written signals, and the states nothing writes (D279), with fix-its.
    "Loads always served from cache" needs load counters the dev client does not have yet, so it
    is not listed.
  - **The rule,** on docs/vitals.md and docs/compress.md: Qat never sends data to Qat; any endpoint
    is the project's own; production collection is opt-in, identifier-free, counters only. The
    count client posts only to its own dev server.
  - **The gate:** on the shop with the recorded dev profile, every route's initial chunk set and
    size equals the build without it (none grows), and report.json carries both kinds of
    decision with their reasons (profile.test).
  - **Not done, stated:** applying `prefetch`, `merge` and `lazy-visible`; ordering `derived`
    evaluation by frequency (the runtime evaluates a derived when it is read, so an order would need
    a scheduler, and the core is frozen); the profile from @qat/vitals in UAT (@qat/vitals is
    frozen; a `@qat/vitals/profile` entry is the way, a later item).
- **D290 (2026-10-30) — Phase 10b B5: `mode: 'auto'`.**
  - **What it is:** `page(p, { mode: 'auto' })`. `qat compress` chooses the route's render mode at
    build (packages/toolchain/src/auto-mode.js) and writes it in the built route table in place of
    the literal. The client build, the server build and `needsServer` all see the chosen mode.
    `dist/report.json`'s `decisions` carry each pick (`by: 'graph'`, `kind: 'mode'`,
    `target: '/path → mode'`) with its reason, and `--analyze` prints every decision (B4's too).
    A route that writes its mode keeps it.
  - **The rule:** the render-mode checks of `qat check` run once, with every `auto` route as a
    server route:
    - behind a `guard()` → `'client'`;
    - a check error for the route → `'client'`, the reason naming the codes;
    - else `'server'`, or `'static'` under the static adapter (no server at run time).
  - **`check({ perRoute: true })` (compiler):** the checks reported a fault in a file several
    routes reach once, at the first route. auto would then have given the others a mode that fails.
    The gate script caught it: the shop's `session.js` reads `sessionStorage` at module scope, and
    `/contact` and `*` were picked `server`. With `perRoute` each route gets its own diagnostic.
    `qat check` itself is unchanged.
  - **`'island'` is never chosen.** The first rule picked it where `QX-SERVER-INTERACTIVE` fires
    (the check's own fix-it). Measured on the admin's `/orders`, a browser's first visit, gzip
    (scripts/10b/auto-bytes.mjs): server 30,007 B JS, island 30,790 B (+783 B), the same 13
    requests. Island's gain is resume work (INP), not bytes, and that is a timing measurement, so it
    goes to the end-of-10b window: admin `/orders`, server against island, INP and resume time. If
    island wins there, the owner decides whether auto may pick it.
  - **In `qat dev` and `qat check`** an `auto` route is a client route: `auto` is not a server mode
    until the build resolves it. RENDER_MODES and the router's `PageOptions['mode']` type include
    `'auto'`; no runtime bytes.
  - **The gate** (scripts/10b/auto-modes.mjs): every route of docs, shop, admin and the scale app
    rewritten as `auto`, 1,067 routes. The picks, written back, give 0 render-mode check errors. Every
    pick equals the mode written by hand (or the default):
    - docs: 53/53 `static`;
    - shop: 10/10 `client` (8 by QX-SERVER-DOM, 2 behind a guard);
    - admin: 3/3 `server`;
    - scale: 1,001/1,001 `client` (QX-SERVER-GLOBAL).
    auto-mode.test (4) covers each rule, the static adapter, the literal replaced, and the admin built
    with its routes `auto`: the same modes, the decisions in report.json and in `--analyze`. The
    compiler's modes corpus covers `perRoute`.
  - **Found on the way: the browser migrate build had been failing since D271.** `pnpm build` for
    @qat/toolchain failed: the Angular migration imports `../version.js` and `../migrate-ai.js`,
    which the stubs did not match, and `mkdirSync` had no stub. The test kept passing against a
    stale dist/browser/ bundle from 2026-10-20. Rebuilt, the bundle's import never settled:
    migrate.js's dynamic import of `migrate-angular/cli.js` put the parser's top-level await in an
    import cycle. build-browser.mjs now stubs that module, as it stubs `--ai`: an Angular project is
    migrated by the CLI. The browser bundle imports again; migrate-browser.test passes against the
    fresh build.
- **D291 (2026-10-30) — Phase 10b B6: incremental collection operators on `derived`.**
  - **The surface:**
    - `derived(chain, { incremental: true })`, or in .tsx `derived(() => chain, { incremental: true })`.
    - A new entry, `qat/collections` (258 B of 300): `sum`, `count`, `avg` (reducers: `xs.reduce(sum, 0)`),
      and `sortBy(xs, key)` and `groupBy(xs, key)` (stable; a null-prototype object, keys in first-seen
      order). They are plain functions, recognized by identity in a chain.
    - The chain:
      - a deep store collection: a `state([...])` or a path into one;
      - `filter`, `map` and `sortBy` stages in any order;
      - at most one end: `length`, `reduce`, `find`, `some`, `every` or `groupBy`.
  - **Where the delta mode lives: `qat/collections/delta`** (1.75 kB, its own size-limit entry,
    1.9 kB). The spec puts `sum`/`count`/`avg` in `qat/collections` ≤ 300 B and says nothing of
    where the delta-mode variant's runtime goes. A 300 B entry cannot hold it, and inlining it into
    every chain would repeat it per chain. So it is a second entry, imported only by compiled
    delta chains (as `qat/deep` is by deep states). Both are built apart: the core's bytes are
    unchanged, and frozen.mjs passes.
  - **The mechanism. The core's deep proxy cannot report the element change:** the core is frozen,
    and B3 found it has no such hook. So the change is found from outside, with the public API only:
    - Each element gets a `computed` of its record: what the stages make of it, the sort key, the
      end's own value.
    - The records are read in √n blocks, each block a `computed` that scans its records and yields
      (index, old, new) for those that changed.
    - Each stage then forwards only that:
      - the filter: entered, left, stayed, changed;
      - the position in the output, from per-block counts;
      - `sortBy`: a binary-search remove and insert, ties by index as sortBy's;
      - `find`: per-block counts of the predicate;
      - `some`/`every`: a count;
      - `groupBy`: the groups assembled again (no callback reruns);
      - `sum`/`count`/`avg`/literal `(a, b) => a + b`: an inverse;
      - other reducers (`max`, custom): the records folded again.
    - It is a graph of computeds, pull-based. It is glitch-free and lazy like any `derived`, and
      a read inside a `batch` sees the write before it. An effect-based push would not; one was
      tried and rejected for that reason.
    - Each element's node reads its own index, so an index replaced is one element's change. The
      structure (the array, its length) is one small computed: a push, a splice or a new array goes
      back through the chain as written.
  - **Where it costs:**
    - The first computation, and any of fewer than 500 elements, runs the chain as written. It costs
      what the untouched derived does, and a page rendered once (a server) never builds more.
    - The next computation builds the graph, once; again after a change of the structure. No timer:
      an idle-time build was tried first, and the explorer's model gate saw its timer as a waiting
      event the untouched component does not have.
    - Many changes at once (an in-place sort, a signal every callback reads) rebuild the stages'
      state from the records.
    - The sum's float error never accumulates: it is folded again every n changes, and on any value
      that is not a finite number.
  - **The proof (compiler incremental.ts):**
    - every callback written in place, not async;
    - one parameter (the reducer, two): the index changes with insertions;
    - it reads only its parameters, its locals, signals (state, derived, load, props, `{for}`
      accessors; .tsx's `props`), constants (`const` of a literal, 10a's constant states) and pure
      built-ins: `Math.*` but `random`, `Number`/`Object`/`Array`/`JSON` statics, string and array
      methods that do not mutate;
    - no writes outside itself, no `new`, no `this`, no `Date`.
    - A side effect that `derived` itself forbids is still QX-DERIVED-IMPURE, first.
  - **Applied when the collection is known large:**
    - `{ incremental: true }`;
    - a `state(static(…))` whose build-time array holds ≥ 500 elements (its length from the static()
      result);
    - not the profile: profile/v1 counts no collection sizes; adding them is a carry-over.
    - The runtime keeps the 500 floor regardless.
    - `optimize.incremental: false` turns it off (the model gate's "off").
  - **What is not proved or not applied is listed with its reason:**
    - `meta.incremental` → `qat check --suggest` (kind `incremental`);
    - asked for and not proved, it is also the warning `QX-INCREMENTAL-UNPROVED` (en, az).
  - **The dev shadow check:**
    - The engine calls `globalThis.__qat_shadow(result, chainAsWritten, { where, element, stage })`
      when it exists, as qat/invariant's hook does.
    - `qat dev`'s client installs it: a mismatch is `QX-INCREMENTAL-MISMATCH` in the overlay and the
      console, and the chain's result is shown.
    - qat/test installs it too: its check after an action throws.
    - A build has no hook, so no check. Numbers compare within 1e-9 relative: a sum taken in
      another order.
  - **Corpus and gates:**
    - packages/qat/test/incremental.test.ts: 44 chains (each operator; every filter transition;
      invertible and not; floats, NaN, string and mixed sort keys; signals in filter, map, key and
      predicate), each through 120 random writes:
      - price, quantity across the edge, category, flag, nested property, name;
      - push, splice, index replaced, array replaced;
      - a signal; two writes in a batch.
      Plus 6 behavior tests: one element reruns one callback; below 500 all; batch reads; the
      first computation as written; the dev check; disposal.
    - compiler corpus/incremental.test.ts: 30 chains applied, 18 left as written with their
      reasons, 4 QX-DERIVED-IMPURE, plus the option, static size, dev naming and the off switch.
    - A .qx/.tsx parity pair, byte-identical.
    - The model-equivalence gate: optimize/incremental/ has 4 components of 600 rows (report,
      sorted, groups, search), explored with and without. The models are equal, the delta mode
      ran (shadow.checks > 0), and no mismatch was recorded.
    - A mutant (the sum's inverse broken) fails 2 of 4 model gates and 9 of 50 runtime tests.
  - **The timing gate goes to the window** (scripts/10b/collections.mjs: the scale app with a
    10k-row report, delta and as written, in Chrome). A smoke run on a busy machine, not a row:
    - one price change 0.018 ms against 2.87 ms;
    - the first computation equal (ratio 1.0);
    - the build 15 ms once, against 7 ms for the chain;
    - heap +5 MB for 10k rows.
  - **Carried:**
    - collection sizes in profile/v1, so a profile can mark a collection large;
    - incremental reuse of element nodes across a push/splice (now it goes back through the chain
      as written);
    - `find` after `sortBy`, and `groupBy` assembly, are O(n) without callback reruns;
    - stores' collections (`store({ state })`) as chain sources.
- **D292 (2026-10-30) — Phase 10b closed, provisionally: tag `phase-10b`; its timed gates not
  measured — pending Phase 14.** The owner deferred both windows (scripts/10b/window.sh,
  scripts/10b/window-cold.sh) to Phase 14's measurement day. They join 10a's open rows there.
  - **Not measured — pending Phase 14** (each script is in the repo and ran once as a smoke, on a
    busy machine — those numbers are not rows):
    - B6, one price change in a 10k-row report, delta mode, ≤ 0.1 ms
      (scripts/10b/collections.mjs; smoke 0.018 ms against 2.87 ms as written);
    - B6, the first computation within 10 % of the untouched derived (smoke ratio 1.0); the graph's
      build and heap are reported, not gated (smoke 15 ms once, +5 MB for 10k rows);
    - B3, the data's share of the heap after 5 min idle ≥ 60 % lower, CPU ×4
      (scripts/10b/cold.mjs; smoke, 25 s idle: 85 % lower);
    - B3, a restore from the in-memory index ≤ 20 ms (smoke 0.7 ms; from IndexedDB 37 ms,
      reported);
    - B5, admin /orders server against island, resume and INP (scripts/10b/island.mjs; the JS
      side is measured: island +783 B). Until then auto never picks island;
    - 10a's open rows: the one-file compress gate ≤ 0.5 s under (f)
      (benchmarks/scale/compress.mjs), and the select-row 0.59 baseline against Solid.
  - **Measured and met in 10b:**
    - B1: every qat/ui page ≤ 50 kB (/ui/date 49,272 B); shop and admin first loads smaller;
      /reactivity HTML −20 %;
    - B2's, B4's (identical initial chunk sets with the profile) and B5's (1,067/1,067 picks equal
      the hand modes, 0 check errors) gates;
    - the model-equivalence gates of B1, B2 and B6, each with a mutant;
    - the js-framework-benchmark bundles are byte-identical to 10a's window, so 10a's rows stand;
    - sizes: core 4,131 B (unchanged); qat package 6,486 B (unchanged); @qat/resume 2,500 B and
      @qat/server 7,977 B (unchanged, D286 paid in-package); new entries qat/collections 258 B
      (≤ 300), qat/collections/delta 1,755 B (limit 1.9 kB), qat/cold 1,678 B (limit 1.7 kB);
    - no network call from any 10b path (no-network.test);
    - tests: 223 files, 5,085 passed, 1 skipped; typecheck, lint, size, e2e (shop, admin, docs)
      green.
  - **Carry-overs:**
    - **Phase 11:**
      - `qat upgrade`'s ledger gains 10b's items:
        - Calendar and Combobox moved to their own folders (D285: `qat add --update` already says
          so);
        - new options it may propose: `mode: 'auto'`, `static()`, `{ incremental: true }`,
          `cold`;
        - new codes: QX-STATIC-*, QX-INCREMENTAL-UNPROVED, QX-INCREMENTAL-MISMATCH;
        - the new entries.
      - The live version transition depends on B1's split: a new version's deferred chunks and its
        seed's omitted route data (read back from the server's HTML) must match the page that
        resumes, so the transition compares the plan (`deferred`, `dataOmit`) of both versions.
      - Virtualization's item (5) builds on B6's delta mode, ready as it is.
    - **Phase 12:**
      - scenarios (copy-on-write branches of the stores) must branch a cold store's fields (read
        with `peek()`; restore before branching) and reach qat/collections/delta's graph through
        the same signals;
      - `shared()` collections as incremental chain sources.
    - **Phase 13:** a `secret()` value or a `persist: 'vault'` store must never go cold: cold writes
      plain values to the device's IndexedDB. The secret provenance check should name it.
    - **Phase 14, measurement day:** the rows above. Also:
      - B4's proposed decisions applied when measured (prefetch, merge, lazy-visible) and `derived`
        ordering;
      - the profile from @qat/vitals in UAT;
      - collection sizes in profile/v1, and stores' collections as chain sources;
      - after Phase 14: cold for `keep` instances and for a component's `state()`.
