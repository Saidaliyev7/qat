// @vitest-environment happy-dom
// qat/ui's dates (9b B2 wave 2), both surfaces: the calendar grid (the locale's names and first
// weekday, today, the chosen day, a range and its hover preview, disabled days; the WAI-APG keys),
// the date picker (typed in the locale's format, chosen from the popup, Today, invalid text), the
// range picker (presets, two picks), the time picker (typed, the columns' keys), relative time.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { load, mount } from './harness'

afterEach(() => (document.body.innerHTML = ''))
const key = (el: Element, k: string, o: KeyboardEventInit = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }))
const change = (i: HTMLInputElement, v: string) => ((i.value = v), i.dispatchEvent(new Event('change', { bubbles: true })))
/** Intl's thin and no-break spaces as plain ones */
const sp = (s: string | null | undefined) => s?.replace(/\s/g, ' ')
/** the grid's name: the month shown, as a screen reader hears it */
const title = (t: { q: (s: string) => HTMLElement }) => document.getElementById(t.q('[role=grid]').getAttribute('aria-labelledby')!)?.textContent
const focusedDate = () => (document.activeElement as HTMLElement)?.dataset.date

for (const surface of ['qx', 'tsx']) {
  describe(`dates (.${surface})`, () => {
    it('helpers: ISO days, months clamped to their end, six weeks from the first weekday, parsing in the locale order', async () => {
      const { add, parse, ago } = await load(`date/date.${surface}`)
      const { weeks, firstDay } = await load(`calendar/calendar.${surface}`)
      expect([add('2026-01-31', 0, 1), add('2026-12-31', 1), add('2026-03-01', -1), firstDay('az'), firstDay('en')]).toEqual(['2026-02-28', '2027-01-01', '2026-02-28', 1, 0])
      const w = weeks('2026-10-23', 1)
      expect([w.length, w[0][0], w[5][6], weeks('2026-10-23', 0)[0][0]]).toEqual([6, '2026-09-28', '2026-11-08', '2026-09-27'])
      expect([parse('23.10.2026', 'az'), parse('10/23/2026', 'en'), parse('31.02.2026', 'az'), parse('23.10', 'az')]).toEqual(['2026-10-23', '2026-10-23', null, null])
      const now = new Date('2026-10-23T14:12').getTime()
      expect([ago('2026-10-23T11:12', 'en', now), ago('2026-10-22T10:00', 'en', now), ago('2026-10-23T11:12', 'az', now)]).toEqual(['3 hours ago', 'yesterday', '3 saat öncə'])
    })
    it('Calendar (az): Monday first, the month capitalised, a grid of named days; today and the chosen day; a click chooses', async () => {
      const { Calendar } = await load(`calendar/calendar.${surface}`)
      const { iso } = await load(`date/date.${surface}`)
      const got: string[] = []
      const t = await mount(Calendar, { value: '2026-10-23', locale: 'az', 'on:update:value': (v: string) => got.push(v) })
      const days = t.all('.ui-cal-day')
      expect([title(t), t.all('th').map((h) => h.textContent).join(' '), days.length]).toEqual(['Oktyabr 2026', 'B.E. Ç.A. Ç. C.A. C. Ş. B.', 42])
      const chosen = t.q('.ui-chosen')
      expect([chosen.dataset.date, chosen.getAttribute('aria-label'), chosen.getAttribute('tabindex'), chosen.parentElement!.getAttribute('aria-selected'), t.all('[tabindex="0"]').length]).toEqual(['2026-10-23', '23 oktyabr 2026, cümə', '0', 'true', 1])
      expect(t.q('[aria-current=date]')?.dataset.date ?? iso(new Date())).toBe(iso(new Date()))
      ;(t.q('[data-date="2026-10-02"]') as HTMLButtonElement).click()
      expect([got, t.q('.ui-chosen').dataset.date]).toEqual([['2026-10-02'], '2026-10-02'])
    })
    it('Calendar header: the month and the year are selects (for touch); choosing one moves the month shown, keeping the day where it can', async () => {
      const { Calendar } = await load(`calendar/calendar.${surface}`)
      const t = await mount(Calendar, { value: '2026-01-31', locale: 'en-GB', min: '2020-01-01', max: '2030-12-31' })
      const [month, year] = t.all('.ui-cal-title [role=combobox]') as HTMLButtonElement[]
      expect([month.textContent, year.textContent, document.getElementById(month.id)?.closest('.ui-field')?.querySelector('label')?.textContent]).toEqual(['January', '2026', 'Month'])
      month.click()
      expect(t.all('[role=option]').length).toBe(12)
      ;(t.all('[role=option]')[1] as HTMLElement).click()
      expect([title(t), t.q('[tabindex="0"]').dataset.date, t.q('.ui-chosen').dataset.date]).toEqual(['February 2026', '2026-02-28', '2026-01-31']) // (31 Jan → the 28th of February; the choice stays)
      year.click()
      const opts = t.all('[role=option]')
      expect([opts.length, opts[0].textContent, opts.at(-1)!.textContent]).toEqual([11, '2020', '2030'])
      ;(opts.find((o) => o.textContent === '2028') as HTMLElement).click()
      expect([title(t), (t.all('.ui-cal-title [role=combobox]')[1] as HTMLElement).textContent]).toEqual(['February 2028', '2028'])
    })
    it('Calendar keys: arrows a day or a week, PageDown a month (into the next month), Shift+PageUp a year, Home/End the week, Enter chooses', async () => {
      const { Calendar } = await load(`calendar/calendar.${surface}`)
      const got: string[] = []
      const t = await mount(Calendar, { value: '2026-10-23', locale: 'en-GB', autofocus: true, 'on:pick': (v: string) => got.push(v) })
      const grid = t.q('[role=grid]')
      expect(focusedDate()).toBe('2026-10-23')
      key(grid, 'ArrowRight')
      key(grid, 'ArrowDown')
      expect(focusedDate()).toBe('2026-10-31')
      key(grid, 'PageDown')
      expect([focusedDate(), title(t)]).toEqual(['2026-11-30', 'November 2026'])
      key(grid, 'Home')
      expect(focusedDate()).toBe('2026-11-30') // (a Monday: the week starts on it)
      key(grid, 'End')
      expect(focusedDate()).toBe('2026-12-06')
      key(grid, 'PageUp', { shiftKey: true })
      expect(focusedDate()).toBe('2025-12-06')
      key(grid, 'Enter')
      expect(got).toEqual(['2025-12-06'])
    })
    it('Calendar range: the first pick starts, the second ends (swapped when earlier); the days between; hover previews the end; min/max disable', async () => {
      const { Calendar } = await load(`calendar/calendar.${surface}`)
      const got: string[] = []
      const t = await mount(Calendar, { range: true, start: '2026-10-10', end: '2026-10-12', min: '2026-10-03', locale: 'en', 'on:update:start': (v: string) => got.push('s' + v), 'on:update:end': (v: string) => got.push('e' + v) })
      const between = () => t.all('.ui-between').map((d) => d.dataset.date)
      expect([between(), t.all('.ui-chosen').map((d) => d.dataset.date)]).toEqual([['2026-10-11'], ['2026-10-10', '2026-10-12']])
      const at = (d: string) => t.q(`[data-date="${d}"]`) as HTMLButtonElement
      at('2026-10-20').click()
      // (a new range's first day takes the end before it away where it is bound too, D348)
      expect([got, between()]).toEqual([['s2026-10-20', 'eundefined'], []])
      at('2026-10-17').dispatchEvent(new Event('pointerenter'))
      expect(between()).toEqual(['2026-10-17', '2026-10-18', '2026-10-19'])
      at('2026-10-17').click()
      expect(got.slice(2)).toEqual(['s2026-10-17', 'e2026-10-20'])
      expect([at('2026-10-02').getAttribute('aria-disabled'), (at('2026-10-02').click(), got.length)]).toEqual(['true', 4])
    })
    it('DatePicker: typed in the locale format; invalid text says the format; the popup opens on the chosen day, a pick closes it, focus back in the field; Today', async () => {
      const { DatePicker, iso } = await load(`date/date.${surface}`)
      const got: (string | undefined)[] = []
      const t = await mount(DatePicker, { label: () => 'Delivery date', locale: 'az', 'on:update:value': (v: string) => got.push(v) })
      const input = t.q('input') as HTMLInputElement
      expect([input.placeholder, t.q('label').getAttribute('for') === input.id]).toEqual(['dd.mm.yyyy', true])
      change(input, '23.10.2026')
      expect([got, input.value]).toEqual([['2026-10-23'], '23.10.2026'])
      change(input, '31.13.2026')
      expect([input.getAttribute('aria-invalid'), document.getElementById(input.getAttribute('aria-describedby')!)?.textContent]).toEqual(['true', 'Enter a date as dd.mm.yyyy'])
      change(input, '1.11.2026')
      const toggle = t.q('.ui-date-toggle') as HTMLButtonElement
      toggle.click()
      expect([toggle.getAttribute('aria-expanded'), t.q('[role=dialog]').getAttribute('aria-label'), focusedDate(), input.getAttribute('aria-invalid')]).toEqual(['true', 'Choose date', '2026-11-01', null])
      key(document.activeElement!, 'ArrowRight')
      key(document.activeElement!, 'Enter')
      expect([got.at(-1), input.value, t.q('[role=dialog]'), document.activeElement]).toEqual(['2026-11-02', '02.11.2026', null, input])
      toggle.click()
      key(document.activeElement!, 'Escape')
      expect([t.q('[role=dialog]'), document.activeElement]).toEqual([null, input])
      toggle.click()
      const todayButton = t.q('.ui-cal-today') as HTMLButtonElement
      expect(todayButton.textContent).toBe('Bu gün')
      todayButton.click()
      expect(got.at(-1)).toBe(iso(new Date()))
    })
    it('DateRangePicker: the button names the range; a preset sets it; two picks in the calendar set it and close', async () => {
      const { DateRangePicker, add, iso } = await load(`date/date.${surface}`)
      const got: string[] = []
      const t = await mount(DateRangePicker, { label: 'Placed', start: '2026-10-01', end: '2026-10-23', locale: 'en', 'on:update:start': (v: string) => got.push('s' + v), 'on:update:end': (v: string) => got.push('e' + v) })
      const b = t.q('.ui-date-trigger') as HTMLButtonElement
      expect([sp(b.getAttribute('aria-label')), sp(b.textContent)]).toEqual(['Placed: Oct 1 – 23', 'Oct 1 – 23'])
      b.click()
      const presets = t.all('.ui-range-preset')
      expect([presets.map((p) => p.textContent), sp(t.q('.ui-cal-foot').textContent)]).toEqual([['Today', 'Last 7 days', 'This month'], 'Oct 1 – 23, 23 days'])
      presets[1].click()
      const today = iso(new Date())
      expect([got, t.q('[role=dialog]')]).toEqual([['s' + add(today, -6), 'e' + today], null])
      b.click()
      ;(t.q('[data-date="2026-10-05"]') as HTMLButtonElement)?.click()
      expect(!!t.q('[role=dialog]')).toBe(true)
    })
    it('TimePicker: typed (930 → 09:30), invalid says the format; the columns: ↓ steps the hour, → goes to minutes, ↓ steps by the step, Enter closes', async () => {
      const { TimePicker } = await load(`date/date.${surface}`)
      const got: (string | undefined)[] = []
      const t = await mount(TimePicker, { label: () => 'Window starts', step: 15, 'on:update:value': (v: string) => got.push(v) })
      const input = t.q('input') as HTMLInputElement
      change(input, '930')
      expect([got, input.value]).toEqual([['09:30'], '09:30'])
      change(input, '25:00')
      expect(input.getAttribute('aria-invalid')).toBe('true')
      ;(t.q('.ui-date-toggle') as HTMLButtonElement).click()
      const lists = t.all('[role=listbox]')
      expect([lists.map((l) => l.getAttribute('aria-label')), lists[0].children.length, lists[1].children.length, t.all('[aria-selected=true]').map((o) => o.textContent)]).toEqual([['Hours', 'Minutes'], 24, 4, ['09', '30']])
      const hour = t.q('[aria-selected=true]') as HTMLElement
      hour.focus()
      key(hour, 'ArrowDown')
      expect([got.at(-1), document.activeElement?.textContent]).toEqual(['10:30', '10'])
      key(document.activeElement!, 'ArrowRight')
      expect(document.activeElement?.textContent).toBe('30')
      key(document.activeElement!, 'ArrowDown')
      expect(got.at(-1)).toBe('10:45')
      key(document.activeElement!, 'Enter')
      expect([t.q('[role=dialog]'), document.activeElement, input.value]).toEqual([null, input, '10:45'])
    })
    it('Azerbaijani where Intl has none (Chromium answers az with the root locale): with @qatjs/ui/intl-az, names, 23.10.2026, Bu gün, parsing, relative time; without it, Intl as it is', async () => {
      const { DatePicker, RelativeTime, parse, extra, format } = await load(`date/date.${surface}`)
      const Real = Intl.DateTimeFormat
      // (the reduced ICU: az resolves, its data is the root locale's — here, its month name)
      ;(Intl as any).DateTimeFormat = Object.assign(function (l: string, o: any) { return /^az/.test(String(l)) ? { format: () => (o?.month === 'long' && !o.year ? 'M10' : '2026-10-23') } : new Real(l, o) }, Real)
      const saved = (globalThis as any).__qat_intl
      try {
        delete (globalThis as any).__qat_intl
        expect([extra('az'), format('2026-10-23', 'az', 'n')]).toEqual([undefined, '2026-10-23'])
        // (the module registers itself on import; imported once per run, so the second surface puts it back)
        ;((globalThis as any).__qat_intl ||= {}).az = (await import('../intl/az.js')).default
        expect([!!extra('az'), extra('en'), parse('23.10.2026', 'az')]).toEqual([true, undefined, '2026-10-23'])
        const t = await mount(DatePicker, { label: () => 'Tarix', locale: 'az', value: '2026-10-23' })
        expect((t.q('input') as HTMLInputElement).value).toBe('23.10.2026')
        ;(t.q('.ui-date-toggle') as HTMLButtonElement).click()
        expect([title(t), t.all('th').map((h) => h.textContent).join(' '), t.q('.ui-chosen').getAttribute('aria-label'), t.q('.ui-cal-foot span').textContent, t.q('.ui-cal-today').textContent]).toEqual(['Oktyabr 2026', 'B.E. Ç.A. Ç. C.A. C. Ş. B.', '23 oktyabr 2026, cümə', '23 oktyabr 2026', 'Bu gün'])
        const r = await mount(RelativeTime, { date: '2026-10-23T11:12', locale: 'az', now: new Date('2026-10-23T14:12').getTime() })
        expect([r.q('time').textContent?.trim(), r.q('time').title]).toEqual(['3 saat öncə', '23 oktyabr 2026, 11:12'])
      } finally {
        ;(Intl as any).DateTimeFormat = Real
        ;(globalThis as any).__qat_intl = saved
      }
    })
    it('RelativeTime: words in the locale, the date in datetime, the full date in title', async () => {
      const { RelativeTime } = await load(`date/date.${surface}`)
      const t = await mount(RelativeTime, { date: '2026-10-23T11:12', locale: 'en-GB', now: new Date('2026-10-23T14:12').getTime() })
      expect([t.q('time').textContent?.trim(), t.q('time').getAttribute('datetime'), sp(t.q('time').title)]).toEqual(['3 hours ago', '2026-10-23T11:12', '23 October 2026 at 11:12'])
    })
    it('RelativeTime follows the clock while it is on the page, and stops when it is gone', async () => {
      const { RelativeTime } = await load(`date/date.${surface}`)
      vi.useFakeTimers({ now: new Date('2026-10-23T14:12:00Z') })
      try {
        const t = await mount(RelativeTime, { date: '2026-10-23T14:11:55Z', locale: 'en-GB' })
        expect(t.q('time').textContent?.trim()).toBe('5 seconds ago')
        await vi.advanceTimersByTimeAsync(10_000)
        expect(t.q('time').textContent?.trim()).toBe('15 seconds ago')
        await vi.advanceTimersByTimeAsync(120_000)
        expect(t.q('time').textContent?.trim()).toBe('2 minutes ago')
        t.dispose()
        expect(vi.getTimerCount()).toBe(0)
      } finally {
        vi.useRealTimers()
      }
    })
  })
}
