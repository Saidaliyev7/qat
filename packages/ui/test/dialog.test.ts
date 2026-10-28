// @vitest-environment happy-dom
// <Dialog> and <Confirm> (9b B2), both surfaces: a modal <dialog> named by its title; Esc and a
// pointerdown outside close it (on:escape, on:outside), the close button too; focus returns;
// a confirm's safe button has the focus; and opening and closing it 100 times leaves the page's
// listeners as they were (the resource-growth check, B3 acceptance item 2).
import { afterEach, describe, expect, it } from 'vitest'
import { signal } from '../../qat/src/index'
import { load, mount } from './harness'

afterEach(() => (document.body.innerHTML = ''))
const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))
const down = (el: EventTarget) => el.dispatchEvent(new Event('pointerdown', { bubbles: true }))

/** the listeners on document and window now, counted as they are added and removed */
function listeners() {
  const live = new Set<string>()
  const ids = new WeakMap<object, number>()
  let n = 0
  const id = (who: string, type: string, fn: object, o: unknown) =>
    `${who}|${type}|${typeof o === 'boolean' ? o : !!(o as any)?.capture}|${ids.get(fn) ?? (ids.set(fn, ++n), n)}`
  const undo: (() => void)[] = []
  for (const [who, target] of [['document', document], ['window', window]] as const) {
    // (on the objects themselves: happy-dom's classes define these below EventTarget.prototype)
    const add = target.addEventListener
    const remove = target.removeEventListener
    target.addEventListener = function (type: string, fn: any, o?: any) {
      live.add(id(who, type, fn, o))
      return add.call(this, type, fn, o)
    }
    target.removeEventListener = function (type: string, fn: any, o?: any) {
      live.delete(id(who, type, fn, o))
      return remove.call(this, type, fn, o)
    }
    undo.push(() => {
      delete (target as any).addEventListener
      delete (target as any).removeEventListener
    })
  }
  return { count: () => live.size, restore: () => undo.forEach((f) => f()) }
}

for (const surface of ['qx', 'tsx'])
  describe(`<Dialog> and <Confirm> (.${surface})`, () => {
    const open = async (extra: Record<string, unknown> = {}) => {
      const { Dialog } = await load(`dialog/dialog.${surface}`)
      const shown = signal(false)
      const closed: string[] = []
      const t = await mount(Dialog, {
        get open() {
          return shown()
        },
        'on:update:open': (v: boolean) => shown.set(v),
        'on:close': () => closed.push('close'),
        title: () => 'Edit delivery window',
        children: () => Object.assign(document.createElement('input'), { ariaLabel: 'Window' }),
        ...extra,
      })
      return { t, shown, closed }
    }
    it('a modal dialog named by its title; the close button closes it and emits', async () => {
      const opener = document.body.appendChild(document.createElement('button'))
      opener.focus()
      const { t, shown, closed } = await open()
      expect(t.q('dialog')).toBe(null)
      shown.set(true)
      const d = t.q('dialog')
      expect([d.getAttribute('aria-modal'), document.getElementById(d.getAttribute('aria-labelledby')!)!.textContent]).toEqual(['true', 'Edit delivery window'])
      ;(t.q('[aria-label=Close]') as HTMLButtonElement).click()
      expect([t.q('dialog'), closed, shown(), document.activeElement === opener]).toEqual([null, ['close'], false, true])
    })
    it('its actions: what `slot="actions"` gives (slots.actions), in the footer', async () => {
      const { t, shown } = await open({ slots: { actions: () => Object.assign(document.createElement('button'), { textContent: 'Save window' }) } })
      shown.set(true)
      expect(t.q('.ui-dialog-actions')?.textContent).toBe('Save window')
    })
    it('Esc closes it; a pointerdown inside does not, one outside does', async () => {
      const { t, shown } = await open()
      shown.set(true)
      key(t.q('input'), 'Escape')
      expect(t.q('dialog')).toBe(null)
      shown.set(true)
      down(t.q('input'))
      expect(!!t.q('dialog')).toBe(true)
      down(t.q('dialog')) // (the backdrop: outside the panel)
      expect(t.q('dialog')).toBe(null)
    })
    it('dismissible={false}: neither Esc nor outside closes it, and there is no close button', async () => {
      const { t, shown } = await open({ dismissible: false })
      shown.set(true)
      key(t.q('input'), 'Escape')
      down(document.body)
      expect([!!t.q('dialog'), t.q('[aria-label=Close]')]).toEqual([true, null])
    })
    it('Confirm: an alertdialog; the safe button has autofocus; each answer emits', async () => {
      const { Confirm } = await load(`dialog/dialog.${surface}`)
      const shown = signal(true)
      const got: string[] = []
      const t = await mount(Confirm, {
        get open() {
          return shown()
        },
        title: () => 'Cancel order 10482?',
        confirm: 'Cancel order',
        cancel: 'Keep order',
        danger: true,
        'on:confirm': () => got.push('yes'),
        'on:cancel': () => got.push('no'),
        'on:update:open': (v: boolean) => shown.set(v),
        children: () => 'This cannot be undone.',
      })
      const [keep, cancel] = t.all('.ui-dialog-buttons button') as HTMLButtonElement[]
      expect([t.q('dialog').getAttribute('role'), keep.textContent, keep.hasAttribute('autofocus'), cancel.className, cancel.hasAttribute('autofocus')]).toEqual(['alertdialog', 'Keep order', true, 'ui-button ui-size-md ui-button-danger', false])
      cancel.click()
      shown.set(true)
      ;(t.all('.ui-dialog-buttons button')[0] as HTMLButtonElement).click()
      expect(got).toEqual(['yes', 'no'])
    })
    it('opened and closed 100 times (Esc, outside, the close button): the page’s listeners stay as they were', async () => {
      const { t, shown } = await open()
      // (a first cycle: the delegated document listeners for click and keydown are added once, for good)
      shown.set(true)
      ;(t.q('[aria-label=Close]') as HTMLButtonElement).click()
      const l = listeners()
      try {
        const before = l.count()
        for (let i = 0; i < 100; i++) {
          shown.set(true)
          expect(!!t.q('dialog')).toBe(true)
          // (open: one more — the outside listener on document; the check counts what it should)
          expect(l.count()).toBe(before + 1)
          if (i % 3 === 0) key(t.q('input'), 'Escape')
          else if (i % 3 === 1) down(document.body)
          else (t.q('[aria-label=Close]') as HTMLButtonElement).click()
          expect(t.q('dialog')).toBe(null)
        }
        expect(l.count()).toBe(before)
      } finally {
        l.restore()
      }
    })
  })
