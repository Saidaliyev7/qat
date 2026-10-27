// @vitest-environment happy-dom
// <Link>, <Segmented>, <Toggle> (9b B2), both surfaces: external links, the radio group's keys
// and its one Tab stop, the switch and its label.
import { afterEach, describe, expect, it } from 'vitest'
import { load, mount } from './harness'

afterEach(() => (document.body.innerHTML = ''))
const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))

for (const surface of ['qx', 'tsx']) {
  describe(`<Link> (.${surface})`, () => {
    it('external: a new tab, noopener, and the words for screen readers', async () => {
      const { default: Link } = await load(`link/link.${surface}`)
      const t = await mount(Link, { href: 'https://github.com/x', external: true, children: () => 'GitHub' })
      const a = t.q('a')
      expect([a.getAttribute('target'), a.getAttribute('rel'), a.textContent]).toEqual(['_blank', 'noopener noreferrer', 'GitHub (opens in a new tab)'])
      const u = await mount(Link, { href: '/docs', children: () => 'Docs' })
      expect([u.q('a').getAttribute('target'), u.q('a').textContent]).toEqual([null, 'Docs'])
    })
  })

  describe(`<Segmented> (.${surface})`, () => {
    const options = [
      { value: 'static', label: 'Static' },
      { value: 'server', label: 'Server', disabled: true },
      { value: 'client', label: 'Client' },
    ]
    it('a named radiogroup with one Tab stop; ←/→ choose (skipping a disabled one), Home/End jump', async () => {
      const { default: Segmented } = await load(`segmented/segmented.${surface}`)
      const picks: string[] = []
      const t = await mount(Segmented, { label: 'Target', options, 'on:update:value': (v: string) => picks.push(v) })
      const group = t.q('[role=radiogroup]')
      const checked = () => t.all('[role=radio]').map((b) => `${b.getAttribute('aria-checked')}${b.getAttribute('tabindex')}`)
      expect(group.getAttribute('aria-label')).toBe('Target')
      expect(checked()).toEqual(['true0', 'false-1', 'false-1'])
      key(group, 'ArrowRight')
      expect(checked()).toEqual(['false-1', 'false-1', 'true0'])
      key(group, 'ArrowRight')
      key(group, 'End')
      key(group, 'Home')
      expect(picks).toEqual(['client', 'static', 'client', 'static'])
      expect(document.activeElement).toBe(t.all('[role=radio]')[0])
    })
    it('a click chooses; the bound value follows its prop', async () => {
      const { default: Segmented } = await load(`segmented/segmented.${surface}`)
      const t = await mount(Segmented, { label: 'Target', options, value: 'client' })
      expect(t.all('[role=radio]')[2].getAttribute('aria-checked')).toBe('true')
      ;(t.all('[role=radio]')[0] as HTMLButtonElement).click()
      expect(t.all('[role=radio]')[0].getAttribute('aria-checked')).toBe('true')
    })
  })

  describe(`<Toggle> (.${surface})`, () => {
    it('a switch named by its label; clicking the row switches it and emits the new value', async () => {
      const { default: Toggle } = await load(`toggle/toggle.${surface}`)
      const got: boolean[] = []
      const t = await mount(Toggle, { label: () => 'Email me on failures', checked: false, 'on:update:checked': (v: boolean) => got.push(v) })
      const sw = t.q('[role=switch]') as HTMLButtonElement
      expect(sw.getAttribute('aria-checked')).toBe('false')
      sw.click()
      ;(t.q('.ui-toggle-label') as HTMLElement).click()
      expect([got, sw.getAttribute('aria-checked'), sw.closest('label')?.textContent]).toEqual([[true, false], 'false', 'Email me on failures'])
    })
  })
}
