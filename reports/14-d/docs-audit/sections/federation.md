## docs/federation.md

Non-OK: 3

`qat federate examples/federation/payments --out scratch-B/fed-payments` was run to compare `qat.json` with the page.

| claim | where in code | verdict | note |
|---|---|---|---|
| L11-27 remote `qat.federate.js` and a route table with `load: ({ params }) => …` | `packages/router/src/index.ts:10,37` (`load?: (args: LoadArgs)`, `({ params }) => api.user(params.id)`) | OK | |
| L33-46 `qat federate` writes exposes, `assets/shared/`, `qat.json` with `name, framework, exposes, shared{version, imports}` | `fed-payments/qat.json`: keys `$schema, version, name, framework, exposes, shared, uses, env, build`; `assets/shared/qat-*.js` | OK | the sample omits `$schema`/`version`/`uses`/`build`, which are all present; with a server entry `exposes['./routes']` is an object `{ client, server, fragment, modules }` (matches L313-314) |
| L60-78 `remote(name, path)`, `expose(name, path)`, `federate()` | `packages/federate/src/index.ts:15,51,60` | OK | |
| L109-115 `ShellEnv`, `ShellEnvValues` from `@qat/federate` | `index.ts:22,24` | OK | |
| L121 a remote can't have runtime variables, compress says so | `toolchain/src/federation.js:37` throws `a remote cannot have runtime variables` | OK | |
| L122-124 `QX-FEDERATION-ENV` error | `federation.js:338` | OK | |
| L128-132 singletons; caret below 1.0; message `qat must have one major version, found …` | `federate/src/boot.ts` `major()` (`0.minor` below 1.0), message at `boot.ts:199` | OK | the real message is prefixed `qat federation:` and ends `The app was not started.` |
| L144-153 `uses` in `qat.json`; `checkUnits`; unit message | `fed-payments/qat.json` `uses: ['context','events.delegated:click','schedule']`; `boot.ts:217,225` | OK | `checkUnits` is exported from `@qat/federate/boot`, not from `@qat/federate` (the page only describes the boot calling it) |
| L243 `@qat/bridge-vue` ≈ 0.8 kB | `packages/bridge-vue/dist/min/index.js` gzip 766 B (`scratch-B/gz.mjs`) | OK | |
| L262, L266-268 "Angular 366.86 kB gzip … includes its JIT compiler (163 kB), until its AOT build" | `toolchain/src/federation-bridged.js:21,279,314,327` builds the shared Angular runtime with `angularAot`/`angularAotPlugin`; `angular-aot.js:1-10,21-24` resolves `@angular/compiler` to an empty module and sets `ngJitMode: false` | STALE | AOT already ships for federated Angular remotes, so the JIT-inclusive 367 kB figure and the sample `--analyze` line are out of date (and the build now needs `@angular/compiler-cli`, `angular-aot.js:55`, not mentioned) |
| L219 zoneless Angular remote "about 37 kB gzip"; L261 "Vue 52.52 kB" | needs Angular/Vue installs and a build | UNVERIFIABLE | |
| L278-281 `QX-FEDERATION-SSR` for `ssr: 'import'` on a bridged remote | `federation.js:340` | OK | |
| L306-307, L325 `remote(…, { ssr: 'import' \| 'fragment', timeout })`, default 1000 ms | `federate/src/index.ts:38-49` | OK | |
| L313-323 server entry `server/routes-<hash>.mjs`, fragment server `dist/server/entry.mjs` | `fed-payments/server/{entry.mjs, routes-VP2OoWQo.mjs}`; `qat.json` `exposes['./routes'].server`, `.fragment: '__qat/fragment'` | OK | |
| L348-389 `@qat/federate/live`; `pin`; `__qat.explain('remotes')` states running/waiting/switched/kept/pinned | `federate/src/live.ts:23,37,68-69`; `boot.ts` `FederateOptions.pin` | OK | |
| L427-444 `?__qat_override=<token>&__qat_remote=…`, `?__qat_override=off`, localStorage | `boot.ts` `FederateOptions.overrides` doc comment | OK | |
| L432 `qat.federate.js` may export a function `({ env }) => ({…})` | `examples/federation` uses it; boot code `federation.js:254` | OK | |
| L448-452 `examples/federation`: `pnpm e2e` runs `playwright.config.js` then `playwright.dev.config.js`; `e2e/ssr.spec.js` | `examples/federation/package.json` `e2e`; files present | OK | |
| L126 "(B7)", L267 "(B1)", L407 "B10 keys" | — | STALE | internal phase/task labels in user docs, meaningless to a reader |
