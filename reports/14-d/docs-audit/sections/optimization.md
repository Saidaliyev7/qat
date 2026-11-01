## docs/optimization.md

Non-OK: 4

| claim | where in code | verdict | note |
|---|---|---|---|
| L16-22 compiler optimizations: a `const` shown as text is inlined, `class:sel={sel === r.id}` in a `{for}` row becomes one `selector`, a `state` nothing writes becomes a constant folded into the template, a single-read `derived` is inlined | `scratch-B/opt.qx` compiled: `<u>5</u>` in the template (`k` folded), `const _sel$1 = selector(() => sel())`, `insert(_i$1, () => (sel() * 2))` (derived inlined) | OK | |
| L21 static props from every call site | `packages/toolchain/src/profile.js:31` (`static-props` decision), `CompileOptions.staticProps` (`packages/compiler/src/context.ts`) | OK | |
| L40-41 every `qat compress` decision is in `dist/report.json` under `decisions`; `--analyze` prints them | `packages/toolchain/src/compress.js:787-790`; `bundle/gate.js:75`; printed by `bundle/report.js:253-255` | OK | |
| L46 `qat dev --count` → `qat.profile.json (git-ignored)` | `dev.js:79` writes `<root>/qat.profile.json`; `init.js:39` `.gitignore` = `node_modules dist env.d.ts glob.d.ts remotes.d.ts src/routes.d.ts .env.local .env.*.local`; `templates/*/_gitignore` don't list it either | WRONG | nothing git-ignores it. Repro: `qat init app && cat app/.gitignore` has no `qat.profile.json` |
| L51-52 a profile counts "signal writes" | `toolchain/src/client/count.js:6` sends only `visits`, `transitions`, `components`; `dev.js:77-96` `addCounts` never fills `p.signals` | WRONG | `signals` in a dev profile is always `{}` |
| L60-61 `--suggest` lists "signals never written" | `profile.js:79` reads `profile.signals`, which `--count` never fills (above); what it does list is states nothing writes (static analysis, `profile.js:71`) | WRONG | the profile-based "never written" suggestion can't fire from a `qat dev --count` profile |
| L46-48 `qat dev --count`, `qat compress --profile`, `qat check --suggest` | `cli.js:191,196,197` accept them | MISSING-LIMIT | none of the three flags is in `qat --help` (`cli.js` help text), so this page is the only place they're documented |
| L53-58 `--profile` proposals: prefetch, lazy-visible, merge; proposed, not applied | `profile.js:43,48,52` (`applied: false`) | OK | |
| L65-67 `static(() => expr)` runs at build | `CompileOptions.statics` (`context.ts`), `toolchain/src/static-eval.js` | OK | |
| L68-72 `derived(chain, { incremental: true })`, 500-element threshold | `qat/src/incremental.ts:35`; compiler `macros.ts:745` | OK | the 0.02 ms figure is UNVERIFIABLE (same as reactivity.md) |
| L73-75 `store({ cold: true })`, "kept pages do not go cold yet" | `qat/cold` export; docs/state.md:80-98 | OK | |
| L82-83 test `packages/toolchain/test/no-network.test.ts` | file exists | OK | |
