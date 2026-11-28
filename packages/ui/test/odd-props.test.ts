// @vitest-environment happy-dom
// qat/ui with what nobody writes on purpose (D356), both surfaces: a list that is not there yet (a
// load's), a date that is '' or no date, a count or a part that came of a division by zero, a
// locale written en_US. Each of these threw as the component was made — it was not rendered — or
// hung the page, or said "NaN %" or "undefined" to its reader.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { load, mount } from './harness'

afterEach(() => (document.body.innerHTML = ''))
/** mount `name` of `file` with `props`; what it said on console.error */
const quiet = async (file: string, name: string, props: Record<string, unknown>) => {
  const said = vi.spyOn(console, 'error').mockImplementation(() => {})
  const mod = await load(file)
  const t = await mount(mod[name], props)
  const errors = said.mock.calls.map((c) => String(c[0]))
  said.mockRestore()
  return { t, errors, mod }
}

for (const surface of ['qx', 'tsx']) {
  describe(`odd props (.${surface})`, () => {
    it('a list that is not there yet is an empty list', async () => {
      const lists: [string, string, Record<string, unknown>][] = [
        ['avatar/avatar', 'AvatarGroup', {}],
        ['breadcrumb/breadcrumb', 'default', {}],
        ['combobox/combobox', 'Combobox', { label: 'City' }],
        ['disclosure/disclosure', 'Tree', { label: 'Files' }],
        ['grid/grid', 'default', { label: 'Orders' }],
        ['segmented/segmented', 'default', { label: 'View' }],
        ['select/select', 'Select', { label: 'City' }],
        ['table/table', 'default', { label: 'Orders' }],
        ['tabs/tabs', 'default', { label: 'Order' }],
        ['week/week', 'default', { label: 'Week', start: '2026-11-23', locale: 'en' }],
      ]
      for (const [file, name, props] of lists) {
        const { errors, mod } = await quiet(`${file}.${surface}`, name, props)
        expect([file, typeof mod[name], errors]).toEqual([file, 'function', []])
      }
    })
    it('a list with an entry that is nothing — [first, admin && settings], a find() that missed — draws the others (D357: it threw of a null)', async () => {
      const item = { id: 'a', label: 'A', value: 'a', title: 'A', href: '/a', term: 'A', detail: 'a', name: 'a.txt', size: 1 }
      const lists: [string, string, Record<string, unknown>, string][] = [
        ['avatar/avatar', 'AvatarGroup', { names: ['Ada Lovelace', null, undefined] }, 'names'],
        ['breadcrumb/breadcrumb', 'default', { items: [item, null, false] }, 'items'],
        ['checkbox/checkbox', 'RadioGroup', { label: 'Plan', options: [item, null, false] }, 'options'],
        ['disclosure/disclosure', 'Accordion', { items: [item, null, false] }, 'items'],
        ['disclosure/disclosure', 'Tree', { label: 'Files', items: [item, null] }, 'items'],
        ['list/list', 'List', { label: 'L', items: [item, null, false] }, 'items'],
        ['list/list', 'DescriptionList', { items: [item, null] }, 'items'],
        ['segmented/segmented', 'default', { label: 'View', options: [item, null, false] }, 'options'],
        ['select/select', 'Select', { label: 'City', options: [item, null] }, 'options'],
        ['shell/shell', 'TopBar', { nav: [item, null, false] }, 'nav'],
        ['shell/shell', 'Sidebar', { label: 'Nav', groups: [{ items: [item, null] }, null] }, 'groups'],
        ['stepper/stepper', 'default', { label: 'Steps', steps: ['One', null, 'Two'] }, 'steps'],
        ['tabs/tabs', 'default', { label: 'Order', items: [item, null, false], children: (id: string) => id }, 'items'],
        ['timeline/timeline', 'default', { label: 'T', items: [item, null] }, 'items'],
        ['upload/upload', 'default', { label: 'Files', items: [item, null] }, 'items'],
        ['combobox/combobox', 'Combobox', { label: 'City', options: [item, null] }, 'options'],
      ]
      for (const [file, name, props, prop] of lists) {
        const { errors, mod } = await quiet(`${file}.${surface}`, name, props)
        expect([file, name, typeof mod[name], errors]).toEqual([file, name, 'function', []])
        // (and one that is no list at all is none)
        expect([file, (await quiet(`${file}.${surface}`, name, { ...props, [prop]: { a: 1 } })).errors]).toEqual([file, []])
      }
    })
    it('a name, keys and a date that are not there yet: the element, and no word in it', async () => {
      const a = await quiet(`avatar/avatar.${surface}`, 'Avatar', {})
      const k = await quiet(`kbd/kbd.${surface}`, 'default', {})
      const r = await quiet(`date/date.${surface}`, 'RelativeTime', {})
      expect([a.errors, k.errors, r.errors, r.t.q('time').textContent, r.t.q('time').hasAttribute('datetime')]).toEqual([[], [], [], '', false])
      for (const date of ['', 'soon', null, 5, new Date(NaN)]) expect((await quiet(`date/date.${surface}`, 'RelativeTime', { date })).errors).toEqual([])
      // (a Date is a date)
      const d = await quiet(`date/date.${surface}`, 'RelativeTime', { date: new Date(Date.UTC(2026, 10, 27, 9)), now: Date.UTC(2026, 10, 28, 9), locale: 'en' })
      expect([d.errors, d.t.q('time').textContent, d.t.q('time').getAttribute('datetime')]).toEqual([[], 'yesterday', '2026-11-27T09:00:00.000Z'])
    })
    it('a date that is "" or no date is no date; a locale written en_US is en-US, one that is none is en', async () => {
      for (const value of ['', 'soon', '2026-13-45', 5, {}]) {
        const c = await quiet(`calendar/calendar.${surface}`, 'Calendar', { value, locale: 'en' })
        expect([value, c.errors, /NaN|Invalid/.test(c.t.text() ?? '')]).toEqual([value, [], false])
        const p = await quiet(`date/date.${surface}`, 'DatePicker', { label: 'Day', value, locale: 'en' })
        expect([value, p.errors, (p.t.q('input') as HTMLInputElement).value]).toEqual([value, [], ''])
      }
      // (a time after the day is left off: the day is chosen)
      const c = await quiet(`calendar/calendar.${surface}`, 'Calendar', { value: '2026-10-23T10:00:00Z', locale: 'en' })
      expect(c.t.q('[aria-selected=true] [data-date]')?.getAttribute('data-date')).toBe('2026-10-23')
      for (const locale of ['en_US', 'not a locale', 5]) {
        expect((await quiet(`calendar/calendar.${surface}`, 'Calendar', { value: '2026-10-23', locale })).errors).toEqual([])
        expect((await quiet(`date/date.${surface}`, 'DatePicker', { label: 'Day', locale })).errors).toEqual([])
      }
    })
    it('<Pagination pages={Infinity}> ends (a total divided by a page size of 0): the first pages, and no last', async () => {
      const { pageWindow } = await load(`pagination/pagination.${surface}`)
      expect([pageWindow(3, Infinity), pageWindow(1, NaN), pageWindow(1, 0), pageWindow(2, 2.5), pageWindow(NaN, 10)]).toEqual([[1, 2, 3, 4, 0], [], [], [1, 2], [1, 2, 0, 10]])
      // (and what it was is what it is)
      expect([pageWindow(1, 25), pageWindow(12, 25), pageWindow(3, 4), pageWindow(50, 10), pageWindow(-5, 10), pageWindow(1, 1)]).toEqual([[1, 2, 0, 25], [1, 0, 11, 12, 13, 0, 25], [1, 2, 3, 4], [1, 0, 10], [1, 0, 10], [1]])
      const p = await quiet(`pagination/pagination.${surface}`, 'default', { pages: Infinity, page: 2 })
      expect([p.errors, p.t.all('.ui-page:not(.ui-page-step):not(.ui-page-gap)').map((b) => b.textContent?.trim())]).toEqual([[], ['1', '2', '3']])
    })
    it('<Progress> of 0 done of 0 is not known, not "NaN %"', async () => {
      for (const [value, max] of [[NaN, 100], [0 / 0, 0], [5, 0], [Infinity, 100], ['half', 100], [5, NaN]]) {
        const p = await quiet(`progress/progress.${surface}`, 'Progress', { label: 'Sent', value, max })
        const bar = p.t.q('[role=progressbar]')
        expect([p.errors, /NaN|Infinity/.test(p.t.html()), bar.hasAttribute('aria-valuenow') && !Number.isFinite(+bar.getAttribute('aria-valuenow')!)]).toEqual([[], false, false])
        const c = await quiet(`progress/progress.${surface}`, 'ProgressCircle', { label: 'Sent', value, max })
        expect([c.errors, /NaN|Infinity/.test(c.t.html())]).toEqual([[], false])
      }
      const p = await quiet(`progress/progress.${surface}`, 'Progress', { label: 'Sent', value: 5, max: 20 })
      expect([p.t.q('.ui-progress-value').textContent?.replace(/\s+/g, ' ').trim(), p.t.q('[role=progressbar]').getAttribute('aria-valuenow')]).toEqual(['25 %', '5'])
    })
    it('a slider whose value, or whose ends, are no number shows none of them: its least, and never "NaN" (D358)', async () => {
      for (const props of [{ value: NaN }, { value: Infinity }, { min: NaN }, { max: NaN }, { value: 'x' }]) {
        const s = await quiet(`slider/slider.${surface}`, 'Slider', { label: 'Volume', ...props })
        expect([props, s.errors, /NaN|Infinity/.test(s.t.html())]).toEqual([props, [], false])
      }
      for (const value of [[NaN, 5], [1], 'x', NaN]) {
        const r = await quiet(`slider/slider.${surface}`, 'RangeSlider', { label: 'Price', value })
        expect([value, r.errors, /NaN|undefined/.test(r.t.html())]).toEqual([value, [], false])
      }
      const ok = await quiet(`slider/slider.${surface}`, 'Slider', { label: 'Volume', value: 30 })
      expect(ok.t.q('[role=slider]').getAttribute('aria-valuenow')).toBe('30')
    })
    it('a count that is no count draws none, or its most: no array no engine makes', async () => {
      const cases: [string, string, Record<string, unknown>][] = [
        ['otp/otp', 'default', { label: 'Code', length: Infinity }],
        ['otp/otp', 'default', { label: 'Code', length: NaN }],
        ['otp/otp', 'default', { label: 'Code', length: -3 }],
        ['skeleton/skeleton', 'default', { lines: Infinity }],
        ['skeleton/skeleton', 'default', { lines: -1 }],
        ['slider/slider', 'Slider', { label: 'Volume', ticks: Infinity }],
        ['slider/slider', 'Rating', { label: 'Stars', max: Infinity }],
        ['slider/slider', 'Rating', { label: 'Stars', max: NaN }],
      ]
      for (const [file, name, props] of cases) expect([file, props, (await quiet(`${file}.${surface}`, name, props)).errors]).toEqual([file, props, []])
      expect((await quiet(`otp/otp.${surface}`, 'default', { label: 'Code', length: Infinity })).t.all('input').length).toBe(64)
    })
    it('a label that was not given is not the word "undefined"', async () => {
      const r = await quiet(`date/date.${surface}`, 'DateRangePicker', { locale: 'en' })
      const s = await quiet(`slider/slider.${surface}`, 'RangeSlider', {})
      expect([r.errors, s.errors, /undefined/.test(r.t.html()), /undefined/.test(s.t.html())]).toEqual([[], [], false, false])
    })
  })
}
