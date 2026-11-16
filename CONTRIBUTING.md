# Contributing to Qat

Thank you for helping. This page is the whole process: setup, the rules every change follows, how
decisions are recorded, and how commits and releases are written.

## Setup

You need **Node ≥ 22.12** (CI runs 22 and 24; nothing may require 24) and **pnpm 11** (the version
is `packageManager` in package.json; `corepack enable` picks it up). The browser tests use the
Google Chrome installed on your machine.

```sh
pnpm install
pnpm build
```

## Commands

| Command | What it does |
|---|---|
| `pnpm build` | builds every package under `packages/` |
| `pnpm typecheck` | TypeScript over the repository, and the checked JavaScript of `@qatjs/toolchain` |
| `pnpm lint` | ESLint, including the layer rule below |
| `pnpm test` | Vitest: runtime, compiler, language, toolchain, docs examples |
| `pnpm size` | size-limit: fails when a package is over its budget; then the frozen-package check (any byte added to a package of `scripts/size/frozen.json` fails) |
| `pnpm check` | all five in that order: what CI runs, and what must pass before a pull request |
| `pnpm hooks` | points git at `scripts/hooks` (`pnpm install` does it too): before each push, `scripts/size/guard.mjs` builds the frozen packages and stops the push if one grew |
| `pnpm bench` | the js-framework-benchmark harness against Solid (`benchmarks/js-framework-benchmark`) |
| `pnpm --filter shop e2e` | examples/shop end to end in Chrome (Playwright) |
| `pnpm --filter federation-example e2e` | the federation apps end to end |
| `node scripts/release-pack.mjs <version>` | packs every publishable package into `release/<version>/` |
| `node scripts/release-verify.mjs` | installs those tarballs into a fresh project and runs it |
| `node scripts/roadmap.mjs` | regenerates ROADMAP.md from the spec's roadmap sections |

## The rules

These come from the project's working rules (CLAUDE.md §13) and apply to every change.

1. **Tests first.** Every guarantee and every grammar rule has a test, written before the code
   that makes it pass. A bug fix comes with the test that failed before it.
2. **Layer discipline.** `qat` → `@qatjs/router`, `@qatjs/store`, `@qatjs/load`, `@qatjs/form` →
   `@qatjs/federate` → the tooling (compiler, language, toolchain, editor and lint plugins) → the
   bridges. A package imports only its own layer or a lower one; `pnpm lint` enforces it
   (`no-restricted-imports` per package, `eslint.config.js`). Runtime packages take no third-party
   dependency at all.
3. **No config file in a Qat app.** File structure and exports are the configuration. If a feature
   seems to need one, propose a convention instead (a file name, a `package.json` field) and record
   it in DECISIONS.md. The repository's own tooling files (`tsconfig*.json`, `eslint.config.js`,
   `.changeset/`) are the exception (DECISIONS.md, decision 1).
4. **Budgets.** The size budgets in package.json (`size-limit`) and the benchmark budget (within
   5% of Solid per row, 10% for memory) are CI gates. The core (`qat`, ≤ 4.15 kB gzip) has no
   headroom: an addition that would cross it is paid for by an equal removal, and the pull request
   shows the size diff. A budget changes only by a recorded decision.
   **Frozen packages (D188):** core, the `@qatjs/core` package, the router, `@qatjs/resume`, `@qatjs/server`
   and `@qatjs/head` take only net-zero-or-negative changes (`scripts/size/frozen.json`). A feature
   that needs bytes there goes into a new entry point; if it cannot, stop and report — no budget
   is borrowed. A change that makes one smaller lowers its baseline (`node scripts/size/frozen.mjs --update`).
   The check runs twice before a byte reaches main: the pre-push hook on your machine, and
   `branch.yml`'s `pnpm size` on every push (on main, no run is cancelled by the next push).
5. **When the spec is ambiguous**, choose the option that keeps the runtime smaller, record it, and
   continue.
6. **Every public API** gets a doc comment and one example in `docs/` (most docs examples are
   compiled or run by a test).
7. **A missed performance target** is fixed in this order: an algorithmic fix found by profiling,
   then parallelism, and native code only for a hot spot the profile attributes to our own code
   (DECISIONS.md D115).

## How decisions are recorded

Who decides, and how that changes: [GOVERNANCE.md](./GOVERNANCE.md). A large change (a new package,
the public API, the language, a budget, anything breaking) starts as an RFC: [rfcs/](./rfcs/README.md).

[DECISIONS.md](./DECISIONS.md) indexes every open point of the spec and how it was resolved; the
entries are in [decisions/](./decisions/), one file per phase, newest last: *decision — reason*, with a number (`D145`, …) and its source (the
spec section, or the project owner). A pull request that makes such a choice adds its entry, or
proposes it in the description as a draft for a maintainer to add. A decision that changes a
budget, the public API or runtime semantics needs a maintainer's approval, and a semantic change
made to save bytes is listed as such and covered by a test (D56).

## Commits and changes

- **Conventional Commits**: `feat(router): …`, `fix(compiler): …`, `perf(qat): …`, `docs: …`,
  `test(toolchain): …`, `chore: …`, `ci: …`. The scope is the package directory name.
- **Changesets**: a change to a published package adds one with `pnpm changeset` (patch, minor or
  major, and one line for the changelog). All Qat packages share one version (a `fixed` group), and
  the repository is in prerelease mode (`rc`, the `next` channel; `stable` is `latest`). See [.changeset/README.md](./.changeset/README.md).
- **Releases are not made from a pull request.** Nobody runs `npm publish` or `changeset publish`:
  publishing is the owner's step, through the release workflow (SECURITY.md lists what is
  supported).

## Reporting

- Bugs and features: the issue templates (`.github/ISSUE_TEMPLATE/`).
- Security problems: **not** an issue; see [SECURITY.md](./SECURITY.md).
- Conduct: [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md).

By contributing you agree that your contribution is licensed under the [MIT License](./LICENSE).
