import { describe, expect, it } from 'vitest'
import { parse } from '../src/ast'
import { scan } from '../src/scan'

const tree = (src: string) => {
  const s = scan(src)
  const p = parse(src, s, 'x.qx')
  expect([...s.diagnostics, ...p.diagnostics]).toEqual([])
  const ret = (p.program as any).body[0].expression
  const shape = (n: any): any => {
    if (n.type === 'JSXText') return n.value.trim() ? 'text:' + n.value.trim() : null
    if (n.type === 'JSXElement') return { el: n.openingElement.name.name, children: n.children.map(shape).filter(Boolean) }
    if (n.type === 'JSXExpressionContainer') return 'expr:' + src.slice(n.expression.start, n.expression.end)
    if (n.type === 'QxIf') return { if: n.branches.map((b: any) => [b.test ? src.slice(b.test.start, b.test.end) : 'else', b.children.map(shape).filter(Boolean)]) }
    if (n.type === 'QxSwitch') return { switch: src.slice(n.discriminant.start, n.discriminant.end), cases: n.cases.map((b: any) => [b.test ? src.slice(b.test.start, b.test.end) : 'default', b.children.map(shape).filter(Boolean)]) }
    if (n.type === 'QxFor') return { for: src.slice(n.item.start, n.item.end), index: n.index && src.slice(n.index.start, n.index.end), of: src.slice(n.iterable.start, n.iterable.end), children: n.children.map(shape).filter(Boolean) }
    if (n.type === 'QxTry') return { try: n.children.map(shape).filter(Boolean), params: n.params.map((x: any) => x.name), catch: n.handler.map(shape).filter(Boolean) }
    return n.type
  }
  return shape(ret)
}

describe('ast: blocks become Qx nodes with heads parsed at original offsets', () => {
  it('if / else if / else', () => {
    expect(tree(`<p>{if (a > 1)}one{else if (b)}<b/>{else}none{/if}</p>`)).toEqual({
      el: 'p',
      children: [{ if: [['a > 1', ['text:one']], ['b', [{ el: 'b', children: [] }]], ['else', ['text:none']]] }],
    })
  })
  it('nested blocks and siblings', () => {
    expect(tree(`<ul>{for (const x of xs)}<li>{if (x.on)}{x.name}{/if}</li>{/for}<li/></ul>`)).toEqual({
      el: 'ul',
      children: [
        { for: 'x', index: null, of: 'xs', children: [{ el: 'li', children: [{ if: [['x.on', ['expr:x.name']]] }] }] },
        { el: 'li', children: [] },
      ],
    })
  })
  it('for with entries() and destructuring', () => {
    expect(tree(`<ul>{for (const [i, { id, name }] of entries(users))}<li/>{/for}</ul>`)).toEqual({
      el: 'ul',
      children: [{ for: '{ id, name }', index: 'i', of: 'users', children: [{ el: 'li', children: [] }] }],
    })
  })
  it('switch / case / default', () => {
    expect(tree(`<p>{switch (s.kind)}{case 'a'}A{case 'b'}<b/>{default}D{/switch}</p>`)).toEqual({
      el: 'p',
      children: [{ switch: 's.kind', cases: [["'a'", ['text:A']], ["'b'", [{ el: 'b', children: [] }]], ['default', ['text:D']]] }],
    })
  })
  it('try / catch (err, retry)', () => {
    expect(tree(`<p>{try}<Chart/>{catch (err, retry)}oops{/try}</p>`)).toEqual({
      el: 'p',
      children: [{ try: [{ el: 'Chart', children: [] }], params: ['err', 'retry'], catch: ['text:oops'] }],
    })
  })
  it('head nodes carry original offsets', () => {
    const src = `<p>{if (alpha)}x{/if}</p>`
    const s = scan(src)
    const p: any = parse(src, s, 'x.qx').program
    const test = p.body[0].expression.children[0].branches[0].test
    expect(src.slice(test.start, test.end)).toBe('alpha')
  })
  it('reports parse errors in heads at the right place', () => {
    const src = `<p>{if (a ===)}x{/if}</p>`
    const d = parse(src, scan(src), 'x.qx').diagnostics
    expect(d[0].code).toBe('QX-PARSE')
    expect(d[0].col).toBeGreaterThanOrEqual(9)
  })
  it('for head must be `const x of y`', () => {
    const src = `<p>{for (let i = 0; i < 3; i++)}x{/for}</p>`
    const all = [...scan(src).diagnostics, ...parse(src, scan(src), 'x.qx').diagnostics].map((d) => d.code)
    expect(all.length).toBeGreaterThan(0)
  })
})
