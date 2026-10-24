// @vitest-environment happy-dom
// <Tabs> and <Table> (9b B2), both surfaces: the tabs pattern (one Tab stop, ←/→ Home/End
// automatic activation, the panel labelled by its tab); the table core (sort by a header,
// aria-sort; select rows, the header checkbox all / some / none; loading, empty, error).
import { afterEach, describe, expect, it } from 'vitest'
import { load, mount } from './harness'

afterEach(() => (document.body.innerHTML = ''))
const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))

for (const surface of ['qx', 'tsx']) {
  describe(`<Tabs> (.${surface})`, () => {
    const items = [
      { id: 'details', label: 'Details' },
      { id: 'history', label: 'History', count: 3 },
      { id: 'notes', label: 'Notes', disabled: true },
      { id: 'files', label: 'Files' },
    ]
    it('a named tablist with one Tab stop; the panel shows the chosen tab and is labelled by it', async () => {
      const { default: Tabs } = await load(`tabs/tabs.${surface}`)
      const t = await mount(Tabs, { label: 'Order', items, value: 'history', children: (id: string) => `panel ${id}` })
      const tabs = t.all('[role=tab]')
      const panel = t.q('[role=tabpanel]')
      expect([t.q('[role=tablist]').getAttribute('aria-label'), tabs.map((x) => x.getAttribute('tabindex')), panel.textContent, panel.getAttribute('aria-labelledby') === tabs[1].id, tabs[1].textContent]).toEqual(['Order', ['-1', '0', '-1', '-1'], 'panel history', true, 'History3'])
    })
    it('←/→ choose and focus (skipping the disabled), Home/End; a click chooses; each choice emits', async () => {
      const { default: Tabs } = await load(`tabs/tabs.${surface}`)
      const got: string[] = []
      const t = await mount(Tabs, { label: 'Order', items, 'on:update:value': (v: string) => got.push(v), children: (id: string) => id })
      const list = t.q('[role=tablist]')
      key(list, 'ArrowRight')
      key(list, 'ArrowRight')
      expect([got, document.activeElement?.textContent, t.q('[role=tabpanel]').textContent]).toEqual([['history', 'files'], 'Files', 'files'])
      key(list, 'Home')
      ;(t.all('[role=tab]')[1] as HTMLButtonElement).click()
      expect(got.slice(2)).toEqual(['details', 'history'])
    })
  })

  describe(`<Table> (.${surface})`, () => {
    const rows = [
      { id: '10482', name: 'Leyla Məmmədova', total: 84 },
      { id: '10481', name: 'Rəşad Əliyev', total: 212.5 },
      { id: '10480', name: 'Aysel Quliyeva', total: 9.9 },
    ]
    const columns = [
      { key: 'id', label: 'Order', mono: true },
      { key: 'name', label: 'Customer' },
      { key: 'total', label: 'Total', align: 'end', mono: true, sortable: true, cell: (r: { total: number }) => r.total.toFixed(2) + ' ₼' },
    ]
    it('a captioned table; a sortable header is a button that sorts and sets aria-sort', async () => {
      const { default: Table } = await load(`table/table.${surface}`)
      const sorts: unknown[] = []
      const t = await mount(Table, { label: 'Orders', columns, rows, rowKey: (r: { id: string }) => r.id, 'on:update:sort': (s: unknown) => sorts.push(s) })
      const ids = () => t.all('tbody tr').map((r) => r.querySelector('td')!.textContent)
      const th = t.all('th')[2]
      expect([t.q('caption').textContent, th.getAttribute('aria-sort'), t.all('tbody td')[2].textContent]).toEqual(['Orders', 'none', '84.00 ₼'])
      ;(th.querySelector('button') as HTMLButtonElement).click()
      expect([ids(), th.getAttribute('aria-sort')]).toEqual([['10480', '10482', '10481'], 'ascending'])
      ;(th.querySelector('button') as HTMLButtonElement).click()
      expect([ids(), th.getAttribute('aria-sort'), sorts]).toEqual([['10481', '10482', '10480'], 'descending', [{ key: 'total', dir: 'asc' }, { key: 'total', dir: 'desc' }]])
    })
    it('selectable: a checkbox per row named by it; a row click selects; the header checkbox is all / some / none', async () => {
      const { default: Table } = await load(`table/table.${surface}`)
      const got: string[][] = []
      const t = await mount(Table, { label: 'Orders', columns, rows, rowKey: (r: { id: string }) => r.id, selectable: true, 'on:update:selected': (v: string[]) => got.push(v) })
      const head = t.q('thead input') as HTMLInputElement
      const boxes = () => t.all('tbody input') as HTMLInputElement[]
      expect([head.getAttribute('aria-label'), boxes()[0].getAttribute('aria-label')]).toEqual(['Select all rows', 'Select 10482'])
      ;(t.all('tbody td')[2] as HTMLElement).click()
      expect([got.at(-1), head.indeterminate, head.checked, t.all('tbody tr')[0].hasAttribute('data-selected'), t.q('.ui-table-foot').textContent]).toEqual([['10482'], true, false, true, '1 selected'])
      head.click()
      expect([got.at(-1), boxes().every((b) => b.checked), head.indeterminate]).toEqual([['10482', '10481', '10480'], true, false])
      head.click()
      expect([got.at(-1), t.q('.ui-table-foot')]).toEqual([[], null])
    })
    it('loading: skeleton rows and aria-busy; empty and error fill the body', async () => {
      const { default: Table } = await load(`table/table.${surface}`)
      const a = await mount(Table, { label: 'Orders', columns, rows, rowKey: (r: { id: string }) => r.id, loading: true })
      expect([a.q('table').getAttribute('aria-busy'), a.all('.ui-skeleton-row').length]).toEqual(['true', 3])
      const b = await mount(Table, { label: 'Orders', columns, rows: [], rowKey: (r: { id: string }) => r.id, empty: () => 'No orders match' })
      const c = await mount(Table, { label: 'Orders', columns, rows, rowKey: (r: { id: string }) => r.id, error: () => "Couldn't load orders" })
      expect([b.q('.ui-table-state').textContent, c.q('.ui-table-state').textContent, b.q('.ui-table-state').getAttribute('colspan')]).toEqual(['No orders match', "Couldn't load orders", '3'])
    })
  })
}
