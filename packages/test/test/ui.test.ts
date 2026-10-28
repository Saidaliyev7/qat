// @vitest-environment happy-dom
// Reactive-graph tests for every qat/ui component (9c B2): one action each — open, close, select,
// type, or a prop that changes — and the exact nodes it updated. A component that shows a value
// updates the node that shows it and nothing else; one that opens adds its panel where it opens.
// QAT_PROBE=1 prints each case's updated nodes (how a case's expectation is first read, then kept).
import { join } from 'node:path'
import { component, signal } from 'qat'
import { form } from '@qat/form'
import { afterEach, describe, expect, it } from 'vitest'
import { type Rendered, type Update, render } from '../src/index.js'
import { load } from './harness'

const root = join(process.cwd(), 'packages/ui')
const mod = (file: string) => load(join(root, 'components', file), root)
afterEach(() => (document.body.innerHTML = ''))

type Case = {
  /** the component: its file under components/ and its export */
  file: string
  name?: string
  props?: (s: ReturnType<typeof signals>, m: any) => Record<string, unknown>
  act: (r: Rendered, s: ReturnType<typeof signals>, m: any) => Update | Promise<Update>
  /** the nodes: selectors, or (where one of several is meant) a function of the rendered component */
  updates: (string | ((r: Rendered) => Element))[]
  effects?: number
}
/** the reactive inputs a case's props read */
const signals = () => ({ a: signal<any>(undefined), b: signal<any>(undefined) })
/** a props object whose `key` reads `s` (a prop that changes) */
const live = (s: { (): any }, key: string, rest: Record<string, unknown> = {}) => Object.defineProperty({ ...rest }, key, { get: s, enumerable: true })

const CASES: Record<string, Case> = {
  Avatar: { file: 'avatar/avatar.qx', name: 'Avatar', props: (s) => (s.a.set('Ada Lovelace'), live(s.a, 'name')), act: (r, s) => r.act(() => s.a.set('Grace Hopper')), updates: ['[role=img]'] },
  AvatarGroup: { file: 'avatar/avatar.qx', name: 'AvatarGroup', props: (s) => (s.a.set(['Ada', 'Alan']), live(s.a, 'names', { label: 'Team' })), act: (r, s) => r.act(() => s.a.set(['Ada', 'Alan', 'Grace'])), updates: ['.ui-avatar-group'] },
  Badge: { file: 'badge/badge.qx', props: (s) => (s.a.set('New'), live(s.a, 'children')), act: (r, s) => r.act(() => s.a.set('Done')), updates: ['.ui-badge'] },
  Banner: { file: 'banner/banner.qx', name: 'Banner', props: () => ({ dismissible: true, children: 'Collecting resumes tomorrow.' }), act: (r) => r.click('.ui-banner-dismiss'), updates: ['[data-qat-test]'] },
  Callout: { file: 'banner/banner.qx', name: 'Callout', props: (s) => (s.a.set('Lazy'), live(s.a, 'children')), act: (r, s) => r.act(() => s.a.set('Eager')), updates: ['.ui-callout'] },
  Breadcrumb: { file: 'breadcrumb/breadcrumb.qx', props: (s) => (s.a.set([{ label: 'Shop', href: '/' }, { label: 'Orders' }]), live(s.a, 'items')), act: (r, s) => r.act(() => s.a.set([{ label: 'Shop', href: '/' }, { label: 'Refunds' }])), updates: ['.ui-crumbs'] },
  Button: { file: 'button/button.qx', props: (s) => (s.a.set(false), live(s.a, 'loading', { children: 'Save' })), act: (r, s) => r.act(() => s.a.set(true)), updates: ['.ui-button'] },
  Card: { file: 'card/card.qx', props: (s) => (s.a.set('Tea'), live(s.a, 'title')), act: (r, s) => r.act(() => s.a.set('Coffee')), updates: ['.ui-card-title'] },
  Checkbox: { file: 'checkbox/checkbox.qx', name: 'Checkbox', props: () => ({ label: 'Show archived' }), act: (r) => r.click('input'), updates: [] },
  RadioGroup: { file: 'checkbox/checkbox.qx', name: 'RadioGroup', props: () => ({ label: 'Delivery', value: 'std', options: [{ value: 'std', label: 'Standard' }, { value: 'exp', label: 'Express' }] }), act: (r) => r.click('input[value=exp]'), updates: ['input[value=std]'] },
  ChipsInput: { file: 'chips/chips.qx', props: () => ({ label: 'Tags', values: ['tea'] }), act: (r) => (r.input('input', 'coffee'), r.keydown('input', 'Enter')), updates: ['.ui-chips', '[role=status]'] },
  ColorField: { file: 'color/color.qx', props: () => ({ label: 'Colour', value: '#0a66c2', swatches: ['#0a66c2', '#c8373f'] }), act: (r) => r.click('.ui-swatch:nth-of-type(2)'), updates: ['.ui-color-swatch', '.ui-swatch', 'input'] },
  CommandPalette: { file: 'command/command.qx', props: (s) => (s.a.set(false), live(s.a, 'open', { commands: [{ id: 'a', label: 'Open orders', run: () => {} }] })), act: (r, s) => r.act(() => s.a.set(true)), updates: ['[data-qat-test]', 'dialog'], effects: 2 },
  Calendar: { file: 'date/date.qx', name: 'Calendar', props: () => ({ value: '2026-10-23', locale: 'en' }), act: (r) => r.click('[data-date="2026-10-24"]'), updates: ['[data-date="2026-10-23"]', '[data-date="2026-10-24"]', (r) => r.q('[data-date="2026-10-23"]').parentElement!, (r) => r.q('[data-date="2026-10-24"]').parentElement!] },
  DatePicker: { file: 'date/date.qx', name: 'DatePicker', props: () => ({ label: 'Delivery date', value: '2026-10-23', locale: 'en' }), act: (r) => r.click('.ui-date-toggle'), updates: ['[data-qat-test] > .ui-field', '.ui-date', '.ui-date-toggle', '.ui-date-popup'] },
  DateRangePicker: { file: 'date/date.qx', name: 'DateRangePicker', props: () => ({ label: 'Placed', locale: 'en' }), act: (r) => r.click('button'), updates: ['.ui-date-trigger', '.ui-date-range', '.ui-date-popup'] },
  TimePicker: { file: 'date/date.qx', name: 'TimePicker', props: () => ({ label: 'Window starts', value: '09:30' }), act: (r) => r.click('.ui-date-toggle'), updates: ['.ui-date', '.ui-date-toggle', '.ui-field', '.ui-date-popup'] },
  RelativeTime: { file: 'date/date.qx', name: 'RelativeTime', props: (s) => (s.a.set(Date.parse('2026-10-23T12:00:00Z')), live(s.a, 'now', { date: '2026-10-23T09:00:00Z', locale: 'en' })), act: (r, s) => r.act(() => s.a.set(Date.parse('2026-10-23T15:00:00Z'))), updates: ['time'] },
  Dialog: { file: 'dialog/dialog.qx', name: 'Dialog', props: (s) => (s.a.set(false), live(s.a, 'open', { title: 'Edit', children: 'Body' })), act: (r, s) => r.act(() => s.a.set(true)), updates: ['[data-qat-test]', 'dialog'], effects: 1 },
  Confirm: { file: 'dialog/dialog.qx', name: 'Confirm', props: (s) => (s.a.set(false), live(s.a, 'open', { title: 'Cancel order?', confirm: 'Cancel order' })), act: (r, s) => r.act(() => s.a.set(true)), updates: ['[data-qat-test]', 'dialog'], effects: 1 },
  Disclosure: { file: 'disclosure/disclosure.qx', name: 'Disclosure', props: () => ({ children: 'More text' }), act: (r) => r.click('button'), updates: ['.ui-disclosure-button', '.ui-disclosure-body'] },
  Accordion: { file: 'disclosure/disclosure.qx', name: 'Accordion', props: () => ({ items: [{ id: 'a', title: 'Delivery' }, { id: 'b', title: 'Returns' }], children: (id: string) => `About ${id}` }), act: (r) => r.click('button'), updates: [(r) => r.all('.ui-accordion-button')[0], (r) => r.all('.ui-accordion-item')[0]] },
  Tree: { file: 'disclosure/disclosure.qx', name: 'Tree', props: () => ({ label: 'Files', items: [{ id: 'src', label: 'src', children: [{ id: 'a', label: 'a.qx' }] }] }), act: (r) => r.click('[role=treeitem]'), updates: [(r) => r.all('[role=treeitem]')[0], '[role=tree]'] },
  EmptyState: { file: 'empty/empty.qx', props: (s) => (s.a.set('No orders'), live(s.a, 'title')), act: (r, s) => r.act(() => s.a.set('No refunds')), updates: ['.ui-empty-title'] },
  ErrorFallback: { file: 'framework/framework.qx', name: 'ErrorFallback', props: (s) => (s.a.set('It failed'), live(s.a, 'title')), act: (r, s) => r.act(() => s.a.set('It broke')), updates: ['.ui-fallback-title'] },
  IslandMarker: { file: 'framework/framework.qx', name: 'IslandMarker', props: (s) => (s.a.set(1200), live(s.a, 'bytes', { name: 'cart' })), act: (r, s) => r.act(() => s.a.set(2400)), updates: ['.ui-island-label'] },
  Inspector: { file: 'framework/framework.qx', name: 'Inspector', props: () => ({ tabs: ['Signals', 'Effects'], nodes: [{ id: 'a', label: 'count' }] }), act: (r) => r.click('[role=tab]:nth-of-type(2)'), updates: ['[role=tab]', '[role=listbox]'] },
  Field: { file: 'input/input.qx', name: 'Field', props: (s) => (s.a.set(undefined), live(s.a, 'error', { id: 'f1', label: 'Email', children: 'control' })), act: (r, s) => r.act(() => s.a.set('Enter your email')), updates: ['.ui-field'] },
  TextField: { file: 'input/input.qx', name: 'TextField', props: () => ({ label: 'Ref', maxLength: 12 }), act: (r) => r.input('input', 'AZ-1'), updates: ['.ui-counter'] },
  TextArea: { file: 'input/input.qx', name: 'TextArea', props: () => ({ label: 'Note', maxLength: 200 }), act: (r) => r.input('textarea', 'Ring twice'), updates: ['.ui-counter', 'textarea'] },
  NumberField: { file: 'input/input.qx', name: 'NumberField', props: () => ({ label: 'Weight', value: 2 }), act: (r) => r.click('[aria-label=Increase]'), updates: ['input'] },
  PasswordField: { file: 'input/input.qx', name: 'PasswordField', props: () => ({ label: 'Password', value: 'secret' }), act: (r) => r.click('[aria-label="Show password"]'), updates: ['input', '.ui-clear'] },
  SearchField: { file: 'input/input.qx', name: 'SearchField', props: (s) => (s.a.set('tea'), live(s.a, 'value', { label: 'Search' })), act: (r, s) => r.act(() => s.a.set('coffee')), updates: ['input'] },
  Kbd: { file: 'kbd/kbd.qx', props: (s) => (s.a.set('Ctrl+K'), live(s.a, 'keys')), act: (r, s) => r.act(() => s.a.set('Ctrl+J')), updates: ['.ui-kbds'] },
  Kpi: { file: 'kpi/kpi.qx', props: (s) => (s.a.set('84'), live(s.a, 'value', { label: 'Orders' })), act: (r, s) => r.act(() => s.a.set('85')), updates: ['.ui-kpi-value'] },
  Link: { file: 'link/link.qx', props: (s) => (s.a.set('Orders'), live(s.a, 'children', { href: '/orders' })), act: (r, s) => r.act(() => s.a.set('Refunds')), updates: ['a'] },
  List: { file: 'list/list.qx', name: 'List', props: (s) => (s.a.set([{ id: 'a', title: 'Pack' }, { id: 'b', title: 'Ship' }]), live(s.a, 'items', { label: 'Steps' })), act: (r, s) => r.act(() => s.a.set([{ id: 'a', title: 'Pack' }, { id: 'b', title: 'Deliver' }])), updates: [(r) => r.all('.ui-list-text')[1].children[0]], effects: 1 },
  DescriptionList: { file: 'list/list.qx', name: 'DescriptionList', props: (s) => (s.a.set([{ term: 'Status', detail: 'New' }]), live(s.a, 'items')), act: (r, s) => r.act(() => s.a.set([{ term: 'Status', detail: 'Done' }])), updates: ['.ui-dl'] },
  Menu: { file: 'menu/menu.qx', name: 'Menu', props: () => ({ label: 'Actions', items: [{ label: 'Print', onSelect: () => {} }] }), act: (r) => r.click('button'), updates: ['.ui-menu-trigger', '.ui-menu-anchor', '[role=menu]'] },
  OtpField: { file: 'otp/otp.qx', props: () => ({ label: 'Code', length: 4 }), act: (r) => r.input('input', '7'), updates: [] },
  Pagination: { file: 'pagination/pagination.qx', props: () => ({ pages: 9, page: 1 }), act: (r) => r.click('[aria-label="Page 2"]'), updates: ['[aria-label="Previous page"]', 'nav', '[aria-label="Page 1"]', '[aria-label="Page 2"]'] },
  Popover: { file: 'popover/popover.qx', props: () => ({ label: 'Filters', children: 'Pick some' }), act: (r) => r.click('button'), updates: ['button', '[role=dialog]'], effects: 1 },
  Progress: { file: 'progress/progress.qx', name: 'Progress', props: (s) => (s.a.set(20), live(s.a, 'value', { label: 'Upload', showValue: true })), act: (r, s) => r.act(() => s.a.set(60)), updates: ['.ui-progress-fill', '.ui-progress-value', '[role=progressbar]'] },
  ProgressCircle: { file: 'progress/progress.qx', name: 'ProgressCircle', props: (s) => (s.a.set(20), live(s.a, 'value', { label: 'Upload' })), act: (r, s) => r.act(() => s.a.set(60)), updates: ['.ui-circle-fill', '[role=progressbar]'] },
  Segmented: { file: 'segmented/segmented.qx', props: () => ({ label: 'View', value: 'list', options: [{ value: 'list', label: 'List' }, { value: 'grid', label: 'Grid' }] }), act: (r) => r.click('button:nth-of-type(2)'), updates: ['[role=radio]'] },
  Select: { file: 'select/select.qx', name: 'Select', props: () => ({ label: 'Status', options: [{ value: 'new', label: 'New' }, { value: 'done', label: 'Done' }] }), act: (r) => r.click('button'), updates: ['[role=combobox]', '.ui-field', '[role=listbox]'], effects: 1 },
  Combobox: { file: 'select/select.qx', name: 'Combobox', props: () => ({ label: 'Courier', options: [{ value: 'a', label: 'Azərpoçt' }, { value: 'd', label: 'DHL' }] }), act: (r) => r.input('input', 'dh'), updates: ['input', '.ui-field', '[role=listbox]', '[role=option]'], effects: 2 },
  TopBar: { file: 'shell/shell.qx', name: 'TopBar', props: (s) => (s.a.set([{ label: 'Orders', href: '/o', current: true }, { label: 'Products', href: '/p' }]), live(s.a, 'nav', { brand: 'Shop' })), act: (r, s) => r.act(() => s.a.set([{ label: 'Orders', href: '/o' }, { label: 'Products', href: '/p', current: true }])), updates: ['.ui-topbar-nav'] },
  Sidebar: { file: 'shell/shell.qx', name: 'Sidebar', props: () => ({ label: 'Main', collapsible: true, groups: [{ items: [{ label: 'Orders', href: '/o' }] }] }), act: (r) => r.click('.ui-side-toggle'), updates: ['.ui-sidebar', '.ui-side-group', '.ui-side-item', '.ui-side-toggle'], effects: 1 },
  Skeleton: { file: 'skeleton/skeleton.qx', props: (s) => (s.a.set(2), live(s.a, 'lines')), act: (r, s) => r.act(() => s.a.set(3)), updates: ['.ui-skel-lines'] },
  Slider: { file: 'slider/slider.qx', name: 'Slider', props: () => ({ label: 'Volume', value: 40 }), act: (r) => r.keydown('[role=slider]', 'ArrowRight'), updates: ['.ui-rail-fill', '[role=slider]', '.ui-thumb-value'] },
  RangeSlider: { file: 'slider/slider.qx', name: 'RangeSlider', props: () => ({ label: 'Price', value: [20, 80] }), act: (r) => r.keydown('[role=slider]', 'ArrowRight'), updates: ['.ui-rail-fill', '[role=slider]', (r) => r.all('.ui-thumb-value')[0]] },
  Rating: { file: 'slider/slider.qx', name: 'Rating', props: () => ({ label: 'Rating', value: 2 }), act: (r) => r.keydown('[role=slider]', 'ArrowRight'), updates: ['[role=slider]', (r) => r.all('.ui-star')[2], '.ui-rating-text'] },
  Stepper: { file: 'stepper/stepper.qx', props: (s) => (s.a.set(1), live(s.a, 'current', { steps: ['Cart', 'Address', 'Pay'] })), act: (r, s) => r.act(() => s.a.set(2)), updates: [(r) => r.all('ol > li')[2], (r) => r.all('ol > li')[2].children[0], (r) => r.all('ol > li')[2].children[1], (r) => r.all('ol > li')[3], (r) => r.all('ol > li')[4]] },
  Table: { file: 'table/table.qx', props: () => ({ label: 'Orders', selectable: true, rowKey: (o: any) => o.id, columns: [{ key: 'id', label: 'Order' }], rows: [{ id: 'a' }, { id: 'b' }] }), act: (r) => r.click('tbody input'), updates: ['tbody tr:first-child', '.ui-table-wrap'], effects: 1 },
  Tabs: { file: 'tabs/tabs.qx', props: () => ({ label: 'Order', items: [{ id: 'a', label: 'Details' }, { id: 'b', label: 'History' }], children: (id: string) => `Panel ${id}` }), act: (r) => r.click('[role=tab]:nth-of-type(2)'), updates: ['[role=tab]', '[role=tabpanel]'] },
  Timeline: { file: 'timeline/timeline.qx', props: (s) => (s.a.set([{ title: 'Placed', time: '09:41' }]), live(s.a, 'items', { label: 'History' })), act: (r, s) => r.act(() => s.a.set([{ title: 'Placed', time: '09:41' }, { title: 'Packed', time: '10:02' }])), updates: ['.ui-timeline'] },
  Toggle: { file: 'toggle/toggle.qx', props: () => ({ label: 'Notify me' }), act: (r) => r.click('button'), updates: ['button'] },
  Tooltip: { file: 'tooltip/tooltip.qx', props: () => ({ text: 'Copy the link', delay: 0, children: () => Object.assign(document.createElement('button'), { textContent: 'Copy' }) }), act: async (r) => (r.focus('button'), r.settle()), updates: ['.ui-tooltip'], effects: 1 },
  FileUpload: { file: 'upload/upload.qx', props: (s) => (s.a.set([]), live(s.a, 'items', { label: 'Files' })), act: (r, s) => r.act(() => s.a.set([{ id: 'a', name: 'a.png', size: 1200, progress: 40 }])), updates: ['.ui-upload'] },
  WeekView: { file: 'week/week.qx', props: (s) => (s.a.set([]), live(s.a, 'events', { label: 'Week', start: '2026-10-19', locale: 'en', now: '2026-10-20T10:00' })), act: (r, s) => r.act(() => s.a.set([{ id: 'e', title: 'Briefing', start: '2026-10-20T09:00', end: '2026-10-20T10:00' }])), updates: ['ul.ui-week-list[aria-label="Tuesday, October 20, 2026"]'] },
  Form: { file: 'form/form.qx', name: 'Form', props: (s, m) => ({ of: form({ email: { type: 'email', required: true, message: 'Enter your email' } }), children: () => component(m.Field, { name: 'email', label: 'Email' }) }), act: (r) => r.submit('form'), updates: ['.ui-field', 'input'] },
  FormField: { file: 'form/form.qx', name: 'Field', props: () => ({ of: form({ city: { minLength: 2, message: 'Two letters or more' } }), name: 'city', label: 'City' }), act: (r) => r.input('input', 'B'), updates: ['input'] },
  LoadState: { file: 'framework/framework.qx', name: 'LoadState', props: (s) => (s.a.set(true), { of: { loading: s.a, data: () => (s.a() ? undefined : ['tea']), error: () => undefined, reload: () => {} }, label: 'Orders', children: (d: string[]) => d.join(', ') }), act: (r, s) => r.act(() => s.a.set(false)), updates: ['.ui-load'] },
  DataGrid: { file: 'grid/grid.qx', props: () => ({ label: 'Orders', rowKey: (o: any) => o.id, height: 200, columns: [{ key: 'id', label: 'Order', sortable: true }], rows: [{ id: 'b' }, { id: 'a' }] }), act: (r) => r.click('[role=columnheader] button, [role=columnheader]'), updates: ['tbody', '[role=columnheader]', '.ui-grid-head svg', (r) => r.all('tbody tr')[1], (r) => r.all('tbody tr')[2], (r) => r.all('tbody tr')[1].children[0], (r) => r.all('tbody tr')[2].children[0]] },
  Listbox: { file: 'listbox/listbox.qx', props: (s) => (s.a.set(0), live(s.a, 'active', { id: 'lb', anchor: document.body, options: [{ value: 'a', label: 'Tea' }, { value: 'b', label: 'Coffee' }], chosen: () => false, pick: () => {}, hover: () => {}, close: () => {} })), act: (r, s) => r.act(() => s.a.set(1)), updates: ['[role=option]'], effects: 1 },
  ContextMenu: { file: 'menu/menu.qx', name: 'ContextMenu', props: () => ({ label: 'Row', items: [{ label: 'Copy', onSelect: () => {} }], children: () => Object.assign(document.createElement('p'), { textContent: 'Row 1' }) }), act: (r) => r.act(() => r.q('p').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 5, clientY: 5 }))), updates: ['.ui-context-area', '[role=menu]'] },
  Toaster: { file: 'toast/toast.qx', name: 'Toaster', act: (r, s, m) => r.act(() => m.toast({ title: 'Saved', kind: 'success' })), updates: ['.ui-toast-list'] },
  VirtualList: { file: 'virtual-list.qx', props: (s) => (s.a.set(['a', 'b']), live(s.a, 'items', { itemHeight: 20, height: 100, label: 'Rows', children: (x: string) => x })), act: (r, s) => r.act(() => s.a.set(['a', 'b', 'c'])), updates: ['.virtual-list > [role=none]', (r) => r.all('.virtual-list-row')[0], (r) => r.all('.virtual-list-row')[1]] },
}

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
