// @vitest-environment happy-dom
// <Select> and <Combobox> (9b B2), both surfaces: the combobox pattern (aria-expanded,
// aria-controls, aria-activedescendant), keys, groups, filtering with the match marked, empty and
// "create" rows, multiple with chips and "+N", Esc (on:escape) and outside (on:outside) close.
import { afterEach, describe, expect, it } from 'vitest'
import { load, mount } from './harness'

afterEach(() => (document.body.innerHTML = ''))
const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))
const options = [
  { value: 'azp', label: 'Azərpoçt', group: 'Baku' },
  { value: 'aze', label: 'AzərExpress', group: 'Baku' },
  { value: 'boy', label: 'Boyuk Kargo', group: 'Baku', disabled: true },
  { value: 'dhl', label: 'DHL', group: 'International' },
]

for (const surface of ['qx', 'tsx']) {
  describe(`<Select> (.${surface})`, () => {
    it('a labelled combobox button; ↓ opens on the chosen one, ↓/↑ move (skipping the disabled), Enter picks', async () => {
      const { Select } = await load(`select/select.${surface}`)
      const got: string[] = []
      const t = await mount(Select, { label: () => 'Courier', placeholder: 'Choose', options, value: 'aze', 'on:update:value': (v: string) => got.push(v) })
      const b = t.q('[role=combobox]') as HTMLButtonElement
      expect([b.textContent, t.q('label').getAttribute('for') === b.id, b.getAttribute('aria-haspopup')]).toEqual(['AzərExpress', true, 'listbox'])
      key(b, 'ArrowDown')
      const active = () => document.getElementById(b.getAttribute('aria-activedescendant')!)?.textContent
      expect([b.getAttribute('aria-expanded'), active(), t.all('.ui-menu-group').map((g) => g.textContent)]).toEqual(['true', 'AzərExpress', ['Baku', 'International']])
      key(b, 'ArrowDown')
      expect(active()).toBe('DHL')
      key(b, 'Enter')
      expect([got, b.textContent, b.getAttribute('aria-expanded'), t.q('[role=listbox]')]).toEqual([['dhl'], 'DHL', 'false', null])
    })
    it('the placeholder when nothing is chosen; typing jumps; Esc and a pointerdown outside close', async () => {
      const { Select } = await load(`select/select.${surface}`)
      const t = await mount(Select, { label: () => 'Courier', placeholder: 'Choose a courier', options })
      const b = t.q('[role=combobox]') as HTMLButtonElement
      expect([b.textContent, !!t.q('.ui-placeholder')]).toEqual(['Choose a courier', true])
      b.click()
      key(b, 'd')
      expect(document.getElementById(b.getAttribute('aria-activedescendant')!)!.textContent).toBe('DHL')
      key(b, 'Escape')
      expect(t.q('[role=listbox]')).toBe(null)
      b.click()
      b.dispatchEvent(new Event('pointerdown', { bubbles: true })) // (the trigger itself: not outside)
      expect(!!t.q('[role=listbox]')).toBe(true)
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
      expect(t.q('[role=listbox]')).toBe(null)
    })
  })

  describe(`<Combobox> (.${surface})`, () => {
    const type = (i: HTMLInputElement, v: string) => ((i.value = v), i.dispatchEvent(new Event('input', { bubbles: true })))
    it('typing filters and marks the match; Enter picks the active one; the input shows its label', async () => {
      const { Combobox } = await load(`combobox/combobox.${surface}`)
      const got: string[] = []
      const t = await mount(Combobox, { label: () => 'Courier', options, 'on:update:value': (v: string) => got.push(v) })
      const i = t.q('input') as HTMLInputElement
      expect([i.getAttribute('role'), i.getAttribute('aria-autocomplete')]).toEqual(['combobox', 'list'])
      type(i, 'Az')
      expect([t.all('[role=option]').map((o) => o.textContent), t.all('.ui-match').map((m) => m.textContent)]).toEqual([['Azərpoçt', 'AzərExpress'], ['Az', 'Az']])
      key(i, 'ArrowDown')
      key(i, 'Enter')
      expect([got, i.value, t.q('[role=listbox]')]).toEqual([['aze'], 'AzərExpress', null])
    })
    it('no match: the empty row; creatable: a "create" row that emits create', async () => {
      const { Combobox } = await load(`combobox/combobox.${surface}`)
      const made: string[] = []
      const t = await mount(Combobox, { label: () => 'Courier', options, empty: 'No courier', 'on:create': (v: string) => made.push(v) })
      type(t.q('input') as HTMLInputElement, 'zz')
      expect(t.q('.ui-option-note').textContent).toBe('No courier')
      const u = await mount(Combobox, { label: () => 'Courier', options, creatable: true, 'on:create': (v: string) => made.push(v) })
      const i = u.all('input')[0] as HTMLInputElement
      type(i, 'Kuryer')
      expect(u.q('.ui-option-create').textContent!.trim()).toBe('Create "Kuryer"')
      key(i, 'Enter')
      expect(made).toEqual(['Kuryer'])
    })
    it('multiple: chips, "+N" past maxChips, picking toggles and stays open, Backspace removes the last', async () => {
      const { Combobox } = await load(`combobox/combobox.${surface}`)
      const got: string[][] = []
      const t = await mount(Combobox, { label: () => 'Tags', multiple: true, maxChips: 1, options, values: ['azp', 'dhl'], 'on:update:values': (v: string[]) => got.push(v) })
      expect([t.all('.ui-chip').map((c) => c.textContent!.trim()), t.q('.ui-chip-more').textContent]).toEqual([['Azərpoçt'], '+1'])
      const i = t.q('input') as HTMLInputElement
      key(i, 'ArrowDown')
      expect(t.q('[role=listbox]').getAttribute('aria-multiselectable')).toBe('true')
      ;(t.all('[role=option]')[1] as HTMLElement).click()
      expect([got.at(-1), !!t.q('[role=listbox]')]).toEqual([['azp', 'dhl', 'aze'], true])
      key(i, 'Backspace')
      ;(t.q('[aria-label="Remove Azərpoçt"]') as HTMLButtonElement).click()
      expect(got.slice(-2)).toEqual([['azp', 'dhl'], ['dhl']])
    })
    it('Esc closes the list first and stops there (a dialog around it stays open)', async () => {
      const { Combobox } = await load(`combobox/combobox.${surface}`)
      const t = await mount(Combobox, { label: () => 'Courier', options })
      let reached = false
      t.host.addEventListener('keydown', () => (reached = true))
      const i = t.q('input') as HTMLInputElement
      key(i, 'ArrowDown')
      reached = false
      key(i, 'Escape')
      expect([t.q('[role=listbox]'), reached]).toEqual([null, false])
      // (closed, Esc goes on to whatever is around it)
      key(i, 'Escape')
      expect(reached).toBe(true)
    })
  })
}
