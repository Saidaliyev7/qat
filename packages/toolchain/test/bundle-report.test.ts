// The regression gate's diff (Phase 7b, additions §6.2.1; src/bundle/report.js): size deltas per
// route, units a change brings in or takes out, new dependencies, budgets crossed, i18n keys
// lost; --fail-on; the text and Markdown forms.
import { describe, expect, it } from 'vitest'
import { diffReports, failures, formatDiff } from '../src/bundle/report.js'

const route = (path: string, more: Record<string, unknown> = {}) => ({ path, chunks: ['main.js'], gzip: 10_000, budget: null, over: false, units: ['core'], dependencies: ['qat@1.0.0'], i18n: [], env: [], ...more })
const report = (routes: any[]) => ({ $schema: 'https://qat.dev/schema/report/v1.json', version: 1, totals: { js: routes.reduce((n, r) => n + r.gzip, 0) }, routes })

describe('diffReports', () => {
  const prev = report([route('/'), route('/a', { i18n: ['a.title', 'a.body'], units: ['core', 'list'] }), route('/b', { budget: 12_000 }), route('/gone')])
  const next = report([
    route('/', { gzip: 10_080, units: ['core', 'portal'] }),
    route('/a', { i18n: ['a.title'], units: ['core'] }),
    route('/b', { gzip: 12_500, budget: 12_000, over: true, units: ['core', 'portal'], dependencies: ['qat@1.0.0', 'left-pad@1.3.0'] }),
    route('/new', { gzip: 3_000 }),
  ])
  const d = diffReports(prev, next, { unitCost: (u) => (u === 'portal' ? 80 : null) })

  it('size per route, biggest change first; new and removed routes', () => {
    expect(d.sizes.map((s) => [s.path, s.delta])).toEqual([
      ['/gone', -10_000],
      ['/new', 3_000],
      ['/b', 2_500],
      ['/', 80],
    ])
  })
  it('units brought in (with their cost) and taken out, by route', () => {
    expect(d.units).toEqual([{ unit: 'portal', routes: ['/', '/b'], bytes: 80 }])
    expect(d.unitsRemoved).toEqual([{ unit: 'list', routes: ['/a'] }])
  })
  it('new dependencies, budgets crossed, i18n keys lost', () => {
    expect(d.dependencies).toEqual([{ dependency: 'left-pad@1.3.0', routes: ['/b'] }])
    expect(d.budgets.crossed).toEqual([{ path: '/b', gzip: 12_500, budget: 12_000, was: false }])
    expect(d.i18n).toEqual([{ path: '/a', keys: ['a.body'] }])
  })
  it('--fail-on size|deps|budget', () => {
    expect(failures(d, [])).toEqual([])
    expect(failures(d, ['size', 'deps', 'budget'])).toEqual(['size: 3 route(s) grew', 'deps: left-pad@1.3.0 new', 'budget: /b over budget'])
  })
  it('as text and as Markdown', () => {
    const text = formatDiff(d)
    expect(text).toContain('this change brings portal into 2 routes, +80 B each: /, /b')
    expect(text).toContain('budget crossed: /b is 12.50 kB, its budget 12.00 kB')
    expect(text).toContain('i18n keys lost on /a: a.body')
    const md = formatDiff(d, { markdown: true })
    expect(md).toContain('| `/b` | 10.00 kB | 12.50 kB | +2.50 kB |')
    expect(md).toContain('- new dependency `left-pad@1.3.0` in 1 route: /b')
  })
})
