// @vitest-environment happy-dom
// <CommandPalette> (9b B2 wave 2), both surfaces: a modal named dialog, the field a combobox whose
// list follows aria-activedescendant; filtering by label and keywords with the match marked; ↓/↑
// skip the disabled, Enter runs and closes, Esc closes and gives focus back; Ctrl+K and ⌘K toggle it.
import { afterEach, describe, expect, it } from 'vitest'
import { load, mount } from './harness'

afterEach(() => (document.body.innerHTML = ''))
const key = (el: EventTarget, k: string, o: KeyboardEventInit = {}) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o }))
const type = (i: HTMLInputElement, v: string) => ((i.value = v), i.dispatchEvent(new Event('input', { bubbles: true })))

for (const surface of ['qx', 'tsx']) {
  describe(`<CommandPalette> (.${surface})`, () => {
    const make = (ran: string[]) => [
      { id: 'orders', label: 'Open orders', group: 'Recent', hint: 'G O', run: () => ran.push('orders') },
      { id: 'new', label: 'New order', group: 'Recent', hint: 'N', run: () => ran.push('new') },
      { id: 'numbering', label: 'Order numbering', group: 'Settings', keywords: 'invoice prefix', run: () => ran.push('numbering') },
      { id: 'off', label: 'Archived orders', group: 'Settings', disabled: true, run: () => ran.push('off') },
      { id: 'team', label: 'Team', group: 'Settings', run: () => ran.push('team') },
    ]
    it('opens as a named dialog with the field focused; groups, shortcuts; the first command active', async () => {
      const { default: CommandPalette } = await load(`command/command.${surface}`)
      const before = document.createElement('button')
      document.body.append(before)
      before.focus()
      const t = await mount(CommandPalette, { commands: make([]), open: true })
      const input = t.q('input') as HTMLInputElement
      const active = () => document.getElementById(input.getAttribute('aria-activedescendant')!)?.textContent
      expect([t.q('dialog').getAttribute('aria-label'), document.activeElement, input.getAttribute('role'), t.all('.ui-menu-group').map((g) => g.textContent), t.all('[role=option] kbd').map((k) => k.textContent), active()]).toEqual(['Command palette', input, 'combobox', ['Recent', 'Settings'], ['G O', 'N'], 'Open ordersG O'])
      key(input, 'Escape')
      expect([t.q('dialog'), document.activeElement]).toEqual([null, before])
    })
    it('typing filters by label and keywords, the match marked; ↓ skips the disabled; Enter runs it and closes', async () => {
      const { default: CommandPalette } = await load(`command/command.${surface}`)
      const ran: string[] = []
      const open: boolean[] = []
      const t = await mount(CommandPalette, { commands: make(ran), open: true, 'on:update:open': (v: boolean) => open.push(v) })
      const input = t.q('input') as HTMLInputElement
      type(input, 'ord')
      expect([t.all('[role=option]').map((o) => o.textContent), t.all('.ui-match').map((m) => m.textContent)]).toEqual([['Open ordersG O', 'New orderN', 'Order numbering', 'Archived orders'], ['ord', 'ord', 'Ord', 'ord']])
      type(input, 'prefix')
      expect(t.all('[role=option]').map((o) => o.textContent)).toEqual(['Order numbering'])
      type(input, 'e') // (all five; Archived orders is disabled)
      key(input, 'ArrowDown')
      key(input, 'ArrowDown')
      key(input, 'ArrowDown')
      expect(document.getElementById(input.getAttribute('aria-activedescendant')!)?.textContent).toBe('Team')
      key(input, 'Enter')
      expect([ran, t.q('dialog'), open]).toEqual([['team'], null, [false]])
    })
    it('nothing matches: says so; Ctrl+K and ⌘K open and close it from anywhere; hotkey={false} leaves them alone', async () => {
      const { default: CommandPalette } = await load(`command/command.${surface}`)
      const t = await mount(CommandPalette, { commands: make([]) })
      expect(t.q('dialog')).toBe(null)
      key(document.body, 'k', { ctrlKey: true })
      expect(!!t.q('dialog')).toBe(true)
      type(t.q('input') as HTMLInputElement, 'zzz')
      expect(t.q('.ui-option-note').textContent).toBe('No command matches')
      key(document.body, 'K', { metaKey: true })
      expect(t.q('dialog')).toBe(null)
      const off = await mount(CommandPalette, { commands: make([]), hotkey: false })
      key(document.body, 'k', { ctrlKey: true })
      expect([off.q('dialog'), !!t.q('dialog')]).toEqual([null, true])
    })
    it('filter: the app’s own search decides what shows (ranked, from an index loaded later)', async () => {
      const { default: CommandPalette } = await load(`command/command.${surface}`)
      const ran: string[] = []
      const index = [{ id: '/load', label: 'Loading data', group: 'Write', run: () => ran.push('/load') }, { id: '/state', label: 'State', group: 'Write', run: () => ran.push('/state') }]
      const t = await mount(CommandPalette, { open: true, filter: (q: string) => (q ? index.filter((c) => c.label.toLowerCase().includes(q)).reverse() : []), empty: 'Type to search' })
      const input = t.q('input') as HTMLInputElement
      expect(t.q('.ui-option-note').textContent).toBe('Type to search')
      type(input, 'a')
      expect(t.all('[role=option]').map((o) => o.textContent)).toEqual(['State', 'Loading data'])
      key(input, 'Enter')
      expect(ran).toEqual(['/state'])
    })
  })
}
