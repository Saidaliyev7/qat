// @vitest-environment happy-dom
// <DataGrid use={[…]}> (Phase 11a A2, D294), both surfaces: each option, its own module — reorder
// (Alt+Shift+←/→, a grip), pin (sticky, the edge's shadow), visibility (a menu, a signal the app may
// persist), group (rows of their own, aggregates, delta mode), facets (counts, a filter), multiSort
// (Shift+click, priority badges, aria-sort), density (a toggle, the window follows), format (the
// locale's), csv (the view as text, formulas neutered).
import { afterEach, describe, expect, it } from 'vitest'
import { ENTRIES } from '../../compiler/test/harness'
import { load, mount } from './harness'

// (@qatjs/core/i18n's dev build fetches its catalog when it loads: here, an empty one)
;(globalThis as any).fetch = async () => new Response('{"messages":{}}')

afterEach(() => (document.body.innerHTML = ''))
const key = (el: Element, k: string, o: KeyboardEventInit = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }))
const tick = () => new Promise((r) => setTimeout(r, 0))
const STATUS = ['open', 'paid', 'sent']
const make = (n = 30) => Array.from({ length: n }, (_, i) => ({ id: String(100 + i), name: `Customer ${i}`, status: STATUS[i % 3], total: (i * 7) % 50 }))
const columns = [
  { key: 'id', label: 'Order', width: 90 },
  { key: 'name', label: 'Customer', sortable: true, width: 160 },
  { key: 'status', label: 'Status', sortable: true, width: 100 },
  { key: 'total', label: 'Total', align: 'end', sortable: true, width: 90 },
]
const opt = async (name: string) => load(`grid/${name}.ts`)
const heads = (t: any) => t.all('thead th').map((h: HTMLElement) => h.querySelector('.ui-grid-head')!.textContent!.replace(/[▲▼]\d*$/, '').trim())
/** the drawn rows in their visual order (the pool's DOM order is its ring's) */
const drawn = (t: any) => t.all('tbody tr[aria-rowindex]').filter((r: HTMLElement) => r.style.display !== 'none').sort((a: HTMLElement, b: HTMLElement) => Number(a.getAttribute('aria-rowindex')) - Number(b.getAttribute('aria-rowindex')))
const col = (t: any, i: number) => drawn(t).map((r: HTMLElement) => r.children[i].textContent)

for (const surface of ['qx', 'tsx']) {
  describe(`DataGrid options (.${surface})`, () => {
    const grid = async (use: any[], extra = {}) => {
      const { default: DataGrid } = await load(`grid/grid.${surface}`)
      return mount(DataGrid, { label: 'Orders', columns, rows: make(), rowKey: (r: any) => r.id, height: 2000, use, ...extra })
    }
    it('reorder: Alt+Shift+→ on a header moves its column; the order is a signal; a grip in each header', async () => {
      const { reorder } = await opt('reorder')
      const r = reorder()
      const t = await grid([r])
      expect(t.all('.ui-grid-grip').length).toBe(4)
      ;(t.q('[data-cell="-1:0"]') as HTMLElement).focus()
      key(t.q('[role=grid]'), 'ArrowRight', { altKey: true, shiftKey: true })
      expect(heads(t)).toEqual(['Customer', 'Order', 'Status', 'Total'])
      expect(col(t, 1)[0]).toBe('100')
      r.order.set(['total'])
      expect(heads(t)[0]).toBe('Total')
    })
    it('pin: left and right columns at the edges, sticky with their offsets, the edge ones shadowed', async () => {
      const { pin } = await opt('pin')
      const t = await grid([pin({ left: ['name', 'id'], right: ['total'] })])
      expect(heads(t)).toEqual(['Customer', 'Order', 'Status', 'Total'])
      const th = t.all('thead th') as HTMLElement[]
      expect(th.map((h) => [h.dataset.pin ?? '', h.style.left || h.style.right, h.classList.contains('ui-pin-edge')])).toEqual([
        ['left', '0px', false],
        ['left', '160px', true],
        ['', '', false],
        ['right', '0px', true],
      ])
      expect((drawn(t)[0].children[1] as HTMLElement).style.left).toBe('160px')
    })
    it('visibility: a Columns menu; a column hidden by its checkbox, through a signal the app may persist', async () => {
      const { visibility } = await opt('visibility')
      const { signal } = await import('../../qat/src/index')
      const hidden = signal<string[]>(['status'])
      const t = await grid([visibility({ hidden })])
      expect(heads(t)).toEqual(['Order', 'Customer', 'Total'])
      ;(t.q('.ui-grid-bar .ui-menu-trigger') as HTMLElement).click()
      const items = t.all('[role=menuitemcheckbox]') as HTMLElement[]
      expect(items.map((i) => [i.textContent!.trim(), i.getAttribute('aria-checked')])).toEqual([
        ['Order', 'true'],
        ['Customer', 'true'],
        ['Status', 'false'],
        ['Total', 'true'],
      ])
      items[1].click()
      expect([heads(t), hidden()]).toEqual([['Order', 'Total'], ['status', 'name']])
    })
    it('group: a row per group with its size and aggregates, open or closed; a row changing group moves (delta mode)', async () => {
      const { group } = await opt('group')
      const { state } = await import('../../qat/src/index').then(async () => ({ state: (await import('../../qat/src/deep')).deep }))
      const rows = state(make(9))
      const g = group({ by: 'status', aggregate: { total: 'sum', name: 'count' } })
      const t = await grid([g], { rows })
      const groupRows = () => t.all('tr.ui-grid-group') as HTMLElement[]
      // (the first column's cell is the group's label; the aggregates under their columns)
      expect(groupRows().map((r) => [...r.children].map((c) => c.textContent))).toEqual([
        ['▾ open (3)', '3', '', '63'],
        ['▾ paid (3)', '3', '', '84'],
        ['▾ sent (3)', '3', '', '55'],
      ])
      expect(groupRows()[0].querySelector('button')!.getAttribute('aria-expanded')).toBe('true')
      ;(groupRows()[0].querySelector('button') as HTMLElement).click()
      expect(drawn(t).length).toBe(3 + 6)
      rows[1].status = 'open' // (paid → open)
      // (groups in first-seen order, as Object.groupBy: the first paid row is now the fifth)
      expect(groupRows().map((r) => r.children[0].textContent)).toEqual(['▸ open (4)', '▾ sent (3)', '▾ paid (2)']) // (open: closed above)
    })
    it('facets: each value with its count in the column’s menu; a value checked filters the rows', async () => {
      const { facets } = await opt('facets')
      const f = facets({ columns: ['status'] })
      const t = await grid([f])
      expect(f.counts('status')).toEqual({ open: 10, paid: 10, sent: 10 })
      const trigger = t.q('[aria-label="Filter Status"]') as HTMLElement
      trigger.click()
      const items = t.all('[role=menuitemcheckbox]') as HTMLElement[]
      expect(items.map((i) => i.textContent!.trim())).toEqual(['open · 10', 'paid · 10', 'sent · 10'])
      items[1].click()
      expect(new Set(col(t, 2))).toEqual(new Set(['paid']))
      expect(t.q('[role=grid]').getAttribute('aria-rowcount')).toBe('11')
    })
    it('multiSort: a click sorts by one column, Shift+click adds another; badges say the priority, aria-sort the direction', async () => {
      const { multiSort } = await opt('sort')
      const s = multiSort()
      const t = await grid([s])
      const th = () => t.all('thead th') as HTMLElement[]
      th()[2].click() // status ↑
      th()[3].dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true })) // then total ↑
      expect(s.by()).toEqual([{ key: 'status', dir: 'asc' }, { key: 'total', dir: 'asc' }])
      expect(th().map((h) => [h.getAttribute('aria-sort'), h.querySelector('.ui-sort-badge')?.textContent ?? null])).toEqual([
        [null, ''],
        ['none', ''],
        ['ascending', '▲1'],
        ['ascending', '▲2'],
      ])
      const rows = drawn(t).map((r: HTMLElement) => [r.children[2].textContent, Number(r.children[3].textContent)])
      for (let i = 1; i < rows.length; i++) expect(rows[i - 1][0] < rows[i][0] || (rows[i - 1][0] === rows[i][0] && rows[i - 1][1] <= rows[i][1])).toBe(true)
      th()[3].dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true }))
      expect(s.by()[1]).toEqual({ key: 'total', dir: 'desc' })
    })
    it('density: a "Compact rows" toggle (aria-pressed); the rows move to 36 px', async () => {
      const { density } = await opt('density')
      const t = await grid([density()])
      const b = t.q('.ui-grid-bar button') as HTMLElement
      expect([b.textContent, b.getAttribute('aria-pressed'), drawn(t)[1].style.transform]).toEqual(['Compact rows', 'false', 'translateY(44px)'])
      b.click()
      expect([b.getAttribute('aria-pressed'), drawn(t)[1].style.transform, t.q('.ui-grid-outer').className]).toEqual(['true', 'translateY(36px)', 'ui-grid-outer ui-density-compact'])
    })
    it('format: a column’s values in the locale, following a change of it', async () => {
      const { currency, number } = await opt('format')
      // (the copy the harness maps `@qatjs/core/i18n` to: the one the formatters read)
      const { locale } = await import(/* @vite-ignore */ JSON.parse(ENTRIES['@qatjs/core/i18n']))
      locale.set('en')
      const { default: DataGrid } = await load(`grid/grid.${surface}`)
      const t = await mount(DataGrid, { label: 'Orders', columns: [{ key: 'id', label: 'Order' }, { key: 'total', label: 'Total', format: currency('AZN') }, { key: 'n', label: 'N', format: number() }], rows: [{ id: 'a', total: 1234.5, n: 1234567 }], rowKey: (r: any) => r.id, height: 400 })
      expect(col(t, 1)[0]).toMatch(/^AZN\s?1,234\.50$/)
      expect(col(t, 2)[0]).toBe('1,234,567')
      locale.set('de')
      expect(col(t, 2)[0]).toBe('1.234.567')
      locale.set('en')
    })
    it('csv: the view as CSV — its columns as shown, its rows as filtered and sorted, formulas written as text; the button saves it', async () => {
      const { csv, toCSV } = await opt('csv')
      expect(toCSV([{ key: 'a', label: 'A, b' }, { key: 'b', label: 'B' }] as any, [{ a: '=SUM(1)', b: 'x"y' }, { a: 2, b: null }])).toBe('"A, b",B\r\n\'=SUM(1),"x""y"\r\n2,')
      // (a plain number stays one — a refund, -12.50, sums; what only starts like one is text, 14 D)
      expect(toCSV([{ key: 'a', label: 'A' }] as any, [{ a: '-12.50' }, { a: '+3' }, { a: '-2+3' }, { a: '-1,234.5' }, { a: '@x' }])).toBe("A\r\n-12.50\r\n+3\r\n'-2+3\r\n\"-1,234.5\"\r\n'@x")
      const saved: string[] = []
      const G = globalThis as any
      const was = [G.URL.createObjectURL, HTMLAnchorElement.prototype.click]
      G.URL.createObjectURL = (b: Blob) => (b.text().then((x) => saved.push(x)), 'blob:x')
      HTMLAnchorElement.prototype.click = function () {}
      const { visibility } = await opt('visibility')
      const { signal } = await import('../../qat/src/index')
      const t = await grid([visibility({ hidden: signal(['name', 'status']) }), csv({ filename: 'orders.csv' })])
      ;(t.all('.ui-grid-bar button').find((b: HTMLElement) => b.textContent === 'Export CSV') as HTMLElement).click()
      await tick()
      ;[G.URL.createObjectURL, HTMLAnchorElement.prototype.click] = was
      expect(saved[0].replace('﻿', '').split('\r\n').slice(0, 3)).toEqual(['Order,Total', '100,0', '101,7'])
    })
  })
}
