// @vitest-environment happy-dom
// <ChipsInput> (9b B2), both surfaces: Enter and a comma add, a pasted list adds each (new ones
// only), Backspace in the empty input removes the last, a refused value says why, max, the
// remove buttons; every change said in the status.
import { afterEach, describe, expect, it } from 'vitest'
import { load, mount } from './harness'

afterEach(() => (document.body.innerHTML = ''))
const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))
const type = (i: HTMLInputElement, v: string) => ((i.value = v), i.dispatchEvent(new Event('input', { bubbles: true })))

for (const surface of ['qx', 'tsx']) {
  describe(`<ChipsInput> (.${surface})`, () => {
    it('Enter and a comma add; a paste adds each new one; Backspace removes the last; the status says each change', async () => {
      const { default: ChipsInput } = await load(`chips/chips.${surface}`)
      const got: string[][] = []
      const t = await mount(ChipsInput, { label: () => 'Recipients', placeholder: 'Add a recipient', values: ['leyla@example.az'], 'on:update:values': (v: string[]) => got.push(v) })
      const input = t.q('input') as HTMLInputElement
      const chips = () => t.all('.ui-chips-item').map((c) => c.textContent)
      expect([chips(), input.placeholder, t.q('label').getAttribute('for') === input.id]).toEqual([['leyla@example.az'], '', true])
      type(input, 'resad@example.az')
      key(input, 'Enter')
      type(input, 'nigar@example.az, leyla@example.az,orxan@example.az')
      expect([chips(), input.value, t.q('[role=status]').textContent]).toEqual([['leyla@example.az', 'resad@example.az', 'nigar@example.az', 'orxan@example.az'], '', 'nigar@example.az, orxan@example.az added'])
      key(input, 'Backspace')
      expect([chips().length, t.q('[role=status]').textContent, got.length]).toEqual([3, 'orxan@example.az removed', 3])
      ;(t.q('[aria-label="Remove leyla@example.az"]') as HTMLButtonElement).click()
      expect([got.at(-1), document.activeElement]).toEqual([['resad@example.az', 'nigar@example.az'], input])
    })
    it('a refused value stays in the input with the reason; max', async () => {
      const { default: ChipsInput } = await load(`chips/chips.${surface}`)
      const t = await mount(ChipsInput, { label: () => 'Recipients', max: 2, validate: (v: string) => v.includes('@') || 'Not an email address' })
      const input = t.q('input') as HTMLInputElement
      type(input, 'leyla')
      key(input, 'Enter')
      expect([input.value, input.getAttribute('aria-invalid'), document.getElementById(input.getAttribute('aria-describedby')!)?.textContent]).toEqual(['leyla', 'true', 'Not an email address'])
      type(input, 'a@x.az, b@x.az, c@x.az')
      expect([t.all('.ui-chips-item').length, t.q('.ui-field-error').textContent]).toEqual([2, 'At most 2'])
    })
  })
}
