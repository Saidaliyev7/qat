// `invariant(cond, message)` (9c B6, @qatjs/core/invariant): kept where something checks it (dev, tests,
// --explore) as `invariant(() => cond, message, 'file:line Component')`; removed, with its import,
// from a build; QX-INVARIANT-UNMODELED for what the condition reads that no event changes.
import { describe, expect, it } from 'vitest'
import { compile, qx2tsx } from '../../src/index'

// (the fixtures' states stand for what an event changes, and are seldom written: 10a (a) off, D279)
const run = (src: string, o: Record<string, unknown> = { dev: true }, filename = 'src/save.qx') => compile(src, { filename, optimize: { constState: false, inlineDerived: false }, ...o })
const codes = (r: { diagnostics: { code: string }[] }) => r.diagnostics.map((d) => d.code)

const SAVE = `import { api } from './api.js'
export default function Save({ max = 3 }) {
  let saving = state(false)
  let tries = state(0)
  let r = load(() => api.get(), { manual: true })
  invariant(!saving || r.pending, 'saving only while a request is out')
  invariant(tries <= max, 'a few tries')
  return <button on:click={() => (saving = true)}>Save</button>
}`

describe('invariant: kept in dev and tests, as a function with where it is written', () => {
  it('the condition as a function (signals read, a load’s pending its loading), the message, file:line and the component', () => {
    const r = run(SAVE)
    expect(codes(r)).toEqual([])
    expect(r.code).toContain(`import { invariant } from '@qatjs/core/invariant'`)
    expect(r.code).toContain(`invariant(() => !saving() || r.loading, 'saving only while a request is out', "src/save.qx:6 Save")`)
    // (a destructured prop reads live, its default included)
    expect(r.code).toContain(`invariant(() => tries() <= (props.max !== undefined ? props.max : 3), 'a few tries', "src/save.qx:7 Save")`)
    expect(r.meta.invariants).toEqual([
      { component: 'Save', message: 'saving only while a request is out', expr: '!saving || r.pending', line: 6, col: 3, unmodeled: [] },
      { component: 'Save', message: 'a few tries', expr: 'tries <= max', line: 7, col: 3, unmodeled: [] },
    ])
  })
  it('a recording build names the file by its graph path; `invariant: true` keeps it without dev', () => {
    expect(run(SAVE, { record: 'src/x.qx', invariant: true }).code).toContain(`"src/x.qx:6 Save"`)
    // (a Windows path, the same name: graph ids are module paths, 14 D)
    expect(run(SAVE, { record: 'src\\x.qx', invariant: true }).code).toContain(`"src/x.qx:6 Save"`)
  })
  it('imported from @qatjs/core/invariant: the same macro, the import reused, no QX-RESERVED', () => {
    const r = run(`import { invariant } from '@qatjs/core/invariant'\nexport default function A() {\n  let n = state(0)\n  invariant(n >= 0, 'never negative')\n  return <p>{n}</p>\n}`)
    expect(codes(r)).toEqual([])
    expect(r.code.match(/from '@qatjs\/core\/invariant'/g)).toHaveLength(1)
    expect(r.code).toContain(`invariant(() => n() >= 0, 'never negative', "src/save.qx:4 A")`)
  })
  it('now() is the time the explorer controls (Date.now()); a message may be omitted (the condition is it)', () => {
    const r = run(`export default function T() {\n  let at = state(0)\n  invariant(now() - at < 60_000)\n  return <p>{at}</p>\n}`)
    expect(r.code).toContain(`invariant(() => Date.now() - at() < 60_000, "now() - at < 60_000", "src/save.qx:3 T")`)
  })
  it('at module scope: a store’s rule, with no component', () => {
    const r = run(`let count = state(0)\nexport const add = () => count++\ninvariant(count < 100, 'bounded')\nexport default function C() {\n  return <p>{count}</p>\n}`)
    expect(r.code).toContain(`invariant(() => count() < 100, 'bounded', "src/save.qx:3")`)
    expect(r.meta.invariants?.[0].component).toBeNull()
  })
  it('in .tsx: the import from @qatjs/core/invariant is the macro', () => {
    const r = run(`import { state } from '@qatjs/core'\nimport { invariant } from '@qatjs/core/invariant'\nexport default function A() {\n  const n = state(0)\n  invariant(n() >= 0, 'never negative')\n  return <p>{n()}</p>\n}`, { dev: true }, 'src/a.tsx')
    expect(r.code).toContain(`invariant(() => n() >= 0, 'never negative', "src/a.tsx:5 A")`)
  })
})

describe('invariant: removed from a build', () => {
  it('the statement and its import go; nothing of the rule is left', () => {
    const r = run(`import { invariant } from '@qatjs/core/invariant'\n` + SAVE, {})
    expect(r.code).not.toMatch(/invariant|saving only while/)
    expect(r.meta.invariants).toHaveLength(2)
  })
})

describe('invariant: errors', () => {
  it('not a statement in a component body or at module scope: QX-MACRO-PLACEMENT', () => {
    expect(codes(run(`export default function A() {\n  let n = state(0)\n  const f = () => invariant(n >= 0, 'x')\n  return <p on:click={f}>{n}</p>\n}`))).toContain('QX-MACRO-PLACEMENT')
    expect(codes(run(`export default function A() {\n  let n = state(0)\n  if (n) invariant(n >= 0, 'x')\n  return <p>{n}</p>\n}`))).toContain('QX-MACRO-PLACEMENT')
  })
  it('no condition, or too many arguments: QX-MACRO-ARGS', () => {
    expect(codes(run(`export default function A() {\n  invariant()\n  return <p />\n}`))).toContain('QX-MACRO-ARGS')
    expect(codes(run(`export default function A() {\n  invariant(true, 'a', 'b')\n  return <p />\n}`))).toContain('QX-MACRO-ARGS')
  })
  it('a name `invariant` of the user’s own in .qx: QX-RESERVED', () => {
    expect(codes(run(`const invariant = (x) => x\nexport default function A() {\n  return <p />\n}`))).toContain('QX-RESERVED')
  })
})

describe('QX-INVARIANT-UNMODELED: what no event changes, never passed silently', () => {
  const unmodeled = (body: string) => {
    const r = run(`import { cart } from './cart.js'\nimport { form } from '@qatjs/form'\nlet plain = 0\nfunction helper() { return 1 }\nexport default function A({ open }) {\n  let n = state(0)\n  let f = form({ a: {} })\n  let local = 1\n  ${body}\n  return <p>{n}</p>\n}`)
    return r.meta.invariants?.[0].unmodeled
  }
  it('signals, props, imports (stores), what a package makes (a form), literals and the condition’s own arrows: modeled', () => {
    expect(unmodeled(`invariant(!open || n > 0 && cart.count() >= 0 && !f.submitting && [1].every((x) => x > 0 && Math.abs(x) < Infinity), 'ok')`)).toEqual([])
  })
  it('the outside world, a plain variable, a call of a local function, a load’s startedAt: unmodeled, with a warning', () => {
    expect(unmodeled(`invariant(document.title !== '' && localStorage.length >= 0, 'x')`)).toEqual(['document', 'localStorage'])
    expect(unmodeled(`invariant(plain + local >= 0, 'x')`)).toEqual(['plain', 'local'])
    expect(unmodeled(`invariant(helper() > 0, 'x')`)).toEqual(['helper()'])
    const r = run(`export default function A() {\n  let r = load(() => fetch('/x'))\n  invariant(r.startedAt > 0, 'x')\n  return <p />\n}`)
    expect(r.meta.invariants?.[0].unmodeled).toEqual(['r.startedAt'])
    const d = r.diagnostics.find((x) => x.code === 'QX-INVARIANT-UNMODELED')!
    expect(d.severity).toBe('warning')
    expect(d.message).toBe("The rule 'x' reads `r.startedAt`, which no event changes: --explore evaluates it, but cannot drive it")
  })
})

describe('the shadow TSX: invariant and now() are typed globals of .qx', () => {
  it('a .qx with a rule has no type the shadow cannot name', () => {
    const t = qx2tsx(`export default function A() {\n  let n = state(0)\n  invariant(now() > n, 'x')\n  return <p>{n}</p>\n}`, { filename: 'a.qx' })
    expect(t.code).toContain('invariant(')
  })
})
