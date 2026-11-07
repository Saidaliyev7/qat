# Method

## What is compared

The same task, done by the same model in two starting apps:

- **React:** Vite 8, React 19, react-router 7, the Vite template's files. No extra libraries are
  installed; the agent may write any React it likes.
- **Qat:** what `qatjs init` writes, including its `AGENTS.md` and `CLAUDE.md`. Shipping that file is
  part of the framework (additions §6.1), so it is part of the measurement. The ablation below
  measures how much of the result it accounts for.

Both apps get the same API (`api/server.mjs`) under `/api`, and the same `node_modules` (one
install, symlinked).

## A run

1. **Prepare** (`node scripts/run.mjs prepare --label <model> …`): one folder per task and
   framework, outside the repository. It holds the template plus `TASK.md`, which is the task's
   `task.md` followed by a framework footer of two lines: how to start the dev server and the API,
   and how to check the build. Each folder names its own ports, so runs can go side by side.
2. **The agent:** one fresh session per folder, started in that folder. Every run, in both
   frameworks, gets the same prompt:

   > Do the task described in TASK.md in this folder. Work only inside this folder. When the app
   > does what TASK.md asks, stop.

   The agent may run anything it wants: the dev server, `qatjs check`, the build, its own tests.
   - **Hidden material:** the agent never sees the hidden tests or the references. They are not
     in the folder, and the session's file tools are confined to the folder.
   - **Audit:** the transcript is checked for any tool call that touches
     `agent-benchmark/{hidden,reference,results,tasks}`. Such a run is scored `contaminated` and
     counts as failed.
   - **Limits:** each session has a cost limit and a wall-clock limit (20 min). A run that hits a
     limit is scored as it stands.
3. **Score** (`node scripts/run.mjs score --label <model>`): `scripts/score.mjs` starts a fresh
   API and the framework's dev server, runs the task's hidden Playwright test in Chrome, and then
   builds for production (`vite build` / `qatjs compress`). The outcome is one of:

   | category | meaning |
   |---|---|
   | `pass` | the hidden test passes and the production build succeeds |
   | `not-done` | `src/` is unchanged from the template |
   | `build` | no dev server, a compile error (an error overlay or a module that fails to load), or the production build fails |
   | `runtime` | the page throws an uncaught error and the test fails |
   | `behaviour` | the page runs, but the test's expectations fail |
   | `contaminated` | the transcript shows the agent reading hidden material |

4. **Report** (`node scripts/report.mjs`): `results/*.json` is turned into
   `examples/docs/data/agents.json`, which the docs site's leaderboard reads. The report has, per
   model and framework, the pass rate, the failure categories, the pass rate per task category
   and the cost.

## Fairness

- **Task wording:** `task.md` is framework-neutral. It gives an element contract (`data-testid`s,
  roles, labels, routes, API calls), because a hidden test needs something to hold on to. It never
  names a framework API.
- **Tests:** they check behaviour through that contract only, never implementation details.
- **References:** every task has an idiomatic reference in each framework. Both pass the hidden
  test, and the untouched template fails it (`scripts/verify-references.mjs`). So each task is
  known to be solvable in both frameworks, and known not to pass by accident.
- **Prior knowledge:** React has years of training data behind it, and Qat has none. That is the
  point of the comparison, not a flaw in it: the claim is that a model gets Qat right from its
  `AGENTS.md` and its diagnostics alone.

## The AGENTS.md ablation

The same 20 tasks (every fifth task in id order; `ABLATION` in `scripts/run.mjs`) are run in Qat
without `AGENTS.md`/`CLAUDE.md` (`prepare --no-agents-md`, labelled `<model>-no-agents-md`). They
are compared with the same tasks' Qat runs in the main batch.

## Reproducing

```sh
pnpm install && pnpm build                   # at the repository root
cd benchmarks/agent-benchmark && pnpm install && npx playwright install chrome
node scripts/verify-references.mjs           # every task: fails on the template, passes with both references
node scripts/run.mjs prepare --label sonnet --model sonnet
# drive your agent: one session per folder in $TMPDIR/qat-agent-bench/sonnet/*/, with the prompt above
node scripts/run.mjs score --label sonnet --model sonnet [--meta audit.json]
node scripts/report.mjs
```

`--meta` takes the driver's audit per run, keyed `<task>/<fw>`:
`{ cost?, turns?, contaminated?, touched? }`.

## Limits

- **Models and agents:** two models, one agent harness. Other agents may rank differently.
- **Runs per pair:** one run per task × framework × model, so a single pass rate carries sampling
  noise. With 100 tasks, a difference under about 10 points is not significant.
- **Task authors:** the tasks were written by the same team that builds Qat. The references and
  the tests are public, so anyone can check them for a lean.
