// @vitest-environment happy-dom
// <Table height> (Phase 11a A1, D293), both surfaces: the body scrolls within the height and only
// the rows in view are drawn — virtual()'s recycled pool, each row told its aria-rowindex — while a
// Table without height draws every row, as before.
import { afterEach, describe, expect, it } from 'vitest'
import { load, mount } from './harness'

afterEach(() => (document.body.innerHTML = ''))
const rows = Array.from({ length: 5000 }, (_, i) => ({ id: String(i), name: `Customer ${i}`, total: i % 50 }))
const columns = [
  { key: 'id', label: 'Order', mono: true, width: '100px' },
  { key: 'name', label: 'Customer', sortable: true },
  { key: 'total', label: 'Total', align: 'end' },
]

for (const surface of ['qx', 'tsx']) {
  describe(`<Table height> (.${surface})`, () => {
    it('5,000 rows in a 400 px table: the window drawn, at its offsets, aria-rowcount the whole; a scroll moves it', async () => {
      const { default: Table } = await load(`table/table.${surface}`)
      const t = await mount(Table, { label: 'Orders', columns, rows, rowKey: (r: any) => r.id, height: 400 })
      const drawn = () => t.all('tbody tr[aria-rowindex]').filter((r) => r.style.display !== 'none')
      // (360 px of 44 px rows below the header: 9, + 4 overscan)
      expect([t.q('table').getAttribute('aria-rowcount'), drawn().length, t.q('tbody').style.height, t.q('.ui-table-wrap').style.height]).toEqual(['5001', 13, `${5000 * 44}px`, '400px'])
      const wrap = t.q('.ui-table-wrap')
      wrap.scrollTop = 44 * 2000
      wrap.dispatchEvent(new Event('scroll'))
      const at = drawn().map((r) => Number(r.getAttribute('aria-rowindex'))).sort((a, b) => a - b)
      expect(at[0]).toBe(2000 - 4 + 2)
      // (the pool: the largest window — 4 above, 9 in view, 4 below — and no more on a further scroll)
      expect([drawn().length, t.all('tbody tr').length]).toEqual([17, 17])
      wrap.scrollTop = 44 * 4000
      wrap.dispatchEvent(new Event('scroll'))
      expect(t.all('tbody tr').length).toBe(17)
      expect(drawn().find((r) => r.getAttribute('aria-rowindex') === '4002')!.textContent).toContain('Customer 4000')
    })
    it('without height: every row, as before', async () => {
      const { default: Table } = await load(`table/table.${surface}`)
      const t = await mount(Table, { label: 'Orders', columns, rows: rows.slice(0, 30), rowKey: (r: any) => r.id })
      expect([t.all('tbody tr').length, t.q('tbody tr').hasAttribute('aria-rowindex'), t.q('table').hasAttribute('aria-rowcount')]).toEqual([30, false, false])
    })
  })
}
