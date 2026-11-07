// @vitest-environment happy-dom
// Corpus: Phase 10a (a), D279 — a `state` nothing in its module can write is a constant in the
// build, and `QX-STATE-NEVER-WRITTEN` says so, with the fix-its "make it `const`" and "remove it".
// The build's output is the fixed source's output: the round trip below checks that.
import { describe, expect, it } from 'vitest'
import type { Diagnostic, Fix } from '../../src/diagnostics'
import { compile } from '../../src/index'
import { codes as codesOf, qx as compileQx } from '../harness'

// (the warning is `qatjs check --unused`'s: asked for with `unused`)
// (and the optimization on: the corpus harness turns it off for its fixtures, D279)
const ON = { unused: true, optimize: { constState: true } }
const qx = (src: string, options: { optimize?: object } = {}) => compileQx(src, { ...ON, ...options, optimize: { ...ON.optimize, ...options.optimize } })
const codes = (src: string, options = {}) => codesOf(src, { ...ON, ...options })
const one = (body: string) => `export default function A(props) { ${body} }`
/** `src` with a fix-it applied */
const apply = (src: string, f: Fix) => [...f.edits].sort((a, b) => b.start - a.start).reduce((s, e) => s.slice(0, e.start) + e.text + s.slice(e.end), src)
const warning = (src: string, options = {}): Diagnostic => qx(src, options).warnings.find((w) => w.code === 'QX-STATE-NEVER-WRITTEN')!
/** a diagnostic's fix-its, the first one first */
const fixesOf = (d: Diagnostic): Fix[] => [d.fix!, ...(d.fixes ?? [])]
/** the code without its comments and blank lines (a fix-it leaves the comment above where it was) */
const bare = (code: string) => code.replace(/^\s*\/\/.*$/gm, '').replace(/\n\s*\n/g, '\n')

describe('QX-STATE-NEVER-WRITTEN: positive, and a constant in the build', () => {
  it.each([
    ['a string shown', "let title = state('Menu'); return <h2>{title}</h2>", 'title'],
    ['a number in an attribute', 'let max = state(3); return <progress max={max} />', 'max'],
    ['a typed state chosen once', "let mode = state<'a' | 'b'>('a'); return <p>{mode === 'a' ? 'A' : 'B'}</p>", 'mode'],
    ['a shallow list nothing replaces', "let items = shallow(['a', 'b']); return <ul>{for (const x of items)}<li key={x}>{x}</li>{/for}</ul>", 'items'],
    ['read in a handler and passed as a value', "let tag = state('x'); return <button on:click={() => console.log(tag)}>{tag}</button>", 'tag'],
    ['read by an effect', 'let n = state(1); effect(() => console.log(n)); return <p>a</p>', 'n'],
  ])('%s', (_, body, name) => {
    const r = qx(one(body))
    const d = r.warnings.find((w) => w.code === 'QX-STATE-NEVER-WRITTEN')!
    expect(d.message).toBe(`\`${name}\` is a state nothing writes, so it never changes: the build makes it a constant`)
    expect(r.code).not.toMatch(new RegExp(`const ${name} = signal\\(`))
  })
  it('at module level, when nothing exports it', () => {
    expect(codes(`let unit = state('cups')\nexport default function A() { return <p>{unit}</p> }`)).toContain('QX-STATE-NEVER-WRITTEN')
  })
  it('in .tsx: every reference an explicit read', () => {
    const src = `import { state } from '@qatjs/core'\nexport default function A() { const t = state('x'); return <p>{t()}</p> }`
    expect(codes(src, { filename: 'case.tsx' })).toContain('QX-STATE-NEVER-WRITTEN')
  })
})

describe('QX-STATE-NEVER-WRITTEN: negative (a write path, seen or possible)', () => {
  it.each([
    ['assigned', 'let n = state(0); return <button on:click={() => (n = 1)}>{n}</button>'],
    ['updated', 'let n = state(0); return <button on:click={() => n++}>{n}</button>'],
    ['compound', 'let n = state(0); return <button on:click={() => (n += 2)}>{n}</button>'],
    ['bound', "let v = state(''); return <input aria-label=\"v\" bind:value={v} />"],
    ['a ref target', 'let el = state(); return <p ref={el}>a</p>'],
    ['the signal handed on', 'let n = state(0); const f = (s) => s; f(ref(n)); return <p>{n}</p>'],
    ['exposed', 'let n = state(0); expose({ n }); return <p>{n}</p>'],
    ['in a store', "let n = state(0); const s = store({ state: { n } }); return <p>{n}</p>"],
    ['deep: changed in place', 'let u = state({ c: 0 }); return <button on:click={() => u.c++}>{u.c}</button>'],
    ['deep: never changed, but it could be through an alias', 'let u = state({ c: 0 }); return <p>{u.c}</p>'],
    ['ignored', "// qat-ignore state-never-written — a test seam\nlet t = state('x'); return <p>{t}</p>"],
  ])('%s', (_, body) => expect(codes(one(body))).not.toContain('QX-STATE-NEVER-WRITTEN'))
  it('exported: another module may write it', () => {
    expect(codes(`export let unit = state('cups')\nexport default function A() { return <p>{unit}</p> }`)).not.toContain('QX-STATE-NEVER-WRITTEN')
    expect(codes(`let unit = state('cups')\nexport { unit }\nexport default function A() { return <p>{unit}</p> }`)).not.toContain('QX-STATE-NEVER-WRITTEN')
  })
  it('in .tsx: set, updated or handed on', () => {
    const tsx = (body: string) => codes(`import { state } from '@qatjs/core'\nexport default function A() { const n = state(0); ${body} }`, { filename: 'case.tsx' })
    expect(tsx('return <button on:click={() => n.set(1)}>{n()}</button>')).not.toContain('QX-STATE-NEVER-WRITTEN')
    expect(tsx('const f = (s) => s; f(n); return <p>{n()}</p>')).not.toContain('QX-STATE-NEVER-WRITTEN')
  })
  it('a dev or recording build keeps the signal (devtools edits write it) and still warns', () => {
    // (the compiler's own defaults, not the corpus harness's)
    const src = one("let title = state('Menu'); return <h2>{title}</h2>")
    const r = compile(src, { filename: 'case.qx', record: 'src/a.qx', unused: true })
    expect(r.code).toMatch(/signal\('Menu'\)/)
    expect(r.diagnostics.map((w) => w.code)).toContain('QX-STATE-NEVER-WRITTEN')
    expect(compile(src, { filename: 'case.qx', record: 'src/a.qx', optimize: { constState: true } }).code).not.toMatch(/signal\('Menu'\)/)
    expect(compile(src, { filename: 'case.qx' }).code).not.toMatch(/signal\('Menu'\)/)
  })
})

describe('QX-STATE-NEVER-WRITTEN: reported by `qatjs check --unused`, not by every compile', () => {
  it('a plain compile makes the constant and says nothing', () => {
    const r = compile(one("let title = state('Menu'); return <h2>{title}</h2>"), { filename: 'case.qx' })
    expect(r.diagnostics.map((w) => w.code)).not.toContain('QX-STATE-NEVER-WRITTEN')
    expect(r.code).not.toMatch(/signal\('Menu'\)/)
  })
})

describe('QX-STATE-NEVER-WRITTEN: the fix-its, round trip', () => {
  it('"make it const": the warning gone, and the output the build already gave', () => {
    const src = one("let title = state('Menu'); let n = state(0); return <button on:click={() => n++}>{title} {n}</button>")
    const fixed = apply(src, fixesOf(warning(src))[0])
    expect(fixed).toContain("const title = 'Menu'")
    expect(codes(fixed)).not.toContain('QX-STATE-NEVER-WRITTEN')
    expect(bare(qx(fixed).code)).toBe(bare(qx(src).code))
  })
  it('keeps the type argument as an annotation', () => {
    const src = one("let mode = state<'a' | 'b'>('a'); return <p>{mode}</p>")
    expect(apply(src, fixesOf(warning(src))[0])).toContain("const mode: 'a' | 'b' = 'a'")
  })
  it('in .tsx, its reads become the value', () => {
    const src = `import { state } from '@qatjs/core'\nexport default function A() { const t = state('x'); return <p title={t()}>{t()}</p> }`
    const fixed = apply(src, fixesOf(warning(src, { filename: 'case.tsx' }))[0])
    expect(fixed).toContain("const t = 'x'; return <p title={t}>{t}</p>")
    expect(codes(fixed, { filename: 'case.tsx' })).not.toContain('QX-STATE-NEVER-WRITTEN')
  })
  it('"remove it" only when nothing reads it', () => {
    const unread = one("let t = state('x'); return <p>a</p>")
    const d = warning(unread)
    expect(fixesOf(d).map((f) => f.message)).toEqual(['make it `const t`', 'remove it'])
    expect(apply(unread, fixesOf(d)[1])).not.toContain('state(')
    expect(fixesOf(warning(one("let t = state('x'); return <p>{t}</p>"))).map((f) => f.message)).toEqual(['make it `const t`'])
  })
})
