// The chunk plan (Phase 7b, additions §6.2.1; src/bundle/plan.js): exact per-route sets, the 3 kB
// merge into the most common requester, one chunk per route set for what is left, packages per
// route set, entries and split points on their own, no cycle between chunks.
import { describe, expect, it } from 'vitest'
import { plan, type PlanModule } from '../src/bundle/plan.js'

const m = (id: string, size: number, imports: string[] = [], more: Partial<PlanModule> = {}): PlanModule => ({ id, size, imports, dynamicImports: [], ...more })
const nameOf = (p: ReturnType<typeof plan>, id: string) => p.nameOf(id)
const rule = (p: ReturnType<typeof plan>, id: string) => p.placement.get(id)?.rule

describe('plan', () => {
  // main → routes (dynamic) → p1, p2; both pages use `shared` (big) and `util` (small)
  const app = () => [
    m('/a/main.js', 100, ['/a/routes.js'], { entry: true }),
    m('/a/routes.js', 4000, [], { dynamicImports: ['/a/p1.qx', '/a/p2.qx'] }),
    m('/a/p1.qx', 1000, ['/a/shared.qx', '/a/util.js', '/a/p1-only.qx']),
    m('/a/p2.qx', 1000, ['/a/shared.qx', '/a/util.js']),
    m('/a/shared.qx', 5000, ['/a/leaf.qx']),
    m('/a/leaf.qx', 500),
    m('/a/util.js', 200),
    m('/a/p1-only.qx', 800),
  ]

  it('entries and split points are their own chunks; Rolldown names them (null)', () => {
    const p = plan(app())
    expect(rule(p, '/a/main.js')).toBe('entry')
    expect(rule(p, '/a/p1.qx')).toBe('split')
    expect(nameOf(p, '/a/main.js')).toBeNull()
    expect(nameOf(p, '/a/p1.qx')).toBeNull()
  })

  it('a module of 3 kB or more is its own chunk', () => {
    const p = plan(app())
    expect(rule(p, '/a/shared.qx')).toBe('own')
    expect(rule(p, '/a/routes.js')).toBe('own')
    expect(nameOf(p, '/a/shared.qx')).toBe('shared')
  })

  it('a small module goes into its most common requester of the same route set', () => {
    const p = plan(app())
    // leaf: only shared imports it, and shared has the same set {p1, p2}
    expect(p.placement.get('/a/leaf.qx')).toMatchObject({ rule: 'merged', into: '/a/shared.qx' })
    expect(nameOf(p, '/a/leaf.qx')).toBe('shared')
    // p1-only: into the page (its set is {p1}, the page's too): with the root, so null
    expect(p.placement.get('/a/p1-only.qx')).toMatchObject({ rule: 'merged', into: '/a/p1.qx' })
    expect(nameOf(p, '/a/p1-only.qx')).toBeNull()
  })

  it('a small module with no requester of its set gets the chunk of its route set', () => {
    const p = plan(app())
    // util: imported by p1 and p2 (sets {p1}, {p2}), its own set is {p1, p2}
    expect(rule(p, '/a/util.js')).toBe('route-set')
    expect(p.units[p.placement.get('/a/util.js')!.unit].set).toEqual(['/a/p1.qx', '/a/p2.qx'])
    // and two small modules of the same set share it
    const two = plan([...app(), m('/a/util2.js', 100)].map((x) => (x.id === '/a/p1.qx' || x.id === '/a/p2.qx' ? { ...x, imports: [...x.imports, '/a/util2.js'] } : x)))
    expect(nameOf(two, '/a/util2.js')).toBe(nameOf(two, '/a/util.js'))
  })

  it('what the entry loads counts once: a split point only that entry reaches is loaded after it', () => {
    // routes.js uses `cfg`, and so does p1: cfg is loaded with the entry, its set is {main}
    const mods = app().map((x) => (x.id === '/a/routes.js' ? { ...x, imports: ['/a/cfg.js'] } : x.id === '/a/p1.qx' ? { ...x, imports: [...x.imports, '/a/cfg.js'] } : x))
    const p = plan([...mods, m('/a/cfg.js', 100)])
    expect(p.units[p.placement.get('/a/cfg.js')!.unit].set).toEqual(['/a/main.js'])
    expect(p.placement.get('/a/cfg.js')).toMatchObject({ rule: 'merged', into: '/a/routes.js' })
  })

  it("a package's modules of one route set are one unit; qat and @qatjs/* count as one package", () => {
    const mods = [
      m('/a/main.js', 100, ['/n/qat/a.js', '/n/router/b.js'], { entry: true, dynamicImports: ['/a/p.qx'] }),
      m('/n/qat/a.js', 2500, [], { pkg: 'qat', package: 'qat' }),
      m('/n/router/b.js', 2500, ['/n/qat/a.js'], { pkg: 'qat', package: '@qatjs/router' }),
      m('/a/p.qx', 500, ['/n/form/c.js']),
      m('/n/form/c.js', 4000, ['/n/qat/a.js'], { pkg: 'qat', package: '@qatjs/form' }),
    ]
    const p = plan(mods)
    expect(nameOf(p, '/n/qat/a.js')).toBe('qat')
    expect(nameOf(p, '/n/router/b.js')).toBe('qat')
    expect(rule(p, '/n/qat/a.js')).toBe('package')
    // @qatjs/form: only the page's route, its own unit (named after its package)
    expect(nameOf(p, '/n/form/c.js')).toBe('form')
  })

  it('never makes a cycle between chunks', () => {
    // a (own) → s (own) → b (small, imported by a too): merging b into a would make a ⇄ s
    const mods = [m('/a/main.js', 10, [], { entry: true, dynamicImports: ['/a/p.qx'] }), m('/a/p.qx', 10, ['/a/a.qx']), m('/a/a.qx', 4000, ['/a/s.qx', '/a/b.qx']), m('/a/s.qx', 4000, ['/a/b.qx']), m('/a/b.qx', 100)]
    const p = plan(mods)
    // b: requesters a and s (one edge each); s first by name order would be fine, a would cycle
    const into = p.placement.get('/a/b.qx')!.into
    expect(into).toBe('/a/s.qx')
    // and modules of one import cycle stay together
    const cyc = plan([m('/a/main.js', 10, ['/a/x.js'], { entry: true }), m('/a/x.js', 4000, ['/a/y.js']), m('/a/y.js', 4000, ['/a/x.js'])])
    expect(nameOf(cyc, '/a/x.js')).toBe(nameOf(cyc, '/a/y.js'))
  })

  it('is deterministic: the order of the input does not matter', () => {
    const a = plan(app())
    const b = plan([...app()].reverse())
    expect([...b.placement].sort()).toEqual([...a.placement].sort())
    expect(b.units.map((u) => u.name)).toEqual(a.units.map((u) => u.name))
  })
})
