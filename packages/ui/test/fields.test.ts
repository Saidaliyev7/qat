// @vitest-environment happy-dom
// The input family, <Checkbox> and <RadioGroup> (9b B2), both surfaces: labels, descriptions,
// errors, clear, counter, the stepper, show/hide, indeterminate, the radio group's value.
import { afterEach, describe, expect, it } from 'vitest'
import { load, mount } from './harness'

afterEach(() => (document.body.innerHTML = ''))
const type = (el: HTMLInputElement | HTMLTextAreaElement, v: string) => ((el.value = v), el.dispatchEvent(new Event('input', { bubbles: true })))

for (const surface of ['qx', 'tsx']) {
  describe(`the input family (.${surface})`, () => {
    it('TextField: a <label for>, the help as its description; an error replaces it and sets aria-invalid', async () => {
      const { TextField } = await load(`input/input.${surface}`)
      const t = await mount(TextField, { label: () => 'Email', required: true, help: () => 'We only use it for the receipt.' })
      const input = t.q('input') as HTMLInputElement
      const label = t.q('label')
      expect([label.getAttribute('for'), label.textContent, input.required]).toEqual([input.id, 'Email*', true])
      expect(document.getElementById(input.getAttribute('aria-describedby')!)!.textContent).toBe('We only use it for the receipt.')
      const u = await mount(TextField, { label: () => 'Email', error: () => 'That address has no @.', help: () => 'ignored' })
      const bad = u.q('input')
      expect([bad.getAttribute('aria-invalid'), document.getElementById(bad.getAttribute('aria-describedby')!)!.textContent]).toEqual(['true', 'That address has no @.'])
    })
    it('TextField: typing emits the value; the counter counts; clear empties it and keeps focus', async () => {
      const { TextField } = await load(`input/input.${surface}`)
      const got: string[] = []
      const t = await mount(TextField, { label: () => 'Ref', maxLength: 12, clearable: true, 'on:update:value': (v: string) => got.push(v) })
      const input = t.q('input') as HTMLInputElement
      type(input, 'AZ-10482')
      expect(t.q('.ui-counter').textContent).toBe('8 / 12')
      ;(t.q('[aria-label=Clear]') as HTMLButtonElement).click()
      expect([got, input.value, document.activeElement === input, t.q('[aria-label=Clear]')]).toEqual([['AZ-10482', ''], '', true, null])
    })
    it('TextArea: its counter; NumberField: the stepper emits numbers, empty is null', async () => {
      const { TextArea, NumberField } = await load(`input/input.${surface}`)
      const a = await mount(TextArea, { label: () => 'Note', maxLength: 200 })
      type(a.q('textarea') as HTMLTextAreaElement, 'Qapı zəngi işləmir')
      expect(a.q('.ui-counter').textContent).toBe('18 / 200')
      const got: (number | null)[] = []
      const n = await mount(NumberField, { label: () => 'Weight', value: 2, step: 1, unit: () => 'kg', 'on:update:value': (v: number | null) => got.push(v) })
      ;(n.q('[aria-label=Increase]') as HTMLButtonElement).click()
      type(n.q('input') as HTMLInputElement, '')
      expect([got, n.q('.ui-suffix').textContent]).toEqual([[3, null], 'kg'])
    })
    it('PasswordField: show and hide; SearchField: named by its label', async () => {
      const { PasswordField, SearchField } = await load(`input/input.${surface}`)
      const p = await mount(PasswordField, { label: () => 'New password', strength: 2, strengthText: () => 'Fair.' })
      const show = p.q('[aria-label="Show password"]') as HTMLButtonElement
      show.click()
      expect([(p.q('input') as HTMLInputElement).type, show.getAttribute('aria-pressed'), p.q('.ui-strength').className]).toEqual(['text', 'true', 'ui-strength ui-strength-2'])
      const s = await mount(SearchField, { label: 'Search orders', hint: '⌘K' })
      expect([s.q('input').getAttribute('aria-label'), s.q('kbd').textContent]).toEqual(['Search orders', '⌘K'])
    })
  })

  describe(`<Checkbox> and <RadioGroup> (.${surface})`, () => {
    it('Checkbox: a native checkbox in its label; change emits; indeterminate is the property', async () => {
      const { Checkbox } = await load(`checkbox/checkbox.${surface}`)
      const got: boolean[] = []
      const t = await mount(Checkbox, { label: () => 'Show archived', indeterminate: true, 'on:update:checked': (v: boolean) => got.push(v) })
      const box = t.q('input') as HTMLInputElement
      expect([box.type, box.indeterminate, box.closest('label')!.textContent]).toEqual(['checkbox', true, 'Show archived'])
      box.click()
      expect(got).toEqual([true])
    })
    it('RadioGroup: a fieldset named by its legend, one name, the bound value checked; choosing emits', async () => {
      const { RadioGroup } = await load(`checkbox/checkbox.${surface}`)
      const got: string[] = []
      const options = [
        { value: 'std', label: 'Standard' },
        { value: 'exp', label: 'Express' },
        { value: 'pick', label: 'Pickup', disabled: true },
      ]
      const t = await mount(RadioGroup, { label: () => 'Delivery', options, value: 'exp', 'on:update:value': (v: string) => got.push(v) })
      const radios = t.all('input') as HTMLInputElement[]
      expect([t.q('legend').textContent, new Set(radios.map((r) => r.name)).size, radios.map((r) => r.checked), radios[2].disabled]).toEqual(['Delivery', 1, [false, true, false], true])
      radios[0].click()
      expect(got).toEqual(['std'])
    })
  })
}
