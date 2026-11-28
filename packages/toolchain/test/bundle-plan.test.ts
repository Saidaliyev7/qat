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
  // D360: a page is never loaded without its layouts — what a layout holds, its pages do not count
  describe('a page under a layout', () => {
    // main → routes → shell (the layout), p1, p2, p404; favs is used by the shell and two pages
    const app = () => [
      m('/a/main.js', 100, ['/a/routes.js'], { entry: true }),
      m('/a/routes.js', 4000, [], { dynamicImports: ['/a/shell.qx', '/a/p1.qx', '/a/p2.qx', '/a/p404.qx'] }),
      m('/a/shell.qx', 500, ['/a/favs.js']),
      m('/a/p1.qx', 1000, ['/a/favs.js', '/a/api.js']),
      m('/a/p2.qx', 1000, ['/a/favs.js', '/a/api.js', '/a/deep.js']),
      m('/a/p404.qx', 100),
      m('/a/favs.js', 300, ['/a/deep.js']),
      m('/a/deep.js', 900),
      m('/a/api.js', 400),
    ]
    const under = new Map(['/a/p1.qx', '/a/p2.qx', '/a/p404.qx'].map((f) => [f, ['/a/shell.qx']]))

    it('without the route table, each group of roots that shares something has a chunk for it', () => {
      const p = plan(app())
      // favs: {shell, p1, p2}; deep: the same; api: {p1, p2}
      expect(p.units[p.placement.get('/a/favs.js')!.unit].set).toEqual(['/a/p1.qx', '/a/p2.qx', '/a/shell.qx'])
    })

    it('with it, what the layout holds is of the layout\'s set — whichever of its pages use it too', () => {
      const p = plan(app(), { under })
      expect(p.units[p.placement.get('/a/favs.js')!.unit].set).toEqual(['/a/shell.qx'])
      // deep: favs and p2 ask for it — it is loaded with the shell, in favs's chunk
      expect(p.placement.get('/a/deep.js')).toMatchObject({ rule: 'merged', into: '/a/favs.js' })
      // (not in the shell's own chunk: the pages import it, and Rolldown moves what chunks share
      // out of a split point's chunk — the plan would not be what is built)
      expect(nameOf(p, '/a/favs.js')).toBe('favs')
      // api is not the shell's: the 404 page would load it for nothing
      expect(rule(p, '/a/api.js')).toBe('route-set')
      expect(p.units[p.placement.get('/a/api.js')!.unit].set).toEqual(['/a/p1.qx', '/a/p2.qx'])
    })

    it('what only the layout uses is still in the layout\'s own chunk', () => {
      const p = plan([...app().map((x) => (x.id === '/a/shell.qx' ? { ...x, imports: [...x.imports, '/a/nav.js'] } : x)), m('/a/nav.js', 100)], { under })
      expect(p.placement.get('/a/nav.js')).toMatchObject({ rule: 'merged', into: '/a/shell.qx' })
    })

    it('a layout every route is under is loaded whatever the route: what it holds is of the entry\'s set', () => {
      const mods = [...app(), m('/n/qat/core.js', 5000), m('/n/qat/deep.js', 900)].map((x) => (x.id.startsWith('/n/') ? { ...x, pkg: 'qat' } : x.id === '/a/main.js' ? { ...x, imports: [...x.imports, '/n/qat/core.js'] } : x.id === '/a/favs.js' ? { ...x, imports: [...x.imports, '/n/qat/deep.js'] } : x))
      const before = plan(mods, { under })
      expect(nameOf(before, '/n/qat/deep.js')).not.toBe(nameOf(before, '/n/qat/core.js'))
      const p = plan(mods, { under, always: ['/a/shell.qx'] })
      expect(p.units[p.placement.get('/a/favs.js')!.unit].set).toEqual(['/a/main.js'])
      // the package's modules the shell brings are the entry's package chunk: one `qat`, not two
      expect(nameOf(p, '/n/qat/deep.js')).toBe(nameOf(p, '/n/qat/core.js'))
      // and the shell is still its own chunk, asked for by the route table
      expect(rule(p, '/a/shell.qx')).toBe('split')
    })

    it('a layout inside a layout: what both hold is of the outer one\'s set', () => {
      const mods = [...app().map((x) => (x.id === '/a/routes.js' ? { ...x, dynamicImports: [...x.dynamicImports, '/a/inner.qx', '/a/p3.qx'] } : x)), m('/a/inner.qx', 200, ['/a/favs.js', '/a/tabs.js']), m('/a/p3.qx', 200, ['/a/tabs.js']), m('/a/tabs.js', 100)]
      const p = plan(mods, { under: new Map([...under, ['/a/inner.qx', ['/a/shell.qx']], ['/a/p3.qx', ['/a/shell.qx', '/a/inner.qx']]]) })
      expect(p.units[p.placement.get('/a/favs.js')!.unit].set).toEqual(['/a/shell.qx'])
      expect(p.units[p.placement.get('/a/tabs.js')!.unit].set).toEqual(['/a/inner.qx'])
    })

    it('a page something else imports too (lazy()) is not known to come with its layout', () => {
      const mods = [...app(), m('/a/elsewhere.js', 10, [], { entry: true, dynamicImports: ['/a/p1.qx'] })]
      // p1 can load without the shell (from the other entry): it counts beside it
      expect(plan(mods, { under }).units[plan(mods, { under }).placement.get('/a/favs.js')!.unit].set).toEqual(['/a/p1.qx', '/a/shell.qx'])
      // (and with the shell around every route of main's table: beside main)
      const p = plan(mods, { under, always: ['/a/shell.qx'] })
      expect(p.units[p.placement.get('/a/favs.js')!.unit].set).toEqual(['/a/main.js', '/a/p1.qx'])
    })

    it('no chunk imports a chunk that imports it, with the route table as without', () => {
      for (const o of [{ under }, { under, always: ['/a/shell.qx'] }]) {
        const p = plan(app(), o)
        const unit = (id: string) => p.placement.get(id)!.unit
        const edges = new Map<number, Set<number>>()
        for (const x of app()) for (const i of x.imports) if (unit(i) !== unit(x.id)) edges.set(unit(x.id), (edges.get(unit(x.id)) ?? new Set()).add(unit(i)))
        for (const [a, tos] of edges) for (const b of tos) expect(edges.get(b)?.has(a) ?? false).toBe(false)
      }
    })
  })
})
