// Corpus: diagnostics — reserved names (B5), lints (B9, B4), placement, TS, setup rules, JSON shape.
import * as nodeModule from 'node:module'
import { describe, expect, it } from 'vitest'
import { RESERVED, toJSON } from '../../src/index'
import { codes, qx } from '../harness'

const first = (src: string, options?: object) => qx(src, options).diagnostics[0]
/** Node's own TypeScript stripper, the compiler's safety net (Node ≥ 22.13; not on 22.12, D117) */
const stripper = typeof (nodeModule as { stripTypeScriptTypes?: unknown }).stripTypeScriptTypes === 'function'

describe('reserved identifiers (B5)', () => {
  it('the list is exported', () => {
    expect(RESERVED).toEqual([
      'state', 'derived', 'load', 'effect', 'watch', 'mount', 'unmount', 'idle', 'visible', 'resize', 'lazy', 'emits', 'emit', 'expose',
      'provide', 'inject', 'raw', 'shallow', 'ref', 'untrack', 'batch', 'defer', 'transition', 'invariant', 'static',
    ])
  })
  it('importing a reserved name, with an alias fix-it named after the module', () => {
    const d = first(`import { load } from 'js-yaml'`)
    expect(d.code).toBe('QX-RESERVED')
    expect(d.message).toContain('imported')
    expect(d.fix!.edits[0].text).toBe('load as loadJsYaml')
  })
  it('declaring one, with a rename fix-it covering every reference', () => {
    const d = first(`const state = 1; console.log(state, state)`)
    expect(d.code).toBe('QX-RESERVED')
    expect(d.fix!.edits.map((e) => e.text)).toEqual(['myState', 'myState', 'myState'])
  })
  it('as a parameter', () => expect(codes(`function f(ref) { return ref }`)).toContain('QX-RESERVED'))
  it('as a catch parameter', () => expect(codes(`try {} catch (effect) {}`)).toContain('QX-RESERVED'))
  it('as a function or class name', () => {
    expect(codes(`function mount() {}`)).toContain('QX-RESERVED')
    expect(codes(`class watch {}`)).toContain('QX-RESERVED')
  })
  it('shadowing in a nested scope', () => expect(codes(`export default function A() { if (1) { let batch = 2 } return <p/> }`)).toContain('QX-RESERVED'))
  it('destructuring', () => expect(codes(`const { provide } = obj`)).toContain('QX-RESERVED'))
  it('`let emit = emits<…>()` is the one allowed declaration of emit', () => {
    expect(codes(`export default function A() { let emit = emits<{ a: 1 }>(); return <p/> }`)).toEqual([])
    expect(codes(`const emit = () => 1`)).toContain('QX-RESERVED')
  })
  it('reserved for later phases: not available yet', () => {
    for (const name of ['visible', 'resize', 'lazy']) expect(codes(`export default function A() { ${name}(() => 1); return <p/> }`)).toContain('QX-NOT-AVAILABLE')
    // defer and transition arrived in Phase 3 (@qatjs/core/schedule)
    expect(codes(`export default function A() { defer(() => 1); transition(() => 1); return <p/> }`)).toEqual([])
  })
})

describe('QX-REACTIVE-ARG (B9)', () => {
  it('a state passed by value in setup code warns, with two fix-its', () => {
    const r = qx(`export default function A() { let n = state(0); track(n); return <p/> }`)
    expect(r.warnings.map((d) => d.code)).toEqual(['QX-REACTIVE-ARG'])
    expect(r.warnings[0].fix!.edits[0].text).toBe('ref(n)')
    expect(r.warnings[0].fixes![0].edits[0].text).toBe('() => n')
    expect(r.code).toContain('track(n())')
  })
  it('derived and load values warn too', () => {
    expect(codes(`export default function A() { let d = derived(1); use(d); return <p/> }`)).toEqual(['QX-REACTIVE-ARG'])
    expect(codes(`export default function A() { let r = load(() => 1); use(r); return <p/> }`)).toEqual(['QX-REACTIVE-ARG'])
  })
  it('not in JSX expressions (they re-run anyway)', () => expect(codes(`export default function A() { let n = state(0); return <p>{format(n)}</p> }`)).toEqual([]))
  it('not inside closures (read at call time)', () => expect(codes(`export default function A() { let n = state(0); const f = () => save(n); return <p/> }`)).toEqual([]))
  it('not for macros and known pure APIs', () => {
    expect(codes(`export default function A() { let n = state({}); console.log(n); JSON.stringify(n); String(n); Math.max(n, 1); return <p/> }`)).toEqual([])
  })
  it('suppressed on the line or the line before', () => {
    expect(codes(`export default function A() { let n = state(0); track(n) // qat-ignore reactive-arg\n return <p/> }`)).toEqual([])
    expect(codes(`export default function A() { let n = state(0)\n // qat-ignore reactive-arg\n track(n); return <p/> }`)).toEqual([])
  })
  it('turned off by lint config', () => {
    expect(codes(`export default function A() { let n = state(0); track(n); return <p/> }`, { lint: { 'reactive-arg': 'off' } })).toEqual([])
  })
  it('raised to an error by lint config', () => {
    expect(qx(`export default function A() { let n = state(0); track(n); return <p/> }`, { lint: { 'reactive-arg': 'error' } }).errors.map((d) => d.code)).toEqual(['QX-REACTIVE-ARG'])
  })
})

describe('QX-PROXY-ESCAPE (B4)', () => {
  it('deep state passed to a package function warns with a raw() fix-it', () => {
    const r = qx(`import { plot } from 'chart-lib'
      export default function A() { let data = state([1, 2]); plot(data); return <p/> }`)
    expect(r.warnings.map((d) => d.code)).toEqual(['QX-PROXY-ESCAPE'])
    expect(r.warnings[0].fix!.edits[0].text).toBe('raw(data)')
  })
  it('a member call on a package import', () => {
    expect(codes(`import lib from 'lodash'
      export default function A() { let o = state({}); lib.cloneDeep(o); return <p/> }`)).toEqual(['QX-PROXY-ESCAPE'])
  })
  it('relative imports and shallow state get the closure-rule lint instead', () => {
    expect(codes(`import { plot } from './plot'
      export default function A() { let data = state([1]); plot(data); return <p/> }`)).toEqual(['QX-REACTIVE-ARG'])
    expect(codes(`import { plot } from 'chart-lib'
      export default function A() { let data = shallow([1]); plot(data); return <p/> }`)).toEqual(['QX-REACTIVE-ARG'])
  })
})

describe('setup rules', () => {
  it('async components', () => expect(codes(`export default async function A() { return <p/> }`)).toContain('QX-ASYNC-SETUP'))
  it('await in an async component body', () => expect(codes(`export default async function A() { const x = await get(); return <p/> }`).filter((c) => c === 'QX-ASYNC-SETUP')).toHaveLength(2))
  it('await in a non-async component is a syntax error', () => expect(codes(`export default function A() { const x = await get(); return <p/> }`)).toEqual(['QX-PARSE']))
  it('await inside a nested async function is fine', () => expect(codes(`export default function A() { const go = async () => { await get() }; return <p/> }`)).toEqual([]))
  it('assigning to a destructured prop', () => expect(codes(`export default function A({ v }) { v = 2; return <p/> }`)).toContain('QX-PROP-ASSIGN'))
  it('assigning to props.x', () => expect(codes(`export default function A(props) { props.v = 2; return <p/> }`)).toContain('QX-PROP-ASSIGN'))
  it('state inside an if block in a component', () => expect(codes(`export default function A() { if (x) { let n = state(0) } return <p/> }`)).toContain('QX-MACRO-PLACEMENT'))
  it('module-scope state is allowed', () => expect(codes(`export let count = state(0)`)).toEqual([]))
})

describe('TypeScript', () => {
  it('enums are not supported', () => expect(codes(`enum E { A }`)).toContain('QX-TS-UNSUPPORTED'))
  it('namespaces are not supported', () => expect(codes(`namespace N { export const a = 1 }`)).toContain('QX-TS-UNSUPPORTED'))
  it('constructor parameter properties are not supported', () => expect(codes(`class K { constructor(private a: number) {} }`)).toContain('QX-TS-UNSUPPORTED'))
  it('types, interfaces, generics, casts, non-null and type-only imports are erased', () => {
    const r = qx(`import type { T } from './t'
      import { a, type B } from './m'
      interface I { x: number }
      type U = string | number
      export function id<X>(v: X): X { return v }
      const z = (a as any)!.b satisfies unknown
      let q: number = 1
      function f(this: Window, p?: string): void {}
      export default function C({ n }: { n: number }) { let s = state<number>(n); return <p>{s as number}</p> }`)
    expect(r.errors).toEqual([])
    for (const ts of ['interface', 'type U', '<X>', ': X', ' as any', 'satisfies', ': number', 'import type', 'type B', 'p?']) expect(r.code).not.toContain(ts)
    expect(r.code).toContain("import { a } from './m'")
  })
  it('a `this` parameter is erased with its comma (no safety net needed)', () => {
    const r = qx(`function f(this: Window, e: Event) {}\nfunction g(this: Window) {}\nconst o = { m(this: any, a: number) { return a } }`)
    expect(r.errors).toEqual([])
    expect(r.code).toContain('function f(e) {}')
    expect(r.code).toContain('function g() {}')
    expect(r.code).toContain('m(a) {')
  })
  it.skipIf(!stripper)('class field modifiers are erased by the safety net', () => {
    expect(qx(`class K { private x = 1; readonly y: string = ''; protected z?: number }`).errors).toEqual([])
  })
  it.skipIf(stripper)('without the safety net (Node 22.12), what the compiler does not erase is reported, not miscompiled', () => {
    expect(codes(`class K { private x = 1 }`)).toContain('QX-TS-UNSUPPORTED')
  })
})

describe('diagnostic shape (check --json)', () => {
  it('1-based positions, severity, message, fix edits', () => {
    const d = first(`export default function A() {\n  return <p className="x" />\n}`)
    expect(toJSON(d)).toEqual({
      file: 'case.qx',
      line: 2,
      col: 13,
      code: 'QX-REACT-ATTR',
      severity: 'error',
      message: '`className` is React syntax, which Qat does not read',
      action: 'Use class',
      fix: { message: 'use class', edits: [{ line: 2, col: 13, endLine: 2, endCol: 22, text: 'class', start: 42, end: 51 }] },
    })
  })
  it('parse errors are QX-PARSE with a location', () => {
    const d = first(`const x = (1 +\n`)
    expect(d.code).toBe('QX-PARSE')
    expect(d.line).toBeGreaterThanOrEqual(1)
  })
  it('errors produce no code; warnings do', () => {
    expect(qx(`export default function A() { return <p className="x" /> }`).code).toBe('')
    expect(qx(`export default function A() { let n = state(0); use(n); return <p/> }`).code).not.toBe('')
  })
})

describe('QX-REDECLARED: a name declared twice in one scope (the output would not load)', () => {
  it('let or const twice, an import and a const; not var twice, overloads, shadowing in an inner scope, or a function and its name in a block', () => {
    expect(codes(`export default function A() { let tab = state(1); let tab = state(2); return <p>{tab}</p> }`)).toEqual(['QX-REDECLARED'])
    expect(codes(`import { x } from './x.js'\nconst x = 1\nexport default function A() { return <p>{x}</p> }`)).toEqual(['QX-REDECLARED'])
    expect(codes(`function f(a: string): void\nfunction f(a: number): void\nfunction f(a: any) { var b = 1; var b = 2; return b }\nexport default function A() { const n = 1; { const n = 2; f(n) } return <p>{n}</p> }`)).toEqual([])
    expect(codes(`export default function A() { let x = state(0); return <ul>{for (const x of [1, 2])}<li>{x}</li>{/for}</ul> }`)).toEqual([])
  })
})
