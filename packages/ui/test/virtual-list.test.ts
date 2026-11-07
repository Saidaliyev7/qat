// @vitest-environment happy-dom
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { load, mount } from '../../compiler/test/harness'

// (a path, not new URL: happy-dom replaces the global URL)
// (its `virtual` by its path; the packages' runtime, which virtual.ts imports as `qat`)
// (the path inside a JS string: `/`, which Windows takes too — a `\\` there would escape, 14 D)
const src = readFileSync(process.cwd() + '/packages/ui/components/virtual-list.qx', 'utf8').replace('./virtual/virtual.ts', process.cwd().replaceAll('\\', '/') + '/packages/ui/components/virtual/virtual.ts')
afterEach(() => (document.body.innerHTML = ''))

describe('<VirtualList>', () => {
  it('renders only the rows in view (plus overscan), and follows scrolling', async () => {
    const { default: List } = await load({ 'list.qx': src }, {}, 'packages')
    const items = Array.from({ length: 10_000 }, (_, i) => ({ name: 'row ' + i }))
    const t = await mount(List, { items, itemHeight: 20, height: 200, overscan: 2, children: (r: { name: string }) => r.name }, 'packages')
    const box = t.q('.virtual-list')
    // (the drawn rows in list order: the pool's DOM order is its ring's, Phase 11a)
    const drawn = () => t.all('.virtual-list-row').filter((r) => r.style.display !== 'none').sort((a, b) => Number(a.getAttribute('aria-posinset')) - Number(b.getAttribute('aria-posinset')))
    const rows = () => drawn().map((r) => r.textContent!.trim())
    expect(rows()).toEqual(Array.from({ length: 12 }, (_, i) => 'row ' + i)) // 10 visible + 2 below
    expect((box.firstElementChild as HTMLElement).style.height).toBe('200000px')
    box.scrollTop = 1000 // row 50 at the top
    box.dispatchEvent(new Event('scroll'))
    expect(rows()[0]).toBe('row 48')
    expect(rows().length).toBe(14)
    expect(drawn()[2].style.transform).toBe('translateY(1000px)')
    expect(t.all('.virtual-list-row').length).toBe(14) // (a pool: no more nodes than the window)
  })
  it('is accessible: a named, keyboard-scrollable list whose rows know their place in the whole list', async () => {
    const { default: List } = await load({ 'list.qx': src }, {}, 'packages')
    const items = Array.from({ length: 500 }, (_, i) => 'row ' + i)
    const t = await mount(List, { items, itemHeight: 20, height: 100, overscan: 0, label: 'Orders', children: (r: string) => r }, 'packages')
    const box = t.q('.virtual-list')
    expect([box.getAttribute('role'), box.getAttribute('aria-label'), box.getAttribute('tabindex')]).toEqual(['list', 'Orders', '0'])
    expect(box.firstElementChild!.getAttribute('role')).toBe('none')
    const posinset = () =>
      t
        .all('[role=listitem]')
        .filter((r) => r.style.display !== 'none')
        .map((r) => [r.getAttribute('aria-posinset'), r.getAttribute('aria-setsize')])
        .sort((a, b) => Number(a[0]) - Number(b[0]))
    expect(posinset()[0]).toEqual(['1', '500'])
    box.scrollTop = 2000 // row 100 at the top
    box.dispatchEvent(new Event('scroll'))
    expect(posinset()[0]).toEqual(['101', '500'])
    // without a label: no empty aria-label
    const u = await mount(List, { items, itemHeight: 20, height: 100, children: (r: string) => r }, 'packages')
    expect(u.all('.virtual-list').at(-1)!.hasAttribute('aria-label')).toBe(false)
  })
})
