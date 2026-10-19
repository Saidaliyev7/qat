// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { load, mount } from '../../compiler/test/harness'

// (a path, not new URL: happy-dom replaces the global URL)
const src = readFileSync(process.cwd() + '/packages/ui/components/virtual-list.qx', 'utf8')
afterEach(() => (document.body.innerHTML = ''))

describe('<VirtualList>', () => {
  it('renders only the rows in view (plus overscan), and follows scrolling', async () => {
    const { default: List } = await load({ 'list.qx': src })
    const items = Array.from({ length: 10_000 }, (_, i) => ({ name: 'row ' + i }))
    const t = await mount(List, { items, itemHeight: 20, height: 200, overscan: 2, children: (r: { name: string }) => r.name })
    const box = t.q('.virtual-list')
    const rows = () => t.all('.virtual-list-row').map((r) => r.textContent!.trim())
    expect(rows()).toEqual(Array.from({ length: 12 }, (_, i) => 'row ' + i)) // 10 visible + 2 below
    expect((box.firstElementChild as HTMLElement).style.height).toBe('200000px')
    box.scrollTop = 1000 // row 50 at the top
    box.dispatchEvent(new Event('scroll'))
    expect(rows()[0]).toBe('row 48')
    expect(rows().length).toBe(14)
    expect((t.all('.virtual-list-row')[2] as HTMLElement).style.top).toBe('1000px')
  })
})
