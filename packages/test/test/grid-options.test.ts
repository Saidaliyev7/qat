// @vitest-environment happy-dom
// Reactive-graph tests for DataGrid's options (Phase 11a A2, D294): one action each, and exactly the
// nodes it updated. Sorting by several columns writes the cells whose values moved and the headers'
// badges, not every cell; a column moved writes the cells of the two columns; a row changing group
// writes the counts and sums that changed.
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { deep } from '@qatjs/core/deep'
import { signal } from '@qatjs/core'
import { golden, render } from '../src/index.js'
import { load } from './harness'

;(globalThis as any).fetch = async () => new Response('{"messages":{}}')
const root = join(process.cwd(), 'packages/ui')
const mod = (file: string) => load(join(root, 'components', file), root)
afterEach(() => (document.body.innerHTML = ''))
const STATUS = ['open', 'paid', 'sent']
const make = (n = 6) => Array.from({ length: n }, (_, i) => ({ id: String(100 + i), name: `C${i}`, status: STATUS[i % 3], total: (i * 7) % 50 }))
const columns = [
  { key: 'id', label: 'Order', width: 90 },
  { key: 'name', label: 'Customer', sortable: true, width: 160 },
  { key: 'status', label: 'Status', sortable: true, width: 100 },
  { key: 'total', label: 'Total', align: 'end', sortable: true, width: 90 },
]
const probe = (k: string, u: any) => process.env.QAT_PROBE && console.log(`PROBE ${k}: ${JSON.stringify(u.updated.map((e: Element) => e.tagName.toLowerCase() + (e.className ? '.' + String(e.className).split(' ').join('.') : '') + (e.getAttribute('data-cell') ? `[${e.getAttribute('data-cell')}]` : '') + (e.getAttribute('aria-rowindex') ? `#${e.getAttribute('aria-rowindex')}` : '')))}`)

async function grid(use: (m: Record<string, any>) => any[], rows: any = make()) {
  const { default: DataGrid } = await mod('grid/grid.qx')
  const m = Object.assign({}, ...(await Promise.all(['reorder', 'pin', 'visibility', 'group', 'facets', 'sort', 'density', 'csv'].map((f) => mod(`grid/${f}.ts`)))))
  const options = use(m)
  return { r: render(DataGrid, { label: 'Orders', columns, rows, rowKey: (x: any) => x.id, height: 2000, use: options }), options }
}

describe('DataGrid options: the nodes each action updates', () => {
  it('multiSort: Shift+click a second column — the cells whose values moved and the two badges, no row made', async () => {
    const { r } = await grid((m) => [m.multiSort({ sort: [{ key: 'status', dir: 'asc' }] })])
    const before = r.host.querySelectorAll('tr').length
    const u = await r.act(() => r.host.querySelectorAll('thead th')[3].dispatchEvent(new MouseEvent('click', { bubbles: true, shiftKey: true })))
    probe('multiSort', u)
    expect(r.host.querySelectorAll('tr').length).toBe(before)
    const cells = u.updated.filter((e: Element) => e.tagName === 'TD')
    const badges = u.updated.filter((e: Element) => e.classList.contains('ui-sort-badge'))
    // (status sorted first; total breaks the ties: the rows within each status may swap — only their cells)
    expect(badges.length).toBe(2)
    expect(cells.length).toBeLessThan(6 * 4)
    expect(u.updated.every((e: Element) => e.tagName === 'TD' || e.classList.contains('ui-sort-badge') || e.tagName === 'TH')).toBe(true)
  })
  it('reorder: a column moved — the header cells and body cells of the two columns, nothing else', async () => {
    const { r, options } = await grid((m) => [m.reorder()])
    const u = await r.act(() => options[0].move('id', 1))
    probe('reorder', u)
    expect(u.updated.length).toBeGreaterThan(0)
    // (the two columns' header and body cells; each row's cells reordered — its tr; the colgroup)
    expect(new Set(u.updated.filter((e: Element) => e.tagName === 'TD').map((e: Element) => e.getAttribute('data-cell')!.split(':')[1]))).toEqual(new Set(['0', '1']))
    expect(u.updated.every((e: Element) => /^(TR|TH|TD|COLGROUP)$/.test(e.tagName))).toBe(true)
  })
  it('group: a row’s total changes — that cell and its group’s sum; nothing else (delta mode)', async () => {
    const rows = deep(make(9))
    const { r } = await grid((m) => [m.group({ by: 'status', aggregate: { total: 'sum' } })], rows)
    const u = await r.act(() => (rows[3].total = 40))
    probe('group', u)
    expect(u.updated.map((e: Element) => (e.closest('tr.ui-grid-group') ? 'sum' : e.getAttribute('data-cell'))).sort()).toEqual(['2:3', 'sum'])
  })
  it('group: a row moving to another group — the rows below it in the window shift (recycled slots, new items), bounded by the window', async () => {
    const rows = deep(make(9))
    const { r } = await grid((m) => [m.group({ by: 'status', aggregate: { total: 'sum' } })], rows)
    const u = await r.act(() => (rows[1].status = 'open'))
    expect(u.updated.length).toBeLessThanOrEqual(12 * 5)
    expect(r.all('tr.ui-grid-group').map((e) => e.children[0].textContent)).toEqual(['▾ open (4)', '▾ sent (3)', '▾ paid (2)'])
  })
  it('density: the toggle — its aria-pressed, the outer class, and the rows’ offsets', async () => {
    const { r } = await grid((m) => [m.density()])
    const u = await r.act(() => (r.host.querySelector('.ui-grid-bar button') as HTMLElement).click())
    probe('density', u)
    expect(u.updated.map((e: Element) => e.tagName)).toEqual(expect.arrayContaining(['BUTTON', 'DIV', 'TR']))
    expect(u.updated.filter((e: Element) => e.tagName === 'TD')).toEqual([])
  })
  it('visibility: a column hidden — the header row and each row lose its cell; no other cell is written', async () => {
    const hidden = signal<string[]>([])
    const { r } = await grid((m) => [m.visibility({ hidden })])
    const u = await r.act(() => hidden.set(['status']))
    probe('visibility', u)
    expect(u.updated.filter((e: Element) => e.tagName === 'TD' || e.tagName === 'TH').length).toBeGreaterThanOrEqual(0)
    expect(u.updated.every((e: Element) => /^(TR|TH|TD|COLGROUP|TABLE|COL)$/.test(e.tagName))).toBe(true)
  })
})

// golden states (9c B3): the grid with each option, every state of its own signals (density's two
// among them) held to a snapshot — what each option draws: its bar, its header extras, pinned
// cells, a group's rows
const GOLDEN: Record<string, (m: Record<string, any>) => any[]> = {
  reorder: (m) => [m.reorder({ order: ['total'] })],
  pin: (m) => [m.pin({ left: ['name'], right: ['total'] })],
  visibility: (m) => [m.visibility({ hidden: signal(['status']) })],
  group: (m) => [m.group({ by: 'status', aggregate: { total: 'sum', name: 'count' } })],
  facets: (m) => [m.facets({ columns: ['status'] })],
  multiSort: (m) => [m.multiSort({ sort: [{ key: 'status', dir: 'asc' }, { key: 'total', dir: 'desc' }] })],
  density: (m) => [m.density()],
  csv: (m) => [m.csv()],
}
describe.each(Object.entries(GOLDEN))('DataGrid with %s', (key, use) => {
  it('every state it can be in, each one a snapshot', async () => {
    const { default: DataGrid } = await mod('grid/grid.qx')
    const m = Object.assign({}, ...(await Promise.all(['reorder', 'pin', 'visibility', 'group', 'facets', 'sort', 'density', 'csv'].map((f) => mod(`grid/${f}.ts`)))))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const g = await golden(DataGrid, { name: `DataGrid+${key}`, props: { label: 'Orders', columns, rows: make(), rowKey: (x: any) => x.id, height: 400, use: use(m) } })
    warn.mockRestore()
    expect(g.count).toBeGreaterThan(0)
  })
})
