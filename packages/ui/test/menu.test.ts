// @vitest-environment happy-dom
// <Menu> and <ContextMenu> (9b B2), both surfaces: the menu button pattern (aria-haspopup,
// aria-expanded), the keys (↑/↓, Home/End, typeahead, Enter, Esc returns focus, Tab closes),
// checkable and disabled items, a submenu (→ opens, ← closes), outside closes, the context menu.
import { afterEach, describe, expect, it } from 'vitest'
import { load, mount } from './harness'

afterEach(() => (document.body.innerHTML = ''))
const key = (k: string, init: KeyboardEventInit = {}) => document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }))
const focused = () => document.activeElement?.textContent?.trim()

for (const surface of ['qx', 'tsx'])
  describe(`<Menu> (.${surface})`, () => {
    const setup = async () => {
      const { Menu } = await load(`menu/menu.${surface}`)
      const log: string[] = []
      const items = [
        { group: 'Order 10482' },
        { label: 'Edit', shortcut: 'E', onSelect: () => log.push('edit') },
        { label: 'Duplicate', onSelect: () => log.push('dup') },
        { label: 'Move to', items: [{ label: 'Archive', onSelect: () => log.push('archive') }, { label: 'Trash', onSelect: () => log.push('trash') }] },
        'separator',
        { label: 'Show archived', checked: true, onSelect: () => log.push('archived') },
        { label: 'Locked', disabled: true },
        { label: 'Cancel order', danger: true, onSelect: () => log.push('cancel') },
      ]
      const t = await mount(Menu, { label: () => 'Actions', items })
      const trigger = t.q('button') as HTMLButtonElement
      return { t, trigger, log }
    }
    it('the trigger is a menu button; opening focuses the first item; ↓/↑ move, skip the disabled, wrap; Home/End', async () => {
      const { t, trigger } = await setup()
      expect([trigger.getAttribute('aria-haspopup'), trigger.getAttribute('aria-expanded')]).toEqual(['menu', 'false'])
      trigger.focus()
      key('ArrowDown')
      expect([trigger.getAttribute('aria-expanded'), !!t.q('[role=menu]'), focused()]).toEqual(['true', true, 'EditE'])
      key('ArrowDown')
      key('ArrowDown')
      expect(focused()).toBe('Move to')
      key('End')
      expect(focused()).toBe('Cancel order')
      key('ArrowUp')
      expect(focused()).toBe('Show archived') // (Locked is disabled: skipped)
      key('ArrowDown')
      key('ArrowDown')
      expect(focused()).toBe('EditE')
      key('Home')
      expect(t.all('[role=menuitem], [role=menuitemcheckbox]').map((x) => x.getAttribute('role'))).toContain('menuitemcheckbox')
    })
    it('Enter picks and closes, focus back on the trigger; typing jumps', async () => {
      const { t, trigger, log } = await setup()
      trigger.focus()
      trigger.click()
      key('c')
      expect(focused()).toBe('Cancel order')
      key('Enter')
      expect([log, t.q('[role=menu]'), document.activeElement === trigger]).toEqual([['cancel'], null, true])
    })
    it('Esc closes and returns focus; Tab closes; a pointerdown outside closes', async () => {
      const { t, trigger } = await setup()
      trigger.focus()
      trigger.click()
      key('Escape')
      expect([t.q('[role=menu]'), document.activeElement === trigger, trigger.getAttribute('aria-expanded')]).toEqual([null, true, 'false'])
      trigger.click()
      key('Tab')
      expect(t.q('[role=menu]')).toBe(null)
      trigger.click()
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
      expect(t.q('[role=menu]')).toBe(null)
    })
    it('a submenu: → opens it and focuses its first item, ← closes it back to its item; picking in it closes all', async () => {
      const { t, trigger, log } = await setup()
      trigger.focus()
      trigger.click()
      key('ArrowDown')
      key('ArrowDown')
      key('ArrowRight')
      const move = t.all('[role=menuitem]').find((x) => x.textContent!.startsWith('Move to'))!
      expect([move.getAttribute('aria-expanded'), t.all('[role=menu]').length, focused()]).toEqual(['true', 2, 'Archive'])
      key('ArrowLeft')
      expect([t.all('[role=menu]').length, document.activeElement === move]).toEqual([1, true])
      key('Enter')
      key('ArrowDown')
      key('Enter')
      expect([log, t.q('[role=menu]'), document.activeElement === trigger]).toEqual([['trash'], null, true])
    })
    it('a click on an item picks it; a disabled item does nothing', async () => {
      const { t, trigger, log } = await setup()
      trigger.click()
      const locked = t.all('[role=menuitem]').find((x) => x.textContent === 'Locked') as HTMLElement
      locked.click()
      ;(t.all('[role=menuitem]').find((x) => x.textContent!.startsWith('Duplicate')) as HTMLElement).click()
      expect([locked.getAttribute('aria-disabled'), log]).toEqual(['true', ['dup']])
    })
  })

for (const surface of ['qx', 'tsx'])
  describe(`<ContextMenu> (.${surface})`, () => {
    it('opens at the pointer on contextmenu (the browser’s menu prevented); Shift+F10 opens it too', async () => {
      const { ContextMenu } = await load(`menu/menu.${surface}`)
      const t = await mount(ContextMenu, { label: 'Row actions', items: [{ label: 'Open' }], children: () => Object.assign(document.createElement('p'), { textContent: 'row', tabIndex: 0 }) })
      const area = t.q('.ui-context-area')
      const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 40, clientY: 50 })
      area.dispatchEvent(ev)
      expect([ev.defaultPrevented, t.q('[role=menu]')?.getAttribute('aria-label'), focused()]).toEqual([true, 'Row actions', 'Open'])
      key('Escape')
      expect(t.q('[role=menu]')).toBe(null)
      ;(t.q('p') as HTMLElement).focus()
      key('F10', { shiftKey: true })
      expect(!!t.q('[role=menu]')).toBe(true)
    })
  })

for (const surface of ['qx', 'tsx'])
  describe(`props written as literals (.${surface})`, () => {
    it('items that are a fresh array at each read (a literal prop): → still opens the submenu, Enter still picks', async () => {
      const { Menu } = await load(`menu/menu.${surface}`)
      const log: string[] = []
      const t = await mount(Menu, {
        label: () => 'Actions',
        get items() {
          return [{ label: 'Move to', items: [{ label: 'Archive', onSelect: () => log.push('archive') }] }, { label: 'Edit', onSelect: () => log.push('edit') }]
        },
      })
      ;(t.q('button') as HTMLButtonElement).click()
      key('ArrowRight')
      expect(focused()).toBe('Archive')
      key('Enter')
      expect(log).toEqual(['archive'])
    })
    it('a segmented control’s options as a fresh array: a click chooses', async () => {
      const { default: Segmented } = await load(`segmented/segmented.${surface}`)
      const t = await mount(Segmented, {
        label: 'Target',
        get options() {
          return [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }]
        },
      })
      ;(t.all('[role=radio]')[1] as HTMLButtonElement).click()
      expect(t.all('[role=radio]')[1].getAttribute('aria-checked')).toBe('true')
    })
  })
