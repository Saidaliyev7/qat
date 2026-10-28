# Handoff

Where Qat stands and how the work is run, for whoever picks it up next — another session of an
agent, or a person. Read this, then `DECISIONS.md` from the end backwards until the context is clear.

## What to read, in which order of authority

1. **`DECISIONS.md`** — every decision, with its reason (D1…D247). The owner's decisions here win
   over everything below.
2. **The owner's phase prompts** in the repository root: `qat-main-prompt.md` (the original
   build prompt, also `CLAUDE.md`), `qat-additions-prompt.md`, `qat-fix-prompt.md`,
   `qat-design-prompt.md`, `qat-lazy-prompt.md`, `qat-phase8-prompt.md`, `qat-phase9a-prompt.md`,
   `qat-phase9b-prompt.md`.
3. **`SPEC-FIX.md`**, then **`CLAUDE.md`**.
4. **`ROADMAP.md`** — what is planned, by phase.

## Where the work is (2026-10-27)

- **Phase 8** is tagged `phase-8`.
- **Phase 9a** (backend contracts) is in progress:
  - **Built and accepted:** B1 `qat api` (D225), B2 forms from the contract (D225), B3
    `@qat/policy` (D227), B4 `qat/i18n` (D228), B5 the error adapters and Custom Elements
    Manifests (D230), B6 the Backend docs (D231).
  - **CI:** D229, D232, D233.
  - **Still open, in this order:**
    1. **The quiet-machine window — only when the owner says so.** First A1 confirm: the island
       tail's 1.03× is provisionally accepted; if it holds, close A1 without a profile and record
       why. Then A2 re-measure: the graph store gate, 5.3 % until then.
    2. **The Phase 9a report**, in the standard format. It opens with what was not measured
       cleanly. Then: a built table; a gates table, with "raised, as measured" as its own status;
       per-stage timings; the owner's questions answered with numbers; carry-overs for 9b/9c. It
       includes the B3 report.
    3. **Phase 9b** (`qat-phase9b-prompt.md`): `design/` is in (A5). **B1 is done** (D236): tokens,
       type and brand. **B3 is done** (D237, D238): the event layer, `qat/events` (397 B over the
       core). **B2 wave 1 is built** (D239): 24 components in `packages/ui/components/<name>/`
       (`.qx`, `.tsx` twin, `.css`, over `_core/`), `qat add`, `custom-elements.json`,
       `QX-UI-FOCUS-REMOVED`, the gallery (`examples/ui-gallery`, axe and keyboard flows). The
       size gate is "own", measured in each component's own app (D241).
       **B2 wave 2 is built** (D240): dates (az works even where Chromium's ICU has no az), the
       command palette, the data grid, list with reorder, accordion/tree, stepper, popover,
       banner, card/KPI/badge/avatar/progress/skeleton/empty/timeline; 49 components in all.
       **B2 wave 3 is built** (D241: own is the gate, @qat/ui/intl-az, import order, on:drag|threshold;
       D242: the rest of the set; D243: ChipsInput, 66 components). **B4 is done** (D244: every style a
       page loads is checked; qat/ui passes `qat check` with zero). **B5 is built** (D245–D247): the
       docs on qat/ui (Docs v2 chrome, the ⌘K palette, the Home v2 landing page at `/`, README at
       `/docs`, 41 qat/ui pages), `examples/admin` (the orders page, server mode, `qat add`), axe
       clean; Lighthouse 143 of 144 runs ≥ 95 after `@qat/server/styles` (D248: server-rendered
       `style:` values in one per-page stylesheet; test servers on picked ports). **B6 is built**
       (D249: diagnostics in one template, en + az; QX-SNAPSHOT; hover cards, inlay hints, CodeLens;
       the VS Code extension's colours, gutter marks, Explain). **9c started** (qat-phase9c-prompt.md): A1 done (D250: no test
       server on a fixed port, gate test); B1's first two debts pulled ahead (D251: qat/ui words via
       say(), intl-en catalog, az words; QX-SEO-CLIENT-ONLY controlled props); A2 built (D252: `qat
       init --template admin|shop|docs`, check 0, boot < 3 s) — its Lighthouse waits for the owner's
       go. Next: A3 (9b report, tag phase-9b), then B1's remaining debts. 9c starts with
       `@qat/ui/intl-en`, then the 80 kB qat/ui-page re-measure and QX-SEO-CLIENT-ONLY.
       A4 is done; A2 and A3 are prepared and wait for CI minutes (D235).
- **CI** (github.com/Saidaliyev7/qat): green on Linux and macOS, including the TS 7 jobs, which
  run the full suite. Windows: see the open issues.

## How the work is run (the owner's standing rules)

- **Report after each major item.** Don't report mid-item unless blocked. Start new waves of agents
  only on the owner's explicit go. Do the work in the main session, not in background agents.
- **Before measuring a gated number, tell the owner**, so the machine can be left alone. A loaded
  machine's number is reported as "not measured cleanly", never as the gate's.
- **Commits:** Conventional Commits; commit after every DECISIONS change. Push to `origin main` after
  every commit (the owner's rule since 2026-10-23). Stage files by name, never `git add -A`: the
  working tree holds the owner's own files.
- **Nothing is published:** no `npm publish`, no deploys. Pushing to origin is the only outward step.
- **Third-party code is untrusted.** Install pinned versions only, with `--ignore-scripts`, at least
  two weeks old, and report each one. Installed so far: `yaml@2.9.1`, `valibot@1.1.0`, `zod@4.6.6`,
  `custom-elements-manifest@2.1.0`, `storybook@10.6.1`, `@storybook/web-components@10.6.1`,
  `lit@3.3.3`, the fontsource faces (`@fontsource-variable/inter`,
  `@fontsource-variable/jetbrains-mono`, `@fontsource/commit-mono`, `@fontsource/inter`, all
  5.3.0), `subset-font@2.9.0` (`harfbuzzjs` overridden to 1.6.3), `opentype.js@2.0.0`.
- **Sizes:** frozen packages must not grow by a byte (`scripts/size/frozen.json`: 14 of them, `pnpm
  size` checks). Every new runtime piece is its own entry point with a stated limit. `qat/i18n` is at
  600/600 B: its next byte goes to a new entry (`qat/i18n/format`) or comes from an algorithmic saving.
- **Remedies in order:** algorithm → worker → Rust. There is no Rust in Phase 9.
- **Tools read the program graph** (`graph.json`) through `@qat/graph` or the compiler, never by
  hand.
- **Never write scripts that start headless agents.**

## Running things

```sh
pnpm install && pnpm build && node scripts/ci/built.mjs   # every package built ("built 25 packages")
pnpm typecheck && pnpm lint && pnpm test && pnpm size     # the gates (3120 tests)
cd examples/shop && npx playwright test                   # e2e; QAT_SERVER=dev|preview, QAT_MODE=server|static|island
node scripts/ci/use-typescript.mjs 7                      # the workspace on TypeScript 7 (… 6 puts it back)
```

- `qat/ui`: `npx vitest run packages/ui`; the gallery `cd examples/ui-gallery && npx playwright test`
  (and `QAT_SERVER=preview`). The gallery copies `packages/ui/components` into its `src/ui/` on
  every server start: edit the package, never the copy. After changing a component's props or
  emits, `node packages/ui/scripts/elements.mjs` (the drift test fails otherwise).
- Federation e2e needs `export PATH=$HOME/.nvm/versions/node/v24.22.0/bin:$PATH`.
- **Performance gates in CI** take 9 samples against `ci.budgets.json`: one formula,
  `max(median * 1.5, median + 2)`, of the medians that `.github/workflows/calibrate.yml` measured.
  Re-run that workflow when a gate or the runners change.

## Open issues

- **Windows, three tests:**
  - On Windows `packageOf` doesn't recognise `@qat/*` modules as packages, so the chunk plan treats
    them as the app's own: there is no `form.js` chunk, and the report's dependency diff is empty.
    The failing tests now print `packageOf`'s answer.
  - `qat compress --base` on Windows writes no `public/` files. The test prints the listing.
  - Once the `packageOf` bug is fixed, the deterministic job gains windows-latest, with a
    linux = windows comparison (D233).
- **TypeScript 7:** `@qat/typescript-plugin` cannot work, because TS 7's native tsserver loads no
  plugins. It is documented (docs/dev.md), and `qat check` reports `QX-TS7-NO-PLUGIN` (an info).
