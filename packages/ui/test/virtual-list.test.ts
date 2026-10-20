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
  it('is accessible: a named, keyboard-scrollable list whose rows know their place in the whole list', async () => {
    const { default: List } = await load({ 'list.qx': src })
    const items = Array.from({ length: 500 }, (_, i) => 'row ' + i)
    const t = await mount(List, { items, itemHeight: 20, height: 100, overscan: 0, label: 'Orders', children: (r: string) => r })
    const box = t.q('.virtual-list')
    expect([box.getAttribute('role'), box.getAttribute('aria-label'), box.getAttribute('tabindex')]).toEqual(['list', 'Orders', '0'])
    expect(box.firstElementChild!.getAttribute('role')).toBe('none')
    const posinset = () => t.all('[role=listitem]').map((r) => [r.getAttribute('aria-posinset'), r.getAttribute('aria-setsize')])
    expect(posinset()[0]).toEqual(['1', '500'])
    box.scrollTop = 2000 // row 100 at the top
    box.dispatchEvent(new Event('scroll'))
    expect(posinset()[0]).toEqual(['101', '500'])
    // without a label: no empty aria-label
    const u = await mount(List, { items, itemHeight: 20, height: 100, children: (r: string) => r })
    expect(u.all('.virtual-list').at(-1)!.hasAttribute('aria-label')).toBe(false)
  })
})
