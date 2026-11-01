## docs/components.md

Non-OK: 2 (STALE 1, MISSING-LIMIT 1; UNVERIFIABLE 2)

Run: `reports/14-d/docs-audit/scratch-C/components-examples.mjs` (card/usage, tabs/product compiled and mounted; a11y diagnostics), `ui-a11y.mjs`, `qat check` with `package.json#qat.lint` (`scratch-C/lintcfg`), `qat compress examples/bridge-vue` and `examples/bridge-angular`.

| claim | where in code | verdict | note |
|---|---|---|---|
| components.md:5-35 `children` + `slots.name` by `slot="…"` | compiler (jsx) | OK | Ran: `<header><h2>Title</h2></header>…<p>Body</p>…<footer><small>Footer</small></footer>`. |
| components.md:47-101 compound Tabs with `emits`, `shallow`, `provide`/`inject`, `Tabs.Tab = Tab`, `bind:value` controlled | examples/shop/src/components/tabs.qx exists | OK | Ran: initial `A:shown R:hidden`; click second tab → `A:hidden R:shown`, parent `tab = 'reviews'`. |
| components.md:132-137 bridge entries `@qat/bridge-vue/island`, `@qat/bridge-angular/island` | packages/bridge-*/package.json exports; compiler/src/bridge.ts:18-22 | OK | Both subpaths exported; compiler wraps with them. |
| components.md:148-152 `bridged: Vue 32.15 kB gzip for src/app.qx#VueDatePicker`; `QX-BRIDGE-ONLY`, `QX-BRIDGE-ISLAND` (info) | toolchain/src/compress.js:832; compiler/src/diagnostics.ts:84-85 | OK | `qat compress examples/bridge-vue` prints `bridged: Vue 32.15 kB gzip for src/app.qx#DatePicker (routes /)`. |
| components.md:166-167 Vue ≈ 32 kB, Angular ≈ 98 kB AOT | compress output | OK | Measured 32.15 kB and 97.98 kB. |
| (same) cost shown to the user | packages/compiler/src/bridge.ts:19 | STALE | The docs are right, but the `QX-BRIDGE-ISLAND` diagnostic the user sees still says Vue costs `≈ 20 kB` (bridge.ts:19); the doc and the build print 32 kB. React is `≈ 45 kB` there, not documented on this page. |
| components.md:161 "Streaming is not supported inside a bridged subtree" | bridge-vue/src/server.ts:8, 19 | OK | Vue SSR is a `stream: 'critical'` load. |
| components.md:144 Angular runs zoneless, one application | bridge-angular/src/mount.ts:6, 14 | OK | |
| components.md:181-187 a11y table: ALT (error), NAME, CLICK, LABEL, TABINDEX (warnings) with the listed fix-its | compiler/src/a11y.ts | OK | Ran all five triggers: severities and fix texts match (`alt=""`, `aria-label=""`, `role="button" tabindex="0"`, `tabindex="0"`). |
| components.md:189-205 Search example is clean | — | OK | 0 diagnostics. |
| components.md:207-223 `qat-ignore` in JSX braces, in script (`a11y-alt` lint name), several codes per comment | compiler/src/context.ts:295 | OK | All three suppress. |
| components.md:227-229 `package.json#qat.lint` (`off`/`warn`/`error`) | toolchain/src/cli.js:31 | OK | `a11y-name: off` removed QX-A11Y-NAME, `a11y-tabindex: error` raised TABINDEX to error in `qat check --json`. |
| components.md:179 fix-it via `eslint --fix` | @qat/eslint-plugin | UNVERIFIABLE | Not run (no ESLint config in scratch). |
| components.md:231 qat/ui compiles with none of these diagnostics | packages/ui/components | OK | 91 .qx/.tsx files, 0 QX-A11Y diagnostics. |
| components.md:232 zero axe violations in every state of examples/ui-gallery | examples/ui-gallery/e2e/axe.spec.js | UNVERIFIABLE | Playwright suite exists; not run. |
| components.md:169-170 `@angular/compiler` not in the bundle (275 kB with it) | dist of bridge-angular | MISSING-LIMIT | True for the browser chunks; the server build (`dist/server/app-*.mjs`) does contain template-compiler code (`parseTemplate`/`makeBindingParser` match). Minor: say "browser bundle". |
