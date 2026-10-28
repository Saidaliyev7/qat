// @vitest-environment happy-dom
// Reactive-graph tests for every qat/ui component (9c B2): one action each — open, close, select,
// type, or a prop that changes — and the exact nodes it updated. A component that shows a value
// updates the node that shows it and nothing else; one that opens adds its panel where it opens.
// QAT_PROBE=1 prints each case's updated nodes (how a case's expectation is first read, then kept).
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { render } from '../src/index.js'
import { CASES, signals } from './cases'
import { load } from './harness'

const root = join(process.cwd(), 'packages/ui')
const mod = (file: string) => load(join(root, 'components', file), root)
afterEach(() => (document.body.innerHTML = ''))

describe.each(Object.entries(CASES))('%s', (key, c) => {
  it('updates exactly the nodes that show what changed', async () => {
    const m = await mod(c.file)
    const Comp = m[c.name ?? 'default']
    expect(Comp, `${c.file} exports ${c.name ?? 'default'}`).toBeTypeOf('function')
    const s = signals()
    const r = render(Comp, c.props?.(s, m) ?? {})
    const u = await c.act(r, s, m)
    if (process.env.QAT_PROBE) console.log(`PROBE ${key}: ${JSON.stringify(u.updated.map((e) => e.tagName.toLowerCase() + (e.getAttribute('class') ? '.' + String(e.getAttribute('class')).split(' ').join('.') : '') + (e.getAttribute('role') ? `[role=${e.getAttribute('role')}]` : '') + (e.getAttribute('aria-label') ? `[aria-label=${e.getAttribute('aria-label')}]` : '') + `@${[...(e.parentElement?.children ?? [])].indexOf(e)}<${e.parentElement?.tagName.toLowerCase()}${e.parentElement?.getAttribute('class') ? '.' + e.parentElement.getAttribute('class')!.split(' ')[0] : ''}`))} effects ${u.effects}`)
    expect(u).toUpdate(c.updates.map((t) => (typeof t === 'function' ? t(r) : t)))
    if (c.effects !== undefined) expect(u).toRunEffects(c.effects)
  })
})
