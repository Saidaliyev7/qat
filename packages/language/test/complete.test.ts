// What Qat offers where its own syntax stands (D345): a pure function of the text before the cursor.
import { describe, expect, it } from 'vitest'
import { openBlocks, qatCompletions } from '../src/complete'

const at = (src: string, routes: string[] = []) => {
  const [before, after = ''] = src.split('‸')
  const r = qatCompletions(before, after, () => routes)
  return r && { labels: r.items.map((i) => i.label), insert: Object.fromEntries(r.items.map((i) => [i.label, i.insertText])), replace: r.replace, alone: r.alone }
}
const A = (jsx: string) => `export default function A() {\n  let v = state(1)\n  return ${jsx}\n}\n`

describe('qatCompletions', () => {
  it('events after on:, the gestures among them', () => {
    const r = at(A('<button class="b" title={v > 1 ? "a" : "b"} on:cl‸>x</button>'))!
    expect(r.labels).toEqual(expect.arrayContaining(['click', 'input', 'keydown', 'outside', 'swipe:left', '*']))
    expect([r.replace, r.alone]).toEqual([2, true])
  })
  it('modifiers after |, the parameterized ones as snippets', () => {
    const r = at(A('<input on:input|prevent|‸={() => {}} />'))!
    expect(r.labels).toEqual(['prevent', 'stop', 'self', 'once', 'capture', 'passive', 'window', 'debounce', 'throttle', 'key', 'long'])
    expect(r.insert.debounce).toBe('debounce:${1:300}')
  })
  it('bind: targets and transitions', () => {
    expect(at(A('<input bind:‸ />'))!.labels).toEqual(['value', 'checked', 'group', 'files'])
    expect(at(A('<p on:click={() => { v++ }} transition:f‸>x</p>'))!.labels).toEqual(['fade', 'slide'])
  })
  it('a block after {, as a snippet that closes itself; beside it TypeScript’s names stand', () => {
    const r = at(A('<div>{i‸}</div>'))!
    expect([r.labels, r.alone, r.insert.if]).toEqual([['if'], false, 'if (${1:condition})}\n\t$0\n{/if'])
    // (no `}` after the cursor: the snippet brings it)
    expect(at(A('<div>{f‸</div>'))!.insert.for).toMatch(/\{\/for\}$/)
  })
  it('what continues the open block, and what closes it — innermost first', () => {
    expect(at(A('<div>{if (v)}<b/>{e‸}{/if}</div>'))!.labels).toEqual(['else', 'else if'])
    expect(at(A('<div>{switch (v)}{c‸}</div>'))!.labels).toEqual(['case'])
    const r = at(A('<ul>{for (const x of [v])}<li>{if (x)}<b/>{/‸}</li></ul>'))!
    expect([r.labels, r.alone, r.insert['/if']]).toEqual([['/if', '/for'], true, '/if'])
  })
  it('routes in href, a parameter as a placeholder', () => {
    const r = at(A('<a href="/us‸">x</a>'), ['/', '/users/:id', '/files/:dir/:name', '*'])!
    expect([r.labels, r.replace, r.insert['/files/:dir/:name']]).toEqual([['/', '/users/:id', '/files/:dir/:name'], 3, '/files/${1:dir}/${2:name}'])
  })
  it('nothing of its own in an expression, in code, in an attribute’s value or in <style>', () => {
    expect(at(A('<p title={v‸}>x</p>'))).toBeNull()
    expect(at('const o = {i‸}')).toBeNull()
    expect(at(A('<p class="on:‸">x</p>'))).toBeNull()
    expect(at(A('<p>x</p>') + '<style>\n.a { on:‸ }\n</style>')).toBeNull()
  })
  it('openBlocks follows what was closed', () => {
    expect(openBlocks('{if (a)}{for (const x of y)}{/for}{try}').map((b) => b.kind)).toEqual(['if', 'try'])
  })
})
