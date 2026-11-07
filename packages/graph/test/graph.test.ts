// @qatjs/graph: the reader every tool uses — readers, writers, reach, diff, merge, find.
import { describe, expect, it } from 'vitest'
import { Graph, diff, merge, readGraph } from '@qatjs/graph'

const SCHEMA = 'https://qat.dev/schema/graph/v1.json'
const g = readGraph({
  $schema: SCHEMA,
  version: 1,
  nodes: [
    { id: 'src/cart.js', kind: 'module' },
    { id: 'src/cart.js#cart', kind: 'store', in: 'src/cart.js' },
    { id: 'src/cart.js#cart.items', kind: 'state', in: 'src/cart.js#cart', domain: 'opaque' },
    { id: 'src/cart.js#cart.count', kind: 'derived', in: 'src/cart.js#cart' },
    { id: 'src/cart.js#cart.add', kind: 'action', in: 'src/cart.js#cart', writes: ['src/cart.js#cart.items'] },
    { id: 'src/a.qx', kind: 'module' },
    { id: 'src/a.qx#A', kind: 'component', in: 'src/a.qx' },
    { id: 'src/a.qx#A.<p>', kind: 'dom', in: 'src/a.qx#A' },
    { id: 'src/a.qx#A.on:click<button>', kind: 'handler', in: 'src/a.qx#A', calls: ['src/cart.js#cart.add'] },
    { id: 'src/routes.js#/a', kind: 'route', path: '/a' },
  ],
  edges: [
    ['src/cart.js#cart.count', 'reads', 'src/cart.js#cart.items'],
    ['src/cart.js#cart.add', 'writes', 'src/cart.js#cart.items'],
    ['src/a.qx#A.<p>', 'reads', 'src/cart.js#cart.count'],
    ['src/a.qx#A.on:click<button>', 'calls', 'src/cart.js#cart.add'],
    ['src/a.qx', 'imports', 'src/cart.js'],
    ['src/routes.js#/a', 'renders', 'src/a.qx#A'],
  ],
})

describe('@qatjs/graph', () => {
  it('readers and writers, of a node and of what it declares', () => {
    expect(g.readers('src/cart.js#cart.count')).toEqual(['src/a.qx#A.<p>'])
    expect(g.readers('src/cart.js#cart.items')).toEqual(['src/cart.js#cart.count'])
    expect(g.readers('src/cart.js#cart').sort()).toEqual(['src/a.qx#A.<p>', 'src/cart.js#cart.count'])
    expect(g.writers('src/cart.js#cart.items')).toEqual(['src/cart.js#cart.add'])
    expect(g.writers('src/cart.js#cart')).toEqual(['src/cart.js#cart.add'])
  })
  it('reach: along edges and into declarations; by kind; inwards; to a depth', () => {
    expect([...g.reach('src/routes.js#/a')]).toEqual(expect.arrayContaining(['src/a.qx#A', 'src/a.qx#A.on:click<button>', 'src/cart.js#cart.add', 'src/cart.js#cart.items']))
    expect([...g.reach('src/a.qx#A.on:click<button>', { kinds: ['calls', 'writes'] })]).toEqual(['src/a.qx#A.on:click<button>', 'src/cart.js#cart.add', 'src/cart.js#cart.items'])
    expect([...g.reach('src/cart.js#cart.items', { direction: 'in', kinds: ['reads'] })]).toEqual(['src/cart.js#cart.items', 'src/cart.js#cart.count', 'src/a.qx#A.<p>'])
    expect([...g.reach('src/routes.js#/a', { depth: 1 })]).toEqual(['src/routes.js#/a', 'src/a.qx#A'])
  })
  it('find: an id, a short name, a route path', () => {
    expect(g.find('cart.items').map((n) => n.id)).toEqual(['src/cart.js#cart.items'])
    expect(g.find('A', 'component').map((n) => n.id)).toEqual(['src/a.qx#A'])
    expect(g.find('/a', 'route').map((n) => n.id)).toEqual(['src/routes.js#/a'])
  })
  it('diff: nodes added, removed and changed (by field); edges added and removed', () => {
    const b = new Graph({
      nodes: [...g.nodes.filter((n) => n.id !== 'src/routes.js#/a').map((n) => (n.id === 'src/a.qx#A.<p>' ? { ...n, span: [9, 1, 9, 4] } : n)), { id: 'src/b.qx#B', kind: 'component' }],
      edges: [...g.edges.filter((e) => e[1] !== 'renders'), ['src/b.qx#B', 'reads', 'src/cart.js#cart.count']],
    })
    const d = diff(g, b)
    expect(d.nodes).toEqual({ added: ['src/b.qx#B'], removed: ['src/routes.js#/a'], changed: [{ id: 'src/a.qx#A.<p>', fields: ['span'] }] })
    expect(d.edges).toEqual({ added: [['src/b.qx#B', 'reads', 'src/cart.js#cart.count']], removed: [['src/routes.js#/a', 'renders', 'src/a.qx#A']] })
    expect(diff(g, g)).toEqual({ nodes: { added: [], removed: [], changed: [] }, edges: { added: [], removed: [] } })
  })
  it("merge: a remote's ids get its name; its expose replaces the shell's placeholder", () => {
    const shell = new Graph({ nodes: [{ id: 'src/routes.js#/pay/**', kind: 'route' }, { id: 'pay:qat.federate.js#./routes', kind: 'remote' }], edges: [['src/routes.js#/pay/**', 'imports', 'pay:qat.federate.js#./routes']] })
    const remote = new Graph({ name: 'pay', nodes: [{ id: 'qat.federate.js#./routes', kind: 'expose' }, { id: 'src/routes.js', kind: 'module' }], edges: [['qat.federate.js#./routes', 'imports', 'src/routes.js']] })
    const m = merge(shell, remote)
    expect(m.node('pay:qat.federate.js#./routes')?.kind).toBe('expose')
    expect([...m.reach('src/routes.js#/pay/**')]).toEqual(['src/routes.js#/pay/**', 'pay:qat.federate.js#./routes', 'pay:src/routes.js'])
  })
  it('readGraph: text or object; refuses what is not a graph; validates on request', () => {
    expect(readGraph(JSON.stringify(g.toJSON())).toJSON()).toEqual(g.toJSON())
    expect(() => readGraph({ $schema: 'https://qat.dev/schema/report/v1.json', version: 1 })).toThrow(/not a Qat program graph/)
    expect(() => readGraph({ $schema: SCHEMA, version: 1, nodes: [{ id: 'x', kind: 'nope' }], edges: [] }, { validate: true })).toThrow()
  })
  it('readGraph: v1 and v2 alike (D207); toJSON writes v2', () => {
    expect(g.toJSON()).toMatchObject({ $schema: 'https://qat.dev/schema/graph/v2.json', version: 2 })
    expect(readGraph({ ...g.toJSON(), $schema: SCHEMA, version: 1 }, { validate: true }).toJSON()).toEqual(g.toJSON())
    expect(readGraph(g.toJSON(), { validate: true }).nodes).toEqual(g.nodes)
  })
})
