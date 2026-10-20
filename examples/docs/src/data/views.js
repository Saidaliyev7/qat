// What the benchmark pages show, computed from the data files (data/README.md has their shapes).
// Pure functions: the pages render the result; test/views.test.js checks them on fixtures.

/** a value for a table cell: 1 decimal below 100, none above */
export const num = (x) => (x == null || Number.isNaN(x) ? '—' : x >= 100 ? x.toFixed(0) : x.toFixed(1))

/**
 * benchmark.json → per group: the rows with each framework's value and its factor against the
 * row's best (lower is better, 1.00 is the best), and each framework's geometric mean of factors.
 */
export function benchmarkView(data) {
  const fws = data?.frameworks ?? []
  const groups = (data?.groups ?? []).map((g) => {
    const rows = g.rows.map((r) => {
      const values = fws.map((f) => r.results?.[f.id]?.mean ?? null)
      const best = Math.min(...values.filter((v) => v != null && v > 0))
      return {
        id: r.id,
        name: r.name,
        description: r.description ?? '',
        cells: fws.map((f, i) => {
          const v = values[i]
          const factor = v == null || !Number.isFinite(best) ? null : v / best
          return { fw: f.id, mean: v, ci: r.results?.[f.id]?.ci ?? null, factor, band: factor == null ? 'none' : factor <= 1.1 ? 'best' : factor <= 1.5 ? 'good' : factor <= 2.5 ? 'fair' : 'slow' }
        }),
      }
    })
    const geomean = fws.map((f, i) => {
      const fs = rows.map((r) => r.cells[i].factor).filter((x) => x != null)
      return fs.length ? Math.exp(fs.reduce((a, x) => a + Math.log(x), 0) / fs.length) : null
    })
    return { id: g.id, title: g.title, unit: g.unit, rows, geomean }
  })
  return { sample: !!data?.sample, title: data?.title ?? '', source: data?.source ?? '', date: data?.date ?? '', machine: data?.machine ?? '', browser: data?.browser ?? '', frameworks: fws, groups }
}

/** a pass rate in percent: the file's `rate`, else pass / total */
const rateOf = (s) => (s == null ? null : s.rate ?? (s.total ? Math.round((1000 * s.pass) / s.total) / 10 : null))

/**
 * agents.json (benchmarks/agent-benchmark/scripts/report.mjs writes it) → the leaderboard (models
 * by their Qat pass rate, React's beside it), the failure breakdown, the per-category table and the
 * AGENTS.md ablation. `pending` when no model has results yet.
 */
export function agentsView(data) {
  const models = data?.models ?? []
  const failureCategories = data?.failureCategories ?? []
  const categories = Object.entries(data?.categories ?? {}).map(([id, tasks]) => ({ id, tasks }))
  const board = models
    .map((m) => ({ model: m.model, label: m.label ?? m.model, agent: [m.agent, m.agentVersion].filter(Boolean).join(' '), qat: rateOf(m.qat), react: rateOf(m.react), qatRun: m.qat ?? null, reactRun: m.react ?? null }))
    .map((r) => ({ ...r, delta: r.qat != null && r.react != null ? Math.round((r.qat - r.react) * 10) / 10 : null }))
    .sort((a, b) => (b.qat ?? -1) - (a.qat ?? -1) || (b.react ?? -1) - (a.react ?? -1))
    .map((r, i) => ({ ...r, rank: i + 1 }))
  const failures = board.flatMap((r) =>
    [
      ['qat', r.qatRun],
      ['react', r.reactRun],
    ]
      .filter(([, s]) => s)
      .map(([fw, s]) => ({ model: r.label, fw, total: s.total, pass: s.pass, counts: failureCategories.map((c) => s.failures?.[c] ?? 0) })),
  )
  const perCategory = categories.map((c) => ({
    ...c,
    cells: board.flatMap((r) => [r.qatRun, r.reactRun].map((s) => (s?.byCategory?.[c.id] ? { pass: s.byCategory[c.id].pass, total: s.byCategory[c.id].total } : null))),
  }))
  const labels = new Map(board.map((r) => [r.model, r.label]))
  const ablation = (data?.ablation?.results ?? []).map((a) => {
    const w = rateOf(a.withAgentsMd)
    const wo = rateOf(a.withoutAgentsMd)
    return { model: labels.get(a.model) ?? a.model, with: w, without: wo, delta: w != null && wo != null ? Math.round((w - wo) * 10) / 10 : null }
  })
  return {
    pending: board.length === 0,
    generated: data?.generated ?? null,
    harness: data?.harness ?? 'benchmarks/agent-benchmark',
    method: data?.method ?? 'benchmarks/agent-benchmark/METHOD.md',
    tasks: data?.tasks ?? null,
    categories,
    failureCategories,
    board,
    failures,
    perCategory,
    ablation,
    ablationTasks: data?.ablation?.tasks?.length ?? 0,
  }
}

/** a signed difference in percentage points */
export const pp = (d) => (d == null ? '—' : (d > 0 ? '+' : d < 0 ? '−' : '±') + Math.abs(d).toFixed(1))
