# The Agent Benchmark

The same 100 tasks, done by coding agents in React (Vite) and in Qat, judged by tests the agents
cannot see. It measures what main spec §10 promises: that Qat is the framework agents get right
the first time.

```
tasks/<id>/task.md            the task, framework-neutral, with its element contract (data-testid, routes)
hidden/<id>.spec.js           its hidden Playwright test (uses hidden/fixture.mjs)
reference/{react,qat}/<id>/   a reference solution per framework, overlaid on the template
templates/{react,qat}/        the starting apps: Vite + React 19 + react-router 7; `qatjs init` (with AGENTS.md)
api/server.mjs                the tasks' API under /api (more endpoints: api/routes/*.mjs)
scripts/prepare.mjs           a run folder: template + TASK.md + node_modules, outside the repo
scripts/score.mjs             dev server + hidden test + production build → pass or a failure category
scripts/verify-references.mjs every test fails on the template and passes on both references
scripts/report.mjs            results/*.json → examples/docs/data/agents.json (the leaderboard)
```

## Writing a task

- **The task:** `task.md` says what to build, in words that fit both frameworks. It gives a precise
  element contract (`data-testid`s, roles, routes, API calls) and no framework hints.
- **The hidden test:** it checks behaviour through that contract only, never implementation
  details or styles' exact values. It must fail on the untouched template.
- **Two references:** a React one (`src/App.jsx`, idiomatic: hooks, react-router) and a Qat one
  (`.qx` pages, `src/routes.js`, idiomatic: `state`, `load`, blocks). Both must pass the hidden
  test and build for production. `node scripts/verify-references.mjs <id>` checks it.
- **Categories:** `crud`, `form`, `route`, `data`, `a11y`, `style`, `migrate`. In a `migrate` task,
  `task.md` carries a vanilla-JS widget to rebuild in the framework, the same for both.

See METHOD.md for how runs are made and scored.
