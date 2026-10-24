// @vitest-environment happy-dom
// <Button> (9b B2), both surfaces: variants and sizes, icon only, loading holds clicks back and
// keeps the button focusable, disabled.
import { afterEach, describe, expect, it } from 'vitest'
import { load, mount } from './harness'

afterEach(() => (document.body.innerHTML = ''))

for (const surface of ['qx', 'tsx'])
  describe(`<Button> (.${surface})`, () => {
    const Button = async () => (await load(`button/button.${surface}`)).default
    it('a <button type="button"> with its variant and size; children are the label', async () => {
      const t = await mount(await Button(), { variant: 'primary', size: 'lg', children: () => 'Save order' })
      const b = t.q('button')
      expect([b.getAttribute('type'), b.className, b.textContent]).toEqual(['button', 'ui-button ui-button-primary ui-size-lg', 'Save order'])
    })
    it('icon only: named by `label`', async () => {
      const t = await mount(await Button(), { label: 'More actions', icon: () => document.createElement('i') })
      expect([t.q('button').getAttribute('aria-label'), t.q('button').classList.contains('ui-icon-only')]).toEqual(['More actions', true])
    })
    it('forwards its handlers; loading holds clicks back, shows the spinner and stays focusable', async () => {
      let clicks = 0
      const t = await mount(await Button(), { 'on:click': () => clicks++, children: () => 'Pay' })
      t.q('button').click()
      expect(clicks).toBe(1)
      const u = await mount(await Button(), { loading: true, 'on:click': () => clicks++, children: () => 'Pay' })
      const b = u.all('button')[0] as HTMLButtonElement
      b.click()
      expect([clicks, b.getAttribute('aria-busy'), b.getAttribute('aria-disabled'), b.disabled, !!b.querySelector('.ui-spinner')]).toEqual([1, 'true', 'true', false, true])
    })
    it('disabled is the native disabled', async () => {
      const t = await mount(await Button(), { disabled: true, children: () => 'Save' })
      expect((t.q('button') as HTMLButtonElement).disabled).toBe(true)
    })
  })
