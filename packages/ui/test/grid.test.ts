// @vitest-environment happy-dom
// <DataGrid> (9b B2 wave 2), both surfaces: only the rows in view exist (aria-rowcount and
// aria-rowindex say where they are); the WAI-APG grid keys from cell to cell, the header row
// included, scrolling the active row into view; Enter sorts a header and activates a row; Space
// selects; Shift+←/→ resizes a column; scrolling moves the window; the empty state. Since Phase 11a
// the rows are `virtual()`'s recycled pool.
import { afterEach, describe, expect, it } from 'vitest'
import { load, mount } from './harness'

afterEach(() => (document.body.innerHTML = ''))
const key = (el: Element, k: string, o: KeyboardEventInit = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }))
const rows = Array.from({ length: 1000 }, (_, i) => ({ id: String(10000 + i), name: `Customer ${i}`, total: (i * 7) % 101 }))
const columns = [
  { key: 'id', label: 'Order', mono: true, width: 100 },
  { key: 'name', label: 'Customer', sortable: true },
  { key: 'total', label: 'Total', align: 'end', sortable: true, cell: (r: any) => r.total.toFixed(2) },
]
const cell = () => (document.activeElement as HTMLElement).dataset.cell

for (const surface of ['qx', 'tsx']) {
  describe(`<DataGrid> (.${surface})`, () => {
    it('a named grid of 1,001 rows drawing only those in view; one Tab stop on the first header cell', async () => {
      const { default: DataGrid } = await load(`grid/grid.${surface}`)
      const t = await mount(DataGrid, { label: 'Orders', columns, rows, rowKey: (r: any) => r.id, height: 400 })
      const grid = t.q('[role=grid]')
      const drawn = t.all('tbody tr[aria-rowindex]')
      expect([grid.getAttribute('aria-label'), grid.getAttribute('aria-rowcount'), grid.getAttribute('aria-colcount'), drawn.length, drawn[0].getAttribute('aria-rowindex'), t.all('[tabindex="0"]').map((c) => c.dataset.cell)]).toEqual(['Orders', '1001', '3', 15, '2', ['-1:0']])
      // (the rows are virtual's pool, placed by offset in a body the size of all 1,000; Phase 11a)
      expect([t.q('tbody').style.height, drawn[0].style.transform, drawn[0].textContent]).toEqual([`${1000 * 44}px`, 'translateY(0px)', '10000Customer 00.00'])
    })
    it('arrows move cell to cell; End and Home; Ctrl+End goes to the last row (scrolled into view, its rowindex 1001); PageUp by a screenful', async () => {
      const { default: DataGrid } = await load(`grid/grid.${surface}`)
      const t = await mount(DataGrid, { label: 'Orders', columns, rows, rowKey: (r: any) => r.id, height: 400 })
      const grid = t.q('[role=grid]')
      ;(t.q('[data-cell="-1:0"]') as HTMLElement).focus()
      key(grid, 'ArrowDown')
      key(grid, 'ArrowRight')
      expect(cell()).toBe('0:1')
      key(grid, 'End')
      expect(cell()).toBe('0:2')
      key(grid, 'Home')
      expect(cell()).toBe('0:0')
      key(grid, 'End', { ctrlKey: true })
      expect([cell(), (document.activeElement as HTMLElement).closest('tr')!.getAttribute('aria-rowindex'), t.q('.ui-grid-wrap').scrollTop, t.all('[tabindex="0"]').length]).toEqual(['999:2', '1001', 999 * 44 + 44 - 360, 1])
      key(grid, 'PageUp')
      expect(cell()).toBe('992:2')
      key(grid, 'Home', { ctrlKey: true })
      expect(cell()).toBe('-1:0')
    })
    it('Enter on a sortable header sorts it (aria-sort); Enter on a row activates it; Space selects it (aria-selected, the count said)', async () => {
      const { default: DataGrid } = await load(`grid/grid.${surface}`)
      const got: string[] = []
      const sel: string[][] = []
      const t = await mount(DataGrid, { label: 'Orders', columns, rows: rows.slice(0, 5), rowKey: (r: any) => r.id, selectable: true, 'on:activate': (k: string) => got.push(k), 'on:update:selected': (v: string[]) => sel.push(v) })
      const grid = t.q('[role=grid]')
      ;(t.q('[data-cell="-1:3"]') as HTMLElement).focus()
      key(grid, 'Enter')
      key(grid, 'Enter')
      expect([t.all('th')[3].getAttribute('aria-sort'), t.all('tbody tr[aria-rowindex] td:last-child').map((c) => c.textContent)]).toEqual(['descending', ['28.00', '21.00', '14.00', '7.00', '0.00']])
      key(grid, 'ArrowDown')
      key(grid, 'Enter')
      key(grid, ' ')
      expect([got, sel, t.all('tbody tr')[0].getAttribute('aria-selected'), t.q('[role=status]').textContent, (t.all('tbody input')[0] as HTMLInputElement).checked]).toEqual([['10004'], [['10004']], 'true', '1 selected', true])
      ;(t.q('thead input') as HTMLInputElement).click()
      expect(sel.at(-1)!.length).toBe(5)
    })
    it('Shift+→ on a header widens its column by 16 px (emits resize); scrolling moves the window of rows; no rows: the empty state', async () => {
      const { default: DataGrid } = await load(`grid/grid.${surface}`)
      const sized: [string, number][] = []
      const t = await mount(DataGrid, { label: 'Orders', columns, rows, rowKey: (r: any) => r.id, height: 400, density: 'compact', 'on:resize': (k: string, px: number) => sized.push([k, px]) })
      ;(t.q('[data-cell="-1:0"]') as HTMLElement).focus()
      key(t.q('[role=grid]'), 'ArrowRight', { shiftKey: true })
      expect([sized, t.all('col')[0].style.width]).toEqual([[['id', 116]], '116px'])
      const wrap = t.q('.ui-grid-wrap')
      wrap.scrollTop = 3600
      wrap.dispatchEvent(new Event('scroll'))
      // (the pool's DOM order is its ring's: the window's first row is the least aria-rowindex)
      expect(Math.min(...t.all('tbody tr[aria-rowindex]').filter((r) => r.style.display !== 'none').map((r) => Number(r.getAttribute('aria-rowindex'))))).toBe(100 - 6 + 2)
      const e = await mount(DataGrid, { label: 'Orders', columns, rows: [], rowKey: (r: any) => r.id, empty: () => 'No orders match' })
      expect(e.q('.ui-table-state').textContent).toBe('No orders match')
    })
  })
}
