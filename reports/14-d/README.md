# 14-D — Outside review of Qat (summary)

This is an outside review, judged from the docs (`docs/*.md`), the package sources and exports,
and the examples. The builders' notes were not read: DECISIONS.md, HANDOFF.md, CLAUDE.md,
SPEC-FIX.md, `qat-*-prompt.md` and benchmarks/14/. Date 2026-11-01, worktree at commit `bca2f62`,
Node 22.22.0, macOS. Nothing was committed, pushed or published. Everything is under `reports/14-d/`.

| report | scope | counts |
|---|---|---|
| [1-quick-start.md](1-quick-start.md) | a todo app from the docs (`todo-app/`), dev, build, preview, 15-step Chromium e2e; 10 explore races (`races/`) | 15 findings: 4 major, 7 minor, 4 info. The app works in dev and in the build (15/15 e2e both). Explore found **5 of 10** intended races (6 flagged) |
| [2-migration.md](2-migration.md) | `qat migrate --map`, `qat migrate`, build, run | **Blocked for the ≥ 10k-line React/Angular apps**: cloning external code was denied by the permission system and not worked around. Reduced run on `examples/migrate/react-checkout` (297 lines). 9 findings: 1 blocker, 2 major, 4 minor, 2 info. "118 of 122 (97%)" holds exactly |
| [2b-migration-large.md](2b-migration-large.md) | the blocked part of 2, done by the main session after the owner granted the clones: HospitalRun (React, 32k lines), ng-matero, jhipster | all three pass `qat compress` after 10 fixes (each with a test); none starts before its TODOs; the coverage figures hold |
| [3-security.md](3-security.md) | vault, `Secret<T>`, SRI/CSP, `report()` redaction, federation, sync relay, live hub | **0 critical, 4 high**, 4 medium, 3 low/info. 47 repro tests in `security/` (`npx vitest run reports/14-d/security/`, all pass) |
| [4-docs-audit.md](4-docs-audit.md) | all 33 docs pages against code | 113 non-OK rows (37 STALE, 33 MISSING-LIMIT, 22 UNVERIFIABLE, 17 WRONG, 4 BROKEN-EXAMPLE, 0 BROKEN-LINK) and 301 OK rows listed. The mechanical pass is clean: 133 links, 152 CLI flags and every import resolve |

## Top 10 findings, by importance

1. **[Security H4] Vault escrow's operator gate is bypassable.**
   - `GET /__qat/vault/escrow` is refused (403) without `release`.
   - But a `PUT` to the same id answers **409 with the stored record**, including the operator's
     share (`packages/server/src/vault.ts:111`).
   - So the device plus the app session opens a *locked* vault without the operator's check.
   - Repro: `security/vault-escrow.test.ts`.
2. **[Security H1] `report()` and `@qat/report-sentry` ship passwords, URL tokens and error text**
   that docs/debug.md says are left out.
   - Only `form()` password fields are redacted in the snapshot.
   - The Sentry adapter attaches `report()` to every error by default.
3. **[Security H3] One sync-room participant can corrupt or brick the room for everyone.**
   - A non-numeric or more-than-2^53 op clock stops every later write from landing.
   - A `j` join claiming version 99 closes every peer with 4009.
   - The default `onJoin` lets anyone in.
4. **[Security H2] A federation remote can replace the shell's shared `qat` runtime** ("highest
   version wins", `packages/federate/src/boot.ts:183-194`).
   - The boot checks no integrity and no signature on manifests or shared URLs.
   - This contradicts the SRI wording in security.md and threat-model.md.
5. **[Quick start Q10] `qat check --explore` does not mock the app's API module, contrary to
   docs/testing.md.**
   - It drives the real functions: never failed, never reordered.
   - With a fetch-based API it made **2,044 real network requests** and printed 2,044 stack
     traces, then reported "0 findings", exit 0.
   - It misses all failure and stale-response races. Rules are not evaluated after unmount (Q11),
     so "timer after unmount" cannot be expressed.
6. **[Quick start Q1] Day one is dead, and there is a supply-chain risk.**
   - `npm create qat` → 404 (`create-qat` is unpublished); `@qat/*` → 404.
   - **The npm name `qat` belongs to an unrelated package**, and every scaffolded app depends on
     `qat@^0.9.0-rc.2`.
   - Secure `qat`, `create-qat` and `@qat` before any announcement, and document "try it from a
     clone".
7. **[Migration M2] `qat migrate` is not idempotent.**
   - Running it again on its own output (as docs/migrate.md:85's follow-up
     `--write-package --dry` invites) **deletes the converted `import './X.css' with { scope }`**
     and rewrites returns.
   - There is no warning that the tree is already Qat.
8. **[Quick start Q3] Dev, build and check disagree about dependencies.**
   - The `load` macro needs `@qat/load`, and `form` needs `@qat/form`. `qat init` adds neither, and
     no doc says to install them.
   - `qat check` passes and `qat compress` builds, but `qat dev` serves a blank page; the only error
     is in the browser console.
9. **[Security M1 + docs audit] `Secret<T>`: the compiler misses realistic sinks with no
   diagnostic**, even under `--strict-secrets`.
   - The misses are `img.src =`, `new Image().src`, `XHR.open`, `document.location.href =`,
     `style url()` and others: 12 missed of 31.
   - On a secret array, `map`, `forEach` and `filter` are broken.
   - This contradicts secrets.md's "does not miss one".
10. **[Docs audit] The front door and the testing page are wrong.**
    - README's dictionary entry `{if x.loading}` does not compile (`QX-BLOCK-SYNTAX`).
    - testing.md says its tests are "files of examples/shop"; none exist, and `qat test
      examples/shop` fails all 11 files (it picks up Playwright specs).
    - Many numbers are stale (load 1.18 → 1.37 kB, shop initial JS 9–10.42 → 11.41 kB, budget
      11 → 15 kB, dev cold start "~15 ms" vs 18–44 ms measured).
    - Migrate and federation pages leak internal labels ("Phase 6", "D100").

## Also worth a line

- **Migration M3:** "every converted file compiles with no diagnostics" fails `qat check`, with 27
  (tsx) and 22 (qx) errors. Some are `QX-CLASS-UNKNOWN` on classes migrate kept; others are
  `state([])` inferring `never[]`.
- **Quick start Q5:** `@qat/form` messages do not follow the locale. A `message` taken from `t()`
  is fixed at setup, and the type accepts strings only.
- **Quick start Q12:** the test that `--explore` writes makes `qat check` fail with TS2345.
- **Security M2/M3:** the live hub authenticates nothing on connect, and `examples/admin` returns
  every user's orders to any subscriber. There is no Origin check on the sync/live WebSocket
  upgrade.
- **Build:** a warning on every build, "duplicate case clause `QxIf`"
  (`packages/compiler/src/boundary.ts:384` and `:452`), points to a dead branch in the compiler.

## What worked well

- From the docs, a routed, localized todo app with a validated form and a `load` worked in dev and
  in the build with identical behaviour. The numbers:

  | measure | value |
  |---|---|
  | dev cold start | 18–25 ms |
  | `qat compress` | 0.23 s |
  | initial JS | 7.0 kB gzip |
  | runtime core | 3.57 kB |

- The diagnostics are precise and actionable: i18n missing-key, bare text, a11y labels, unknown
  classes.
- The explorer's findings for user-order races are minimal and correct, and its generated test
  fails as documented.
- The migrate numbers for the in-repo sample hold exactly.
- The vault's crypto choices are sound (AES-256-GCM, HKDF, PBKDF2 600k, AAD bound to store id and
  version).

## Blocked or not done

The ≥ 10k-line React and Angular migrations (task 2) were not done, because cloning external code
was denied in this session. To unblock, the owner allows `git clone` of pinned commits, for example
ng-matero `d351bf5` plus a React app of ≥ 10k lines. Then `reports/14-d/migration/setup.mjs` and
`smoke.mjs` can be pointed at them.
