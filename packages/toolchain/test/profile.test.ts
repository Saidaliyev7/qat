// 10b B4, D289: the local build profile — what `qatjs dev --count` adds up (profile/v1), what
// `qatjs compress --profile` decides from it (in report.json, with each reason), and the gate: on the
// shop, with a recorded dev profile, no route's initial chunk set grows.
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { validate } from '@qatjs/schemas'
import { addCounts } from '../src/dev.js'
import { decisions, readProfile, suggest } from '../src/profile.js'
import { compress } from '../src/compress.js'

const repo = join(import.meta.dirname, '../../..')
const fixture = join(import.meta.dirname, 'fixtures/shop-profile.json')
const tmp = join(import.meta.dirname, '.out/profile')

describe('the local profile', () => {
  it('qatjs dev --count adds sessions up: counters only, profile/v1', () => {
    rmSync(tmp, { recursive: true, force: true })
    mkdirSync(tmp, { recursive: true })
    addCounts(tmp, { visits: { '/': 1, '/cart': 1 }, transitions: { '/ -> /cart': 1 }, components: { 'src/a.qx#A': { rendered: 2, visible: 1 } } })
    addCounts(tmp, { visits: { '/': 1 }, transitions: { '/ -> /cart': 1 }, components: { 'src/a.qx#A': { rendered: 1, visible: 0 } } })
    const p = JSON.parse(readFileSync(join(tmp, 'qat.profile.json'), 'utf8'))
    expect(validate(p, 'profile').map((e: any) => e.message ?? e)).toEqual([])
    expect([p.routes.visits, p.routes.transitions, p.components]).toEqual([{ '/': 2, '/cart': 1 }, { '/ -> /cart': 2 }, { 'src/a.qx#A': { rendered: 3, visible: 1 } }])
  })
  it('the recorded shop profile is profile/v1', () => {
    expect(validate(JSON.parse(readFileSync(fixture, 'utf8')), 'profile')).toEqual([])
  })
  it('decisions: the plan\'s and the profile\'s, each with its reason; what is not applied says why', () => {
    const d = decisions(repo, { plan: new Map([[join(repo, 'src/a.qx'), { A: { dynamic: ['x'] } }]]), deferred: new Map(), dataOmit: new Map() }, readProfile(fixture))
    expect(d.find((x) => x.kind === 'static-props')).toMatchObject({ by: 'plan', applied: true, target: 'src/a.qx#A', reason: expect.stringContaining('every prop but x') })
    expect(d.filter((x) => x.kind === 'prefetch').map((x) => x.target)).toEqual(['/products/:id -> /cart', '/cart -> /'])
    expect(d.find((x) => x.kind === 'lazy-visible')).toMatchObject({ target: 'src/components/tabs.qx#Panel', applied: false, reason: expect.stringContaining('3 of 8 rendered') })
    for (const x of d) expect(x.reason.length).toBeGreaterThan(20)
  })
  it('the gate: the shop with its recorded profile — no route\'s initial chunk set grows; report.json carries the decisions', async () => {
    const a = await compress({ root: join(repo, 'examples/shop'), out: join(tmp, 'without'), cache: false, log: null })
    const b = await compress({ root: join(repo, 'examples/shop'), out: join(tmp, 'with'), cache: false, log: null, profile: fixture })
    const sets = (dir: string) => Object.fromEntries(JSON.parse(readFileSync(join(dir, 'report.json'), 'utf8')).routes.map((r: any) => [r.path, [r.chunks.length, r.gzip]]))
    const [x, y] = [sets(join(tmp, 'without')), sets(join(tmp, 'with'))]
    for (const route of Object.keys(x)) expect(y[route][1], route).toBeLessThanOrEqual(x[route][1])
    const report = JSON.parse(readFileSync(join(tmp, 'with', 'report.json'), 'utf8'))
    expect(validate(report, 'report')).toEqual([])
    expect(new Set(report.decisions.map((d: any) => d.by))).toEqual(new Set(['plan', 'profile']))
    void a, void b
  }, 120_000)
  it('qatjs check --suggest: from the profile, a component mostly unseen', () => {
    expect(suggest(join(repo, 'examples/shop'), fixture)).toEqual(expect.arrayContaining([expect.objectContaining({ kind: 'lazy-visible', target: 'src/components/tabs.qx#Panel' })]))
  })
})
