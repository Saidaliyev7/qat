// @vitest-environment happy-dom
// qat/ui read through, the second half (D349), both surfaces. What reading each component against
// its pattern found: a Select whose options went while its list was open threw; a shortcut was
// taken as typing; a Menu named a list that had no id, and gave its focus to a disabled item; a
// tab value taken away left no tab; a key inside an accordion's panel moved to a header; a
// Disclosure could not be opened from outside; an Inspector whose chosen row was gone had no Tab
// stop; the vault's gate kept the passphrase after it opened; a Field around a control with its
// own id had a label for nothing, and its error described nothing; a Combobox closed over text
// that was no choice kept it, and an emptied one kept its value.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { signal } from '../../qat/src/index'
import { load, mount } from './harness'

afterEach(() => (document.body.innerHTML = ''))
const tick = () => new Promise((r) => setTimeout(r, 0))
const press = (el: Element, k: string, init: KeyboardEventInit = {}) => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init })
  el.dispatchEvent(e)
  return e
}
const type = (el: HTMLInputElement, v: string) => ((el.value = v), el.dispatchEvent(new Event('input', { bubbles: true })))
const couriers = [
  { value: 'azp', label: 'Azərpoçt' },
  { value: 'dhl', label: 'DHL' },
]

for (const surface of ['qx', 'tsx']) {
  describe(`qat/ui read through, the second half (.${surface})`, () => {
    it('Select: options that went while the list was open close it, and nothing is chosen', async () => {
      const { Select } = await load(`select/select.${surface}`)
      const options = signal(couriers)
      const got: string[] = []
      const t = await mount(Select, { label: () => 'Courier', get options() { return options() }, value: 'dhl', 'on:update:value': (v: string) => got.push(v) })
      const b = t.q('[role=combobox]') as HTMLButtonElement
      press(b, 'ArrowDown')
      expect(b.getAttribute('aria-expanded')).toBe('true')
      options.set([])
      expect(() => press(b, 'Enter')).not.toThrow()
      expect([got, b.getAttribute('aria-expanded')]).toEqual([[], 'false'])
    })

    it('a shortcut is not typing: Ctrl+D in an open Select moves nothing and is left to the browser', async () => {
      const { Select } = await load(`select/select.${surface}`)
      const t = await mount(Select, { label: () => 'Courier', options: couriers, value: 'azp' })
      const b = t.q('[role=combobox]') as HTMLButtonElement
      press(b, 'ArrowDown')
      const active = () => document.getElementById(b.getAttribute('aria-activedescendant')!)?.textContent
      const shortcut = press(b, 'd', { ctrlKey: true })
      expect([active(), shortcut.defaultPrevented]).toEqual(['Azərpoçt', false])
      expect([press(b, 'd').defaultPrevented, active()]).toEqual([true, 'DHL'])
    })

    it('Menu: the trigger names the list by its id, and the focus starts on the first item that can be chosen', async () => {
      const { Menu } = await load(`menu/menu.${surface}`)
      const t = await mount(Menu, { label: () => 'Actions', items: [{ label: 'Locked', disabled: true }, { label: 'Edit' }] })
      const trigger = t.q('button') as HTMLButtonElement
      trigger.click()
      const list = document.getElementById(trigger.getAttribute('aria-controls')!)
      expect([list?.getAttribute('role'), document.activeElement?.textContent?.trim()]).toEqual(['menu', 'Edit'])
    })

    it('Tabs: a value taken away from outside keeps the tab there was', async () => {
      const { default: Tabs } = await load(`tabs/tabs.${surface}`)
      const value = signal<string | undefined>('b')
      const items = [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }]
      const t = await mount(Tabs, { label: 'Order', items, get value() { return value() }, children: (id: string) => `panel ${id}` })
      value.set(undefined)
      expect(t.all('[role=tab]').map((x) => x.getAttribute('aria-selected'))).toEqual(['false', 'true'])
    })

    it('Accordion: a key inside a panel is the panel’s', async () => {
      const { Accordion } = await load(`disclosure/disclosure.${surface}`)
      const items = [{ id: 'one', title: 'One' }, { id: 'two', title: 'Two' }]
      const t = await mount(Accordion, { items, open: ['two'], children: () => document.createElement('input') })
      const input = t.q('input') as HTMLInputElement
      input.focus()
      expect([press(input, 'ArrowDown').defaultPrevented, press(input, 'Home').defaultPrevented, document.activeElement === input]).toEqual([false, false, true])
      // (and a header's own keys still move)
      const heads = t.all('.ui-accordion-button')
      heads[0].focus()
      expect([press(heads[0], 'ArrowDown').defaultPrevented, document.activeElement === heads[1]]).toEqual([true, true])
    })

    it('Disclosure: opened and closed from outside, and it says when its button did', async () => {
      const { Disclosure } = await load(`disclosure/disclosure.${surface}`)
      const open = signal(false)
      const got: boolean[] = []
      const t = await mount(Disclosure, { get open() { return open() }, children: () => 'Kept for seven years.', 'on:update:open': (v: boolean) => got.push(v) })
      const body = t.q('.ui-disclosure-body') as HTMLElement
      open.set(true)
      expect(body.hidden).toBe(false)
      ;(t.q('button') as HTMLButtonElement).click()
      expect([body.hidden, got]).toEqual([true, [false]])
    })

    it('Inspector: a chosen row that is no longer there leaves the first row the Tab stop', async () => {
      const { Inspector } = await load(`framework/framework.${surface}`)
      const nodes = [{ id: '1', name: 'Cart', kind: 'component' }, { id: '2', name: 'count', kind: 'state' }]
      const t = await mount(Inspector, { tabs: ['Graph'], nodes, selected: 'gone' })
      expect(t.all('[role=option]').map((x) => x.getAttribute('tabindex'))).toEqual(['0', '-1'])
    })

    it('VaultUnlock: the passphrase is not kept once it opened, and a vault locked again starts from the start', async () => {
      const { VaultUnlock } = await load(`vault/vault.${surface}`)
      const status = signal<'locked' | 'unlocked'>('locked')
      const vault = { status, weak: () => false, passkeys: async () => true, create: vi.fn(), unlock: vi.fn(async () => status.set('unlocked')), recover: vi.fn() }
      const t = await mount(VaultUnlock, { vault, children: 'NOTES' })
      await tick()
      const button = (text: string) => t.all('button').find((b) => b.textContent?.trim() === text) as HTMLButtonElement
      button('Use a passphrase instead').click()
      type(t.q('input[type=password]') as HTMLInputElement, 'correct horse')
      button('Unlock').click()
      await tick()
      expect(vault.unlock).toHaveBeenCalledWith({ passphrase: 'correct horse' })
      status.set('locked')
      expect([t.q('input[type=password]'), !!button('Unlock with a passkey')]).toEqual([null, true])
      button('Use a passphrase instead').click()
      expect((t.q('input[type=password]') as HTMLInputElement).value).toBe('')
    })

    it('Field: a given control with its own id is what the label is for, and the error describes it after what it said of itself', async () => {
      const { Field } = await load(`form/form.${surface}`)
      const error = signal('')
      const of = { field: () => () => {}, get errors() { return { city: error() } }, submitting: false, submit: () => async () => {} }
      const select = Object.assign(document.createElement('select'), { id: 'city' })
      select.setAttribute('aria-describedby', 'own-note')
      const t = await mount(Field, { name: 'city', label: 'City', of, children: () => select })
      expect([t.q('label').getAttribute('for'), select.getAttribute('aria-describedby')]).toEqual(['city', 'own-note'])
      error.set('Choose a city')
      expect([select.getAttribute('aria-describedby'), document.getElementById('city-help')?.textContent]).toEqual(['own-note city-help', 'Choose a city'])
      error.set('')
      expect(select.getAttribute('aria-describedby')).toBe('own-note')
    })

    it('Combobox: closed over text that is no choice, the field shows the chosen one again; emptied, it gives the value up', async () => {
      const { Combobox } = await load(`combobox/combobox.${surface}`)
      const got: (string | undefined)[] = []
      const t = await mount(Combobox, { label: () => 'Courier', options: couriers, value: 'dhl', 'on:update:value': (v: string | undefined) => got.push(v) })
      const input = t.q('input') as HTMLInputElement
      type(input, 'zzz')
      press(input, 'Tab')
      expect([input.value, got]).toEqual(['DHL', []])
      type(input, '')
      press(input, 'Tab')
      expect([input.value, got]).toEqual(['', [undefined]])
      // (many: what was typed to search goes)
      const many = await mount(Combobox, { label: () => 'Couriers', options: couriers, multiple: true })
      const field = many.q('input') as HTMLInputElement
      type(field, 'dh')
      press(field, 'Tab')
      expect(field.value).toBe('')
    })
  })
}
