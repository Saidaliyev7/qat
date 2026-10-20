# The benchmark pages' data

The site reads these at build time (`~docs/data/<name>` in `plugins/docs.js`). A missing file is an
empty page, never a failed build. `QAT_DOCS_DATA=<dir>` reads another directory (the e2e suite's
`e2e/fixtures/`).

## `benchmark.json` — the js-framework-benchmark table (`/benchmark`)

Placeholder data for now, marked `"sample": true` (the page then says "Sample data"). Replace the
file with the official run's table.

```jsonc
{
  "sample": true,                 // optional: shows the "Sample data" note
  "title": "js-framework-benchmark, keyed",
  "source": "…", "date": "2026-10-20", "machine": "…", "browser": "…",
  "frameworks": [{ "id": "qat", "name": "Qat", "version": "0.9.0" }],   // column order
  "groups": [                     // one table each: duration, memory, startup/size
    {
      "id": "cpu", "title": "Duration", "unit": "ms",
      "rows": [
        {
          "id": "01_run1k", "name": "create rows", "description": "creating 1,000 rows",
          "results": { "qat": { "mean": 42, "ci": 1 } }   // per framework id; ci optional
        }
      ]
    }
  ]
}
```

Each cell shows the mean, ± the confidence interval, and the factor against the row's best (lower is
better); the last row is each framework's geometric mean of factors.

## `agents.json` — the Agent Benchmark leaderboard (`/agents`)

Written by `benchmarks/agent-benchmark/scripts/report.mjs`; not in the repository until the runs
exist, and until then the page shows "Results pending". `S` is one run set:
`{ pass, total, rate, failures, byCategory, cost }` — `rate` in percent with 1 decimal (or null),
`failures` `{ <failure category>: n }`, `byCategory` `{ <task category>: { pass, total } }`.

```jsonc
{
  "generated": "2026-10-20T12:00:00Z",
  "harness": "benchmarks/agent-benchmark",              // a path in the repository, or a URL
  "method": "benchmarks/agent-benchmark/METHOD.md",
  "tasks": 100,
  "categories": { "crud": 20, "form": 16 },            // task category → number of tasks
  "failureCategories": ["not-done", "build", "runtime", "behaviour", "contaminated"],
  "models": [{ "model": "id", "label": "Name", "agent": "…", "agentVersion": "…", "react": S, "qat": S }],
  "ablation": { "tasks": ["task ids"], "results": [{ "model": "id", "withAgentsMd": S, "withoutAgentsMd": S }] },
  "perTask": [{ "task": "crud-01", "category": "crud", "runs": { "<model>/<framework>": "pass" } }]   // or a failure category, or null
}
```

The page shows the leaderboard (models by their Qat rate, React's beside it, the difference), the
failure breakdown per model and framework, the per-category table and the AGENTS.md ablation.
`perTask` is not shown yet. `e2e/fixtures/agents.json` is a small file of this shape.
