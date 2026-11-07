// `qatjs compress --lib` (Phase 7b) on examples/lib-elements: ESM with dependencies left as imports,
// declarations, and the Custom Elements Manifest from the define() calls (props with types,
// defaults and descriptions; events with their detail types). The React app that uses it is
// examples/lib-react (Playwright).
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { compress } from '../src/compress.js'
import { componentInterface } from '../src/lib.js'

const lib = join(process.cwd(), 'examples/lib-elements')
const dist = join(lib, '.out/lib')
let r: any
const declaration = (tag: string) => r.manifest.modules.flatMap((m: any) => m.declarations).find((d: any) => d.tagName === tag)

beforeAll(async () => {
  r = await compress({ root: lib, out: '.out/lib', lib: true, log: null })
}, 60_000)

describe('qatjs compress --lib', () => {
  it('one ESM entry; qat stays an import (a dependency), each <style> registers itself', () => {
    const code = readFileSync(join(dist, 'index.js'), 'utf8')
    expect(code).toMatch(/^import \{ define \} from "@qatjs\/core\/element";/)
    expect(code).toContain('from "@qatjs/core"')
    expect(code).not.toContain('function signal(')
    expect(code).toMatch(/css\("q-\w+", "\.counter\[q-\w+\]/)
    expect(existsSync(join(dist, 'index.js.map'))).toBe(true)
  })

  it('declarations: dist/index.d.ts re-exports the entry’s, the components typed with their props and events', () => {
    expect(readFileSync(join(dist, 'index.d.ts'), 'utf8')).toBe("export * from './types/src/index.js'\n")
    const counter = readFileSync(join(dist, 'types/src/counter.qx.d.ts'), 'utf8')
    expect(counter).toContain('count?: number')
    expect(counter).toContain('change: [value: number]')
  })

  it('custom-elements.json: the standard manifest, a module per file that calls define()', () => {
    const m = JSON.parse(readFileSync(join(dist, 'custom-elements.json'), 'utf8'))
    expect(m).toMatchObject({ $schema: expect.stringContaining('custom-elements-manifest'), schemaVersion: '2.1.0' })
    expect(m.modules.map((x: any) => x.path).sort()).toEqual(['src/counter.qx', 'src/index.ts', 'src/panel.qx', 'src/rating.qx'])
    for (const x of m.modules) for (const e of x.exports) expect(e).toMatchObject({ kind: 'custom-element-definition', declaration: { module: x.path } })
  })

  it('props: attributes (kebab) and properties, with types, defaults and descriptions', () => {
    const c = declaration('qat-counter')
    expect(c).toMatchObject({ kind: 'class', name: 'Counter', customElement: true, description: 'A counter that starts at `count` and moves by `step`.' })
    expect(c.attributes).toEqual([
      { name: 'count', fieldName: 'count', type: { text: 'number' }, default: '0' },
      { name: 'step', fieldName: 'step', type: { text: 'number' }, default: '1' },
      { name: 'label', fieldName: 'label', type: { text: 'string' }, default: "'Count'" },
    ])
    // an interface for the props, with doc comments
    expect(declaration('qat-rating').members).toEqual([
      { kind: 'field', name: 'value', description: 'the current rating', type: { text: 'number' }, default: '0' },
      { kind: 'field', name: 'max', description: 'how many stars', type: { text: 'number' }, default: '5' },
    ])
    // an array is a property only (an attribute is a string)
    const t = declaration('qat-tag-list')
    expect(t.attributes).toEqual([])
    expect(t.members).toEqual([{ kind: 'field', name: 'tags', type: { text: 'string[]' }, default: '[]' }])
    // defined in index.ts, declared in tag-list.qx
    expect(t.source).toEqual({ href: 'src/tag-list.qx' })
  })

  it('events: each emits<…>() entry, its detail typed from the arguments', () => {
    expect(declaration('qat-counter').events).toEqual([{ name: 'change', type: { text: 'CustomEvent<number>' } }])
    expect(declaration('qat-rating').events).toEqual([{ name: 'rate', type: { text: 'CustomEvent<number>' } }])
    expect(declaration('qat-tag-list').events).toEqual([{ name: 'remove', type: { text: 'CustomEvent<string>' } }])
  })

  it('a detail of no arguments is undefined, of several an array; a type reference is followed in the file', async () => {
    const src = `type P = { a: string; b?: boolean }\nexport function X({ a, b = true }: P) {\n  let emit = emits<{ none: []; pair: [x: number, y: number]; one: [string] }>()\n  return <p />\n}\n`
    const api = await componentInterface(src, 'X', { props: ['a', 'b'], emits: null })
    expect(api.props).toEqual([
      { name: 'a', type: 'string', default: null, optional: false, description: '' },
      { name: 'b', type: 'boolean', default: 'true', optional: true, description: '' },
    ])
    expect(api.events).toEqual([
      { name: 'none', detail: 'undefined' },
      { name: 'pair', detail: '[number, number]' },
      { name: 'one', detail: 'string' },
    ])
  })

  it('a package with no src/index is an error that says so', async () => {
    await expect(compress({ root: join(process.cwd(), 'examples/build-targets'), out: '.out/lib', lib: true, log: null })).rejects.toThrow(/no src\/index\.ts or src\/index\.js/)
  })
})

describe('componentInterface: what qat/ui needed (9b B2)', () => {
  it('props of an intersection type; a comment with an apostrophe in them; each component’s own emits', async () => {
    const { componentInterface } = await import('../src/lib.js')
    const src = `interface Base { /** the field's label */ label?: string }
export function A(props: Base & { /** the trigger's name */ size?: 'sm' | 'md' } & Events<{ x: number }>) {
  let emit = emits<{ 'pick': string }>()
  return <p />
}
export function B(props: { n?: number }) {
  let emit = emits<{ 'other': number }>()
  return <p />
}
`
    const a = await componentInterface(src, 'A', null)
    const b = await componentInterface(src, 'B', null)
    expect([a.props.map((p: any) => p.name), a.events.map((e: any) => e.name), b.events.map((e: any) => e.name)]).toEqual([['label', 'size'], ['pick'], ['other']])
  })
})
