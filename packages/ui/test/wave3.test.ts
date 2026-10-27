// @vitest-environment happy-dom
// qat/ui wave 3 (9b B2), both surfaces: the file upload (refusals by size and kind, add, progress,
// retry, remove), the top bar and sidebar (aria-current, counts, collapsed with tooltips), the
// framework's own (a load's three states and its reload overlay, the error fallback, the island
// marker, the inspector's tabs and rows), the week view (days, events placed, the now line,
// drawing a new event, the keyboard's New event).
import { afterEach, describe, expect, it } from 'vitest'
import { signal } from '../../qat/src/index'
import { load, mount } from './harness'

afterEach(() => (document.body.innerHTML = ''))
const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))
const fire = (el: Element, type: string, x = 0, y = 0) => el.dispatchEvent(Object.assign(new Event(type, { bubbles: true }), { clientX: x, clientY: y, x, y, pointerId: 1 }))

for (const surface of ['qx', 'tsx']) {
  describe(`wave 3 (.${surface})`, () => {
    it('FileUpload: a too-large and a wrong-kind file are refused with why; the rest are added; progress, an error with Retry, Remove', async () => {
      const { default: FileUpload, bytes, accepts } = await load(`upload/upload.${surface}`)
      expect([bytes(900), bytes(188416), bytes(13002342), accepts({ name: 'a.PDF', type: '' }, '.pdf,image/*'), accepts({ name: 'p.heic', type: 'image/heic' }, '.pdf,image/*'), accepts({ name: 'x.zip', type: 'application/zip' }, '.pdf,image/*')]).toEqual(['900 B', '184 KB', '12.4 MB', true, true, false])
      const added: string[][] = []
      const done: string[] = []
      const t = await mount(FileUpload, {
        label: 'Invoices',
        accept: '.pdf,image/*',
        maxSize: 10 * 1048576,
        multiple: true,
        hint: () => 'PDF or images up to 10 MB each',
        items: [{ id: 'a', name: 'invoice-10482.pdf', size: 188416, progress: 70 }, { id: 'b', name: 'scan.pdf', size: 900, error: 'The server timed out.' }],
        'on:add': (f: File[]) => added.push(f.map((x) => x.name)),
        'on:retry': (id: string) => done.push('retry ' + id),
        'on:remove': (id: string) => done.push('remove ' + id),
      })
      expect([t.q('[role=group]').getAttribute('aria-labelledby') === t.q('.ui-field-label').id, t.q('.ui-drop-hint').textContent, t.q('.ui-file-progress').getAttribute('aria-valuenow'), t.all('.ui-file-name').map((n) => n.textContent)]).toEqual([true, 'PDF or images up to 10 MB each', '70', ['invoice-10482.pdf', 'scan.pdf']])
      const drop = t.q('.ui-drop')
      const files = [new File(['x'], 'ok.pdf', { type: 'application/pdf' }), Object.defineProperty(new File(['x'], 'photo.heic', { type: 'image/heic' }), 'size', { value: 13002342 }), new File(['x'], 'notes.zip', { type: 'application/zip' })]
      drop.dispatchEvent(Object.assign(new Event('drop', { bubbles: true, cancelable: true }), { dataTransfer: { files } }))
      expect([added, t.all('.ui-file-error').map((e) => e.textContent)]).toEqual([[['ok.pdf']], ['The server timed out.', 'Too large. The limit is 10.0 MB.', 'Not a kind this takes (.pdf,image/*)']])
      ;(t.q('[aria-label="Retry scan.pdf"]') as HTMLButtonElement).click()
      ;(t.q('[aria-label="Remove invoice-10482.pdf"]') as HTMLButtonElement).click()
      ;(t.q('[aria-label="Remove photo.heic"]') as HTMLButtonElement).click()
      expect([done, t.all('.ui-file-name').map((n) => n.textContent)]).toEqual([['retry b', 'remove a'], ['invoice-10482.pdf', 'scan.pdf', 'notes.zip']])
    })
    it('TopBar and Sidebar: named navs, the current page, counts, sub-items; collapsed, the icons named by tooltips and the toggle emits', async () => {
      const { TopBar, Sidebar } = await load(`shell/shell.${surface}`)
      const bar = await mount(TopBar, { brand: () => 'Kassa', nav: [{ label: 'Orders', href: '/orders', current: true }, { label: 'Products', href: '/products' }], children: () => 'LM' })
      expect([bar.q('header nav').getAttribute('aria-label'), bar.q('[aria-current=page]').textContent, bar.q('.ui-topbar-brand').textContent]).toEqual(['Main', 'Orders', 'Kassa'])
      const got: boolean[] = []
      const groups = [{ items: [{ label: 'Dashboard', href: '/' }, { label: 'Orders', href: '/orders', count: 12, current: true }] }, { label: 'Settings', items: [{ label: 'Team', href: '/team', items: [{ label: 'Roles', href: '/team/roles' }] }] }]
      const t = await mount(Sidebar, { label: 'Main', groups, collapsible: true, 'on:update:collapsed': (v: boolean) => got.push(v) })
      expect([t.q('nav').getAttribute('aria-label'), t.q('[aria-current=page]').textContent, t.q('.ui-side-heading').textContent, t.all('.ui-side-sub').map((a) => a.textContent)]).toEqual(['Main', 'Orders12', 'Settings', ['Roles']])
      const toggle = t.q('.ui-side-toggle') as HTMLButtonElement
      toggle.click()
      expect([got, toggle.getAttribute('aria-label'), t.all('[role=tooltip]').map((x) => x.textContent), t.q('.ui-side-heading'), t.all('.ui-side-item .ui-sr-only').map((x) => x.textContent)]).toEqual([[true], 'Expand navigation', ['Dashboard', 'Orders', 'Team'], null, ['Dashboard', 'Orders', 'Team']])
    })
    it('LoadState: pending is a status, the error an alert with Retry (reload), the data through children; a reload keeps the data under "Refreshing"', async () => {
      const { LoadState } = await load(`framework/framework.${surface}`)
      const loading = signal(true)
      const data = signal<any>(undefined)
      const error = signal<any>(undefined)
      let reloads = 0
      const of = { loading, data, error, reload: () => reloads++ }
      const t = await mount(LoadState, { of, name: 'user', children: (u: any) => `Hello ${u.name}` })
      expect([t.q('[role=status]').getAttribute('aria-label'), t.q('.ui-load-name').textContent]).toEqual(['Loading', 'user.pending'])
      loading.set(false)
      error.set(new Error('api.user(42) answered 503'))
      ;(t.q('.ui-load-retry') as HTMLButtonElement).click()
      expect([t.q('[role=alert]').textContent, reloads]).toEqual(["user.errorCouldn't load thisapi.user(42) answered 503Retry", 1])
      error.set(undefined)
      data.set({ name: 'Leyla' })
      expect([t.text(), t.q('[role=status]')]).toEqual(['Hello Leyla', null])
      loading.set(true)
      expect([t.q('.ui-load-over').textContent, t.q('.ui-load').getAttribute('aria-busy'), t.text()?.startsWith('Hello Leyla')]).toEqual(['Refreshing', 'true', true])
    })
    it('ErrorFallback, IslandMarker: an alert with where it failed and Try again; the island its name and bytes', async () => {
      const { ErrorFallback, IslandMarker } = await load(`framework/framework.${surface}`)
      let tries = 0
      const f = await mount(ErrorFallback, { error: new Error('cart() is null'), where: 'src/Checkout.qx:41', retry: () => tries++ })
      ;(f.q('button') as HTMLButtonElement).click()
      expect([f.q('[role=alert]').textContent, tries]).toEqual(['This part of the page failedThe rest keeps working.src/Checkout.qx:41 — cart() is nullTry again', 1])
      const i = await mount(IslandMarker, { name: 'Cart', bytes: 612, children: () => 'Tandir bread × 2' })
      const big = await mount(IslandMarker, { name: 'Map', bytes: 1430 })
      expect([i.q('.ui-island-label').textContent, big.q('.ui-island-label').textContent]).toEqual(['island Cart, 612 B', 'island Map, 1.4 kB'])
    })
    it('Inspector: tabs (←/→, one Tab stop), rows of components and signals by kind; ↓ chooses the next row', async () => {
      const { Inspector } = await load(`framework/framework.${surface}`)
      const tabs: string[] = []
      const sel: string[] = []
      const nodes = [{ id: 'c1', name: 'Bill', kind: 'component', detail: 'src/Bill.qx' }, { id: 's1', name: 'tip', kind: 'state', value: '5', depth: 1 }, { id: 'd1', name: 'total', kind: 'derived', detail: 'reads #s1', value: '88.2', depth: 1 }]
      const t = await mount(Inspector, { tabs: ['Signals', 'Resources', 'Writes'], summary: '3 nodes, 2 edges', nodes, selected: 's1', 'on:update:tab': (x: string) => tabs.push(x), 'on:update:selected': (x: string) => sel.push(x) })
      const tab = t.all('[role=tab]')
      expect([tab.map((x) => x.getAttribute('tabindex')), t.q('[role=listbox]').getAttribute('aria-label'), t.all('[role=option]').map((r) => r.className), t.q('.ui-inspector-summary').textContent]).toEqual([['0', '-1', '-1'], 'Signals', ['ui-inspector-row ui-kind-component', 'ui-inspector-row ui-kind-state', 'ui-inspector-row ui-kind-derived'], '3 nodes, 2 edges'])
      tab[0].focus()
      key(tab[0], 'ArrowRight')
      expect([tabs, document.activeElement?.textContent]).toEqual([['Resources'], 'Resources'])
      const rows = t.q('[role=listbox]')
      key(rows, 'ArrowDown')
      expect([sel, t.q('[aria-selected=true][role=option]').textContent, document.activeElement?.className]).toEqual([['d1'], 'totalderived, reads #s188.2#d1', 'ui-inspector-row ui-kind-derived'])
    })
    it('WeekView: the days, today, events placed by their times, the all-day row, the now line; drawing down a day creates an event; New event by keyboard', async () => {
      const { default: WeekView, minutes, at } = await load(`week/week.${surface}`)
      expect([minutes('2026-10-23T14:30'), at('2026-10-23', 615)]).toEqual([870, '2026-10-23T10:15'])
      const made: any[] = []
      const opened: string[] = []
      const events = [{ id: 'e1', title: 'Supplier call', start: '2026-10-23T10:00', end: '2026-10-23T11:30' }, { id: 'e2', title: 'Stocktake', start: '2026-10-23', allDay: true }]
      const t = await mount(WeekView, { label: 'Deliveries', start: '2026-10-22', days: 3, hours: [8, 18], events, now: '2026-10-23T12:00', locale: 'en-GB', 'on:create': (e: any) => made.push(e), 'on:open': (id: string) => opened.push(id) })
      expect([t.q('section').getAttribute('aria-label'), t.all('.ui-week-day').map((d) => d.textContent), t.q('.ui-today').textContent]).toEqual(['Deliveries', ['Thu 22', 'Fri 23', 'Sat 24'], 'Fri 23'])
      const call = t.q('.ui-week-timed') as HTMLElement
      expect([call.getAttribute('aria-label'), call.style.top, call.style.height, t.q('.ui-week-allday .ui-week-event').textContent, (t.q('.ui-week-now') as HTMLElement).style.top]).toEqual(['Supplier call, 10:00–11:30', '96px', '72px', 'Stocktake', '192px'])
      call.click()
      const col = t.all('.ui-week-col')[2]
      fire(col, 'pointerdown', 10, 96)
      fire(col, 'pointermove', 10, 150)
      expect(!!t.q('.ui-week-draft')).toBe(true)
      fire(col, 'pointerup', 10, 168)
      ;(t.all('.ui-week-new')[0] as HTMLButtonElement).click()
      expect([opened, made, t.q('.ui-week-draft'), t.all('.ui-week-new')[0].textContent]).toEqual([['e1'], [{ start: '2026-10-24T10:00', end: '2026-10-24T11:30' }, { start: '2026-10-22T09:00', end: '2026-10-22T10:00' }], null, 'New event on Thursday, 22 October 2026'])
    })
  })
}
