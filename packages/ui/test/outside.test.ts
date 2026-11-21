// @vitest-environment happy-dom
// qat/ui read through (D348): a field and the value given to it from outside, both surfaces. Found
// in Chromium on a page that bound each: a date set or cleared by its parent was not shown; text
// that was no date stayed over the next date; a number field took back "1." as empty and 1.5
// could not be typed; a new range's first day left the end of the range before it.
import { afterEach, describe, expect, it } from 'vitest'
import { signal } from '../../qat/src/index'
import { load, mount } from './harness'

afterEach(() => (document.body.innerHTML = ''))
const change = (i: HTMLInputElement, v: string) => ((i.value = v), i.dispatchEvent(new Event('change', { bubbles: true })))

for (const surface of ['qx', 'tsx']) {
  describe(`a field and its value from outside (.${surface})`, () => {
    it('DatePicker and TimePicker show a value their parent sets, and none when it takes it away', async () => {
      const { DatePicker, TimePicker } = await load(`date/date.${surface}`)
      const day = signal<string | undefined>('2026-10-23')
      const time = signal<string | undefined>('14:30')
      const t = await mount(DatePicker, { locale: 'en-GB', get value() { return day() } })
      const u = await mount(TimePicker, { get value() { return time() } })
      const d = t.q('input') as HTMLInputElement
      const h = u.q('input') as HTMLInputElement
      expect([d.value, h.value]).toEqual(['23/10/2026', '14:30'])
      day.set('2026-12-25')
      time.set('09:05')
      expect([d.value, h.value]).toEqual(['25/12/2026', '09:05'])
      day.set(undefined)
      time.set(undefined)
      expect([d.value, h.value]).toEqual(['', ''])
    })
    it('text that is no date gives way to the next date shown, and its error with it', async () => {
      const { DatePicker } = await load(`date/date.${surface}`)
      const day = signal<string | undefined>('2026-10-23')
      const t = await mount(DatePicker, { locale: 'en-GB', get value() { return day() } })
      const d = t.q('input') as HTMLInputElement
      change(d, 'abc')
      expect(d.getAttribute('aria-invalid')).toBe('true')
      day.set('2026-12-25')
      expect([d.value, d.getAttribute('aria-invalid')]).toEqual(['25/12/2026', null])
    })
    it('NumberField: what its own input gave is not written back into it (the field is the user’s while they type)', async () => {
      const { NumberField } = await load(`input/input.${surface}`)
      const kg = signal<number | null>(null)
      const t = await mount(NumberField, { get value() { return kg() }, 'on:update:value': (v: number | null) => kg.set(v) })
      const el = t.q('input') as HTMLInputElement
      // (every write to the field's value from here on)
      const writes: string[] = []
      const own = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!
      Object.defineProperty(el, 'value', { configurable: true, get: () => own.get!.call(el), set: (v) => (writes.push(String(v)), own.set!.call(el, v)) })
      const type = (text: string) => (own.set!.call(el, text), el.dispatchEvent(new Event('input', { bubbles: true })))
      type('1')
      type('') // ("1.": no number yet — the field reads as empty, and gives null)
      type('1.5')
      expect([kg(), writes]).toEqual([1.5, []])
      // (and a number from outside, another than the field holds, is written)
      kg.set(3)
      expect([el.value, writes]).toEqual(['3', ['3']])
      kg.set(null)
      expect(el.value).toBe('')
    })
    it('ColorField and OtpField follow a value from outside; text that is no colour gives way to the next colour', async () => {
      const { default: ColorField } = await load(`color/color.${surface}`)
      const { default: OtpField } = await load(`otp/otp.${surface}`)
      const colour = signal<string | undefined>('#ff0000')
      const code = signal<string | undefined>('12')
      const t = await mount(ColorField, { label: () => 'Colour', swatches: ['#FF0000'], get value() { return colour() } })
      const u = await mount(OtpField, { label: 'Code', length: 4, get value() { return code() } })
      const field = t.q('input.ui-mono') as HTMLInputElement
      const cells = () => u.all('.ui-otp-cell').map((c) => (c as HTMLInputElement).value).join('|')
      expect([field.value, cells()]).toEqual(['#FF0000', '1|2||'])
      colour.set('#00ff00')
      code.set('')
      expect([field.value, cells()]).toEqual(['#00FF00', '|||'])
      change(field, 'zzz')
      expect(field.getAttribute('aria-invalid')).toBe('true')
      colour.set('#00ff00') // (the same colour again is no change: the junk stays until one is shown)
      ;(t.q('.ui-swatch') as HTMLButtonElement).click()
      expect([field.value, field.getAttribute('aria-invalid')]).toEqual(['#FF0000', null])
    })
    it('DateRangePicker closed with one end chosen keeps the range it had', async () => {
      const { DateRangePicker } = await load(`date/date.${surface}`)
      const got: string[] = []
      const t = await mount(DateRangePicker, { label: 'Placed', locale: 'en-GB', start: '2026-10-01', end: '2026-10-05', 'on:update:start': (v: string) => got.push('s' + v), 'on:update:end': (v: string) => got.push('e' + v) })
      const button = t.q('.ui-date-trigger') as HTMLButtonElement
      const before = button.textContent
      button.click()
      ;(document.querySelector('[data-date="2026-10-10"]') as HTMLButtonElement).click()
      expect(document.querySelector('.ui-range-cal .ui-cal-foot')!.textContent!.trim()).toBe('Choose the first day, then the last')
      document.querySelector('[role=dialog]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
      expect([document.querySelector('[role=dialog]'), button.textContent, got]).toEqual([null, before, []])
    })
  })
}
