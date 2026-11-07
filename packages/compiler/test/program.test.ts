// The program graph of one file (additions §6.3, Phase 8 B1): what `compile(…, { program: true })`
// says a file declares and does — nodes named by their declarations (never by positions), source
// spans, reads, handlers' write and call sets, value domains — and that asking for it changes
// nothing in the output. Cross-file joining is the toolchain's (packages/toolchain/test/program-graph.test.ts).
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { compile, compileRoutes, moduleGraph, type FileGraph } from '../src/index'
import { PAIRS } from './tsx/pairs'

// (the fixtures declare states to see their nodes, and rarely write them: Phase 10a (a) would make
// those constants, never nodes, D279 — off here; its own case is below)
const graph = (src: string, filename = 'src/a.qx', constState = false): FileGraph => {
  const r = compile(src, { filename, program: true, optimize: { constState, inlineDerived: false } })
  const errors = r.diagnostics.filter((d) => d.severity === 'error')
  if (errors.length) throw new Error(errors.map((d) => `${d.code} ${d.message}`).join('\n'))
  return r.meta.program!
}
const node = (g: FileGraph, id: string) => {
  const n = g.nodes.find((x) => x.id === id)
  if (!n) throw new Error(`no node ${id} in ${g.nodes.map((x) => x.id).join(', ')}`)
  return n
}
const edges = (g: FileGraph, kind?: string) => g.edges.filter((e) => !kind || e[1] === kind).map((e) => e.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' '))

describe('nodes: one per declaration, named by it', () => {
  const src = `import { cart } from './cart.js'
export default function Cart(props: { label: string }) {
  let open = state(false)
  let mode = state<'grid' | 'list'>('grid')
  let user = state<{ name: string } | null>(null)
  let count = state(0)
  let many = derived(count > 1)
  let total = derived(count * 2)
  let rows = load(() => fetch('/rows?n=' + count))
  effect(() => console.log(total))
  watch(count, (now) => { if (now > 9) open = false })
  mount(() => { count = 1 })
  return (
    <section>
      <h1>{props.label}</h1>
      {if (open)}<p>{count}</p>{/if}
      {for (const r of rows.data ?? [])}<i key={r}>{r}</i>{/for}
      <button on:click={() => { count++; rows.reload() }} disabled={many}>+</button>
      <p class:hot={total > 4}>{cart.count}</p>
      <button on:click={() => cart.add(1)}>add</button>
    </section>
  )
}`
  const g = graph(src)
  it('the module, the component, its props and signals, with their kinds', () => {
    expect(node(g, '').kind).toBe('module')
    expect(node(g, 'Cart')).toMatchObject({ kind: 'component', in: '', exported: 'default' })
    expect(node(g, 'Cart.label')).toMatchObject({ kind: 'prop', in: 'Cart' })
    for (const [id, kind] of [['Cart.open', 'state'], ['Cart.count', 'state'], ['Cart.many', 'derived'], ['Cart.total', 'derived'], ['Cart.rows', 'load']]) expect(node(g, id).kind).toBe(kind)
  })
  it('effects, watches, mounts, blocks, bound DOM nodes and handlers: by what they are, numbered per name', () => {
    expect(node(g, 'Cart.effect').kind).toBe('effect')
    expect(node(g, 'Cart.watch').kind).toBe('watch')
    expect(node(g, 'Cart.mount').kind).toBe('mount')
    expect(node(g, 'Cart.{if}').kind).toBe('block')
    expect(node(g, 'Cart.{for}').kind).toBe('block')
    expect(node(g, 'Cart.on:click<button>').kind).toBe('handler')
    expect(node(g, 'Cart.on:click<button>#2').kind).toBe('handler')
    expect(node(g, 'Cart.<h1>')).toMatchObject({ kind: 'dom', tag: 'h1', binds: ['text'] })
    expect(node(g, 'Cart.<button>').binds).toEqual(['disabled'])
  })
  it('every node has a source span: [line, col, endLine, endCol]', () => {
    for (const n of g.nodes) expect(n.span).toEqual([expect.any(Number), expect.any(Number), expect.any(Number), expect.any(Number)])
    expect(node(g, 'Cart.open').span.slice(0, 2)).toEqual([3, 7])
    expect(node(g, 'Cart').span.slice(0, 2)).toEqual([2, 16])
  })
  it('value domains from the declaration: boolean, union members, null | non-null, load states; a first value widened to its kind (9c B1); else opaque', () => {
    expect(node(g, 'Cart.open').domain).toEqual(['false', 'true'])
    expect(node(g, 'Cart.mode').domain).toEqual(["'grid'", "'list'"])
    expect(node(g, 'Cart.user').domain).toEqual(['null', 'non-null'])
    expect(node(g, 'Cart.count').domain).toEqual(['number'])
    expect(node(g, 'Cart.many').domain).toEqual(['false', 'true'])
    expect(node(g, 'Cart.total').domain).toBe('opaque')
    expect(node(g, 'Cart.rows').domain).toEqual(['idle', 'pending', 'ready', 'error'])
  })
  it('type-derived domains (9c B1): props from their declared types (an optional one may be null); a state started from a prop, a comparison or a conditional; a derived conditional of literals', () => {
    const d = graph(`export function Panel(props: { open?: boolean; tone: 'info' | 'danger'; count: number; label?: string; node?: QatNode } & Extra) {
  let shown = state(!!props.open)
  let picked = state(props.tone)
  let size = state(props.count > 3 ? 'many' : 'few')
  let caption = state(props.label ?? 'none')
  let side = derived(shown ? 'left' : 'right')
  let n = state(props.count)
  return <p>{shown}{picked}{size}{caption}{side}{n}{props.node}{props.extra}</p>
}
export function Row({ selected = false, tone }: { selected?: boolean; tone: 'a' | 'b' }) {
  let on = state(selected)
  return <p>{on}{tone}</p>
}`).nodes
    const dom = (id: string) => d.find((n) => n.id === id)?.domain
    expect(dom('Panel.open')).toEqual(['false', 'true', 'null'])
    expect(dom('Panel.tone')).toEqual(["'info'", "'danger'"])
    expect(dom('Panel.count')).toEqual(['number'])
    expect(dom('Panel.label')).toEqual(['string', 'null'])
    expect(dom('Panel.node')).toBe('opaque') // (a type the graph cannot name)
    expect(dom('Panel.extra')).toBe('opaque') // (from an intersection with a named type)
    expect(dom('Panel.shown')).toEqual(['false', 'true'])
    expect(dom('Panel.picked')).toEqual(["'info'", "'danger'"]) // (a state started from a prop: the prop's type)
    expect(dom('Panel.size')).toEqual(['string']) // (a state's first value widens, as TypeScript types it)
    expect(dom('Panel.caption')).toEqual(['string']) // (label ?? 'none': never null)
    expect(dom('Panel.side')).toEqual(["'left'", "'right'"]) // (a derived is its expression: no widening)
    expect(dom('Panel.n')).toEqual(['number'])
    expect(dom('Row.selected')).toEqual(['false', 'true', 'null'])
    expect(dom('Row.on')).toEqual(['false', 'true', 'null'])
    expect(dom('Row.tone')).toEqual(["'a'", "'b'"])
  })
  it('a props type of this file, by name: an interface, an alias, an alias of a union (9c B1)', () => {
    const d = graph(`type Tone = 'info' | 'danger'
interface Base { disabled?: boolean; tone: Tone }
type Own = { size: 'sm' | 'md' }
export function Chip(props: Base & Own & { label: string }) {
  return <p>{props.disabled}{props.tone}{props.size}{props.label}</p>
}`).nodes
    const dom = (id: string) => d.find((n) => n.id === id)?.domain
    expect([dom('Chip.disabled'), dom('Chip.tone'), dom('Chip.size'), dom('Chip.label')]).toEqual([['false', 'true', 'null'], ["'info'", "'danger'"], ["'sm'", "'md'"], ['string']])
  })
  it("a primitive-only type argument (D36's plain signal) gives its primitive kinds; a literal its kind covers is left out", () => {
    const d = graph(`export function P() {
  let a = state<number | null>(null)
  let b = state<number>(0)
  let c = state<string | undefined>()
  let e = state<'x' | 'y' | 1 | -2>('x')
  let f = state<'x' | string>('x')
  let h = state<boolean | null>(null)
  let i = state<(1 | 2) | bigint>(1)
  let j = state<symbol | void>()
  let k = state<\`id-\${string}\`>('id-1')
  let l = state<never>()
  let m = state<{ n: number } | number>(0)
  let n = state<number[]>([])
  return <p>{a}{b}{c}{e}{f}{h}{i}{j}{k}{m}{n}</p>
}`)
    expect(node(d, 'P.a').domain).toEqual(['number', 'null'])
    expect(node(d, 'P.b').domain).toEqual(['number'])
    expect(node(d, 'P.c').domain).toEqual(['string', 'null'])
    expect(node(d, 'P.e').domain).toEqual(["'x'", "'y'", '1', '-2'])
    expect(node(d, 'P.f').domain).toEqual(['string'])
    expect(node(d, 'P.h').domain).toEqual(['false', 'true', 'null'])
    expect(node(d, 'P.i').domain).toEqual(['1', '2', 'bigint'])
    expect(node(d, 'P.j').domain).toEqual(['symbol', 'null'])
    expect(node(d, 'P.k').domain).toEqual(['string'])
    expect(node(d, 'P.l').domain).toBe('opaque')
    // (not primitive-only: D36 keeps them deep-capable, and the graph says no more than it knows)
    expect(node(d, 'P.m').domain).toBe('opaque')
    expect(node(d, 'P.n').domain).toBe('opaque')
  })
  it('reads: what depends on each signal (DOM nodes, blocks, derived values, loads, effects, watches)', () => {
    const reads = edges(g, 'reads')
    expect(reads).toContain('Cart.{if} reads Cart.open')
    expect(reads).toContain('Cart.many reads Cart.count')
    expect(reads).toContain('Cart.rows reads Cart.count')
    expect(reads).toContain('Cart.effect reads Cart.total')
    expect(reads).toContain('Cart.watch reads Cart.count')
    expect(reads).toContain('Cart.<h1> reads Cart.label')
    expect(reads).toContain('Cart.{for} reads Cart.rows')
    // (another module's store field: a ref, resolved when the files are joined)
    expect(reads).toContain('Cart.<p>#2 reads {"spec":"./cart.js","name":"cart","path":["count"]}')
  })
  it('handlers, effects and mounts carry their write set and call set', () => {
    expect(node(g, 'Cart.on:click<button>')).toMatchObject({ writes: ['Cart.count'], calls: ['Cart.rows'] })
    expect(node(g, 'Cart.on:click<button>#2').calls).toEqual([{ spec: './cart.js', name: 'cart', path: ['add'] }])
    expect(node(g, 'Cart.watch').writes).toEqual(['Cart.open'])
    expect(node(g, 'Cart.mount').writes).toEqual(['Cart.count'])
    expect(node(g, 'Cart.effect').writes).toBeUndefined()
  })
  it('exports and imports', () => {
    expect(g.exports).toEqual({ default: 'Cart' })
    expect(g.imports).toEqual([{ spec: './cart.js' }])
  })
})

describe('across components of a file and to other files', () => {
  it('renders, props passed to a child, a child event reaching the handler (emits)', () => {
    const g = graph(`import Row from './row.qx'
function Child({ value }: { value: number }) {
  let emit = emits<{ pick: number }>()
  return <button on:click={() => emit('pick', value)}>{value}</button>
}
export default function Parent() {
  let n = state(0)
  return <div><Child value={n} on:pick={(v) => (n = v)} /><Row n={n} on:done={() => n = 0} /></div>
}`)
    expect(edges(g, 'renders')).toEqual(['Parent renders Child', 'Parent renders {"spec":"./row.qx","name":"default"}'])
    expect(edges(g, 'reads')).toContain('Child.value reads Parent.n')
    expect(edges(g, 'reads')).toContain('{"spec":"./row.qx","name":"default","path":["n"]} reads Parent.n')
    expect(node(g, 'Child.emit:pick').kind).toBe('event')
    expect(node(g, 'Child.on:click<button>').calls).toEqual(['Child.emit:pick'])
    expect(edges(g, 'emits')).toEqual(['Child.emit:pick emits Parent.on:pick<Child>', '{"spec":"./row.qx","name":"default","path":["emit:done"]} emits Parent.on:done<Row>'])
    expect(node(g, 'Parent.on:pick<Child>').writes).toEqual(['Parent.n'])
  })
  it('provide and inject carry their key: a module key, an import, Symbol.for', () => {
    const g = graph(`import { Theme } from './keys.js'
const Local = Symbol('local')
export default function A() {
  provide(Theme, 'dark')
  provide(Local, 1)
  provide(Symbol.for('qat.x'), 2)
  const t = inject(Theme)
  return <p>{t}</p>
}`)
    expect(node(g, 'A.provide:Theme').token).toEqual({ spec: './keys.js', name: 'Theme' })
    expect(node(g, 'A.provide:Local').token).toBe('Local')
    expect(node(g, 'A.provide:qat_x')).toBeTruthy()
    expect(node(g, 'A.inject:Theme')).toMatchObject({ kind: 'inject', token: { spec: './keys.js', name: 'Theme' } })
  })
  it('a form, a bind:, a local function a handler calls (followed), the props object', () => {
    const g = graph(`import { form } from '@qatjs/form'
export default function F(props: { start: string }) {
  let f = form({ email: { required: true } })
  let text = state(props.start)
  function clear() { text = '' }
  return <form on:submit={f.submit(() => clear())}><input bind:value={text} /><p>{props.start}</p></form>
}`)
    expect(node(g, 'F.f')).toMatchObject({ kind: 'form', domain: ['pristine', 'dirty', 'submitting', 'submitted', 'invalid'] })
    expect(node(g, 'F.on:submit<form>')).toMatchObject({ calls: ['F.f'], writes: ['F.text'] })
    expect(node(g, 'F.bind:value<input>').writes).toEqual(['F.text'])
    expect(node(g, 'F.start').kind).toBe('prop')
    expect(edges(g, 'reads')).toContain('F.<p> reads F.start')
  })
})

describe('plain modules and route tables (the analysis the boundary checks use; compileRoutes)', () => {
  it('a store: its fields (state, derived, actions), what derived fields read, what actions write', () => {
    const g = moduleGraph('src/cart.js', `import { store } from '@qatjs/store'
import { signal, computed } from '@qatjs/core'
export const flag = signal(false)
export const twice = computed(() => flag() ? 2 : 1)
export const cart = store({
  state: { items: [], open: false },
  derived: { count: (s) => s.items.length, empty: (s) => s.items.length === 0 },
  actions: { add(s, x) { s.items.push(x) }, clear(s) { s.items = []; s.open = false } },
})`)!
    expect(node(g, 'cart')).toMatchObject({ kind: 'store', in: '' })
    expect(node(g, 'cart.items').kind).toBe('state')
    expect(node(g, 'cart.open').domain).toEqual(['false', 'true'])
    expect(node(g, 'cart.empty').domain).toEqual(['false', 'true'])
    expect(node(g, 'cart.add')).toMatchObject({ kind: 'action', writes: ['cart.items'] })
    expect(node(g, 'cart.clear').writes).toEqual(['cart.items', 'cart.open'])
    expect(edges(g, 'reads')).toEqual(expect.arrayContaining(['cart.count reads cart.items', 'twice reads flag']))
    expect(node(g, 'flag')).toMatchObject({ kind: 'state', domain: ['false', 'true'] })
    expect(g.exports).toEqual({ flag: 'flag', twice: 'twice', cart: 'cart' })
  })
  it('a route table: a node per route, what it renders, the remotes it mounts, its split points', () => {
    const r = compileRoutes(`import { layout, page, router } from '@qatjs/router'
import { remote } from '@qatjs/federate'
export default router({
  '/': layout('./shell.qx', { '/': page('./home.qx'), '/u/:id': page('./user.qx', { catch: './oops.qx', budget: '20kb' }) }),
  '/pay/**': remote('payments', './routes'),
  '*': page('./404.qx'),
})`, { filename: 'src/routes.js', program: true })
    const g = r.program!
    expect(g.nodes.filter((n) => n.kind === 'route').map((n) => n.id)).toEqual(['/', '/u/:id', '*', '/pay/**'])
    expect(edges(g, 'renders')).toContain('/u/:id renders {"spec":"./user.qx","name":"default"}')
    // (a `catch:` page renders only on an error: not the initial set's)
    expect(edges(g, 'renders')).not.toContain('/u/:id renders {"spec":"./oops.qx","name":"default"}')
    expect(edges(g, 'catches')).toEqual(['/u/:id catches {"spec":"./oops.qx","name":"default"}'])
    expect(node(g, '/u/:id').budget).toBe(20000)
    expect(node(g, '/').budget).toBeUndefined()
    expect(edges(g, 'imports')).toEqual(['/pay/** imports {"spec":"remote:payments","name":"./routes"}'])
    expect(node(g, '/pay/**').remote).toBe('payments')
    expect(g.imports).toEqual(expect.arrayContaining([{ spec: './home.qx', dynamic: true }]))
  })
})

describe('ids are names, never positions', () => {
  const base = `export default function A() {
  let a = state(0)
  let b = state(0)
  effect(() => console.log(a))
  return <div><p>{a}</p><button on:click={() => b++}>{b}</button></div>
}`
  it('lines and code added elsewhere move spans, not ids', () => {
    const before = graph(base)
    const after = graph('// a comment\n\n' + base.replace('let b = state(0)', 'let b = state(0)\n  const unrelated = 1 + 2'))
    expect(after.nodes.map((n) => n.id)).toEqual(before.nodes.map((n) => n.id))
    expect(after.edges).toEqual(before.edges)
    expect(node(after, 'A.a').span[0]).toBe(node(before, 'A.a').span[0] + 2)
  })
  it('a state nothing writes is a constant in a build (10a (a)): no node, and what it fills is static', () => {
    const ids = graph(base, 'src/a.qx', true).nodes.map((n) => n.id)
    expect(ids).not.toContain('A.a')
    expect(ids).not.toContain('A.<p>')
    expect(ids).toContain('A.b')
  })
  it('a second construct of a kind is numbered; adding one of another kind renames nothing', () => {
    const g = graph(base.replace('return', 'effect(() => console.log(b))\n  watch(a, () => {})\n  return'))
    expect(g.nodes.map((n) => n.id)).toEqual(expect.arrayContaining(['A.effect', 'A.effect#2', 'A.watch', 'A.<p>', 'A.on:click<button>']))
  })
})

describe('asking for the graph changes nothing in the output', () => {
  const samples = join(import.meta.dirname, '__samples__')
  const sources: [string, string][] = Object.entries(PAIRS).flatMap(([name, [qx, tsx]]) => [
    [name + '.qx', qx],
    [name + '.tsx', tsx],
  ])
  it.each(sources.slice(0, 80))('%s', (name, src) => {
    const filename = name.endsWith('.tsx') ? 'src/c.tsx' : 'src/c.qx'
    const a = compile(src, { filename })
    const b = compile(src, { filename, program: true })
    expect(b.code).toBe(a.code)
    expect(b.diagnostics).toEqual(a.diagnostics)
  })
  it('(the samples exist)', () => {
    expect(readdirSync(samples).length).toBeGreaterThan(0)
    expect(readFileSync(join(samples, 'state.js'), 'utf8')).toBeTruthy()
  })
})

describe('.qx and .tsx: the same component, the same subgraph (ids differ only by file)', () => {
  /** a graph without what the surfaces legitimately differ in: spans, and the `qat` import of .tsx */
  const shape = (g: FileGraph) => ({
    nodes: g.nodes.map(({ span, ...n }) => (void span, n)),
    edges: g.edges,
    exports: g.exports,
    reexports: g.reexports,
    imports: g.imports.filter((i) => i.spec !== '@qatjs/core'),
  })
  for (const [name, [qx, tsx]] of Object.entries(PAIRS))
    it(name, () => {
      const a = compile(qx, { filename: 'src/c.qx', program: true })
      const b = compile(tsx, { filename: 'src/c.tsx', program: true })
      if (a.diagnostics.some((d) => d.severity === 'error') || b.diagnostics.some((d) => d.severity === 'error')) return
      expect(shape(b.meta.program!)).toEqual(shape(a.meta.program!))
    })
})
