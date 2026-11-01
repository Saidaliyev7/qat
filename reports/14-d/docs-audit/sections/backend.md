## docs/backend.md

Non-OK: 1 (MISSING-LIMIT 1)

Run: `reports/14-d/docs-audit/scratch-C/backend-check.mjs backend --sh` — the page's jsx/ts blocks written into a copy of examples/shop (as `packages/toolchain/test/docs-backend.test.ts` does), `qat check --json`, and the page's commands run there.

| claim | where in code | verdict | note |
|---|---|---|---|
| backend.md:14-15 every example type-checks inside examples/shop (`packages/toolchain/test/docs-backend.test.ts`) | packages/toolchain/test/docs-backend.test.ts | OK | Reproduced: 0 errors on the 9 written examples. (12 warnings: the Signup/Join/Header examples' inputs and `<select>` have no labels — `QX-A11Y-LABEL` — and bare text `QX-I18N-BARE-TEXT`; the page's own examples fail the a11y lint components.md describes.) |
| backend.md:19-25, 86-88, 190-192, 230-232 `qat api openapi.json --out src/contract`, `--api-drift`, `--policy`, `i18n extract` | toolchain/src/cli.js:191-193 | OK | All exit 0 in the copy (`qat api: 2 operations`; `--policy` "4 declared, 1 unused, 8 of 10 routes reachable without any permission"; extract "54 keys used, every locale has them"). |
| backend.md:27-29 `package.json#qat.api = { source, out, validate }` | toolchain/src/api.js:594-600 | OK | `validate: true` is written only when `--validate` was used. |
| backend.md:37-39 the compiler keys an operation load `['reviews.list', { id }]` | compiler macros.ts:571 (`operationKey`) | OK | Compiled: `createLoad(…, { key: () => ["reviews.list", { id: props.id }] })`. |
| backend.md:65-79 `ApiError` with typed `status`/`body` | api.js:497 (generated runtime) | OK | Type-checks. |
| backend.md:90-92 `QX-API-CONTRACT` warning in dev; none in a build | api.js:497, 524-532 | OK | Guarded by `import.meta.env?.DEV`, in `validate.ts`. |
| backend.md:96-99 `QX-FORM-UNKNOWN-FIELD` "is a compile error" | toolchain/src/api.js:630-635 | MISSING-LIMIT | It is produced by `qat check` (toolchain, from the program graph), not by the compiler: `compile()` / the dev overlay do not report it. Wording only. |
| backend.md:143, 159-160 `QX-POLICY-UNKNOWN` with nearest-name fix; `policy.d.ts` | compiler diagnostics.ts:143 | OK | docs-backend.test.ts:70-75 checks it fires on `orders.plcae`. |
| backend.md:197 `qat/i18n` runtime 600 B | size-limit | OK | 600 B / 600 B. |
| backend.md:223-228 `QX-I18N-MISSING-KEY`, `QX-I18N-BARE-TEXT` (`i18n-ignore`), `QX-I18N-DEFAULT-DRIFT`, `--defaults` | diagnostics.ts:139-142; cli.js:193 | OK | |
| backend.md:249-252 `sentry({ dsn, release })`, `otel({ endpoint, service })`, `otel({ tracer })`, `type Tracer` | report-sentry/src/index.ts:15-24, 115; report-otel/src/index.ts:18-37, 85 | OK | |
| backend.md:254 `@qat/report-sentry` 1.15 kB | size-limit | OK | 1154 B. |
| backend.md:266-268 `@qat/stack` `resolve(error)` → `{ type, message, frames: [{ fn, file, line, col, mapped, app }], cause? }` | stack/src/index.ts:14-31, 130 | OK | Exact. |
