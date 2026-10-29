// The extension's editor surface (9b B6, D249), its pure parts: the concept colours' ranges and the
// Explain page.
import { describe, expect, it } from 'vitest'
import { CATEGORIES, decorate } from '../src/decorations'
import { explainPage } from '../src/explain'

const SRC = `export default function Bill({ amount }) {
  let tip = state(0)
  let total = derived(amount * (1 + tip / 100))
  let user = load(() => fetch('/me'))
  // tip, in a comment
  effect(() => console.log(total, 'tip'))
  invariant(tip >= 0)
  return <p>{try}<b>{total}</b>{catch (err)}<i>{err.message}</i>{/try}</p>
}`
const words = (r: [number, number][]) => r.map(([a, b]) => SRC.slice(a, b))

describe('decorations: the concept colours', () => {
  it('each macro and every read of what it declares, never in a comment or a string', () => {
    const d = decorate(SRC)
    expect(words(d.state)).toEqual(['tip', 'state', 'tip', 'tip'])
    expect(words(d.derived)).toEqual(['total', 'derived', 'total', 'total'])
    expect(words(d.load)).toEqual(['user', 'load'])
    expect(words(d.effect)).toEqual(['effect'])
    expect(words(d.error)).toEqual(['err', 'err'])
    expect(words(d.invariant)).toEqual(['invariant'])
    expect(d.island).toEqual([])
    expect(decorate(SRC, true).island).toEqual([[0, 0]])
  })
  it('an invariant the explorer cannot drive (QX-INVARIANT-UNMODELED in it) gets the unmodeled mark instead', () => {
    const at = SRC.indexOf('tip >= 0')
    const d = decorate(SRC, false, [at])
    expect(words(d.unmodeled)).toEqual(['invariant'])
    expect(d.invariant).toEqual([])
  })
  it('the palette is the docs’: light and dark for each category', () => {
    expect(CATEGORIES.find((c) => c.id === 'state')).toMatchObject({ light: '#0A66C2', dark: '#4C9BFF' })
    for (const c of CATEGORIES) expect([c.light, c.dark].every((h) => /^#[0-9A-F]{6}$/.test(h))).toBe(true)
  })
})

describe('Explain: the webview page', () => {
  const graph = [{ name: 'Bill', line: 1, reactive: [{ kind: 'state', name: 'tip', line: 2, col: 7, readers: [{ kind: 'derived', name: 'total', line: 3, col: 23 }] }, { kind: 'load', name: 'user', line: 4, col: 7, readers: [] }] }]
  it('a table of qat/ui per component, its badges, a CSP with no script', () => {
    const html = explainPage(graph, { file: '/app/src/Bill.qx', css: ['t.css'], cspSource: 'vscode-resource:', dark: true })
    expect(html).toContain('data-theme="dark"')
    expect(html).toContain('<table class="ui-table">')
    expect(html).toContain('<span class="ui-badge ui-tone-info">state</span>')
    expect(html).toContain('nothing reads it')
    expect(html).toContain("default-src 'none'; style-src vscode-resource:")
    expect(html).not.toContain('<script')
  })
})
