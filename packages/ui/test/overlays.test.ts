// @vitest-environment happy-dom
// <Tooltip>, toast() and <Toaster> (9b B2), both surfaces: the tooltip describes its trigger
// before it shows, shows after 400 ms on hover or focus, Esc hides it; toasts stack to three,
// go after 5 s, pause while hovered, a pending one waits, an error is an alert.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { load, mount } from './harness'

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  document.body.innerHTML = ''
  vi.useRealTimers()
})
const ev = (el: Element, type: string) => el.dispatchEvent(new Event(type, { bubbles: true }))

for (const surface of ['qx', 'tsx']) {
  describe(`<Tooltip> (.${surface})`, () => {
    it('the trigger is described by it from the start; it shows 400 ms after hover or focus, hides on leave or Esc', async () => {
      const { default: Tooltip } = await load(`tooltip/tooltip.${surface}`)
      const t = await mount(Tooltip, { text: 'Copy order number', children: () => Object.assign(document.createElement('button'), { ariaLabel: 'Copy' }) })
      const b = t.q('button')
      const tip = t.q('[role=tooltip]')
      expect([b.getAttribute('aria-describedby'), tip.textContent, tip.hasAttribute('data-open')]).toEqual([tip.id, 'Copy order number', false])
      ev(b, 'pointerenter')
      vi.advanceTimersByTime(399)
      expect(tip.hasAttribute('data-open')).toBe(false)
      vi.advanceTimersByTime(1)
      expect(tip.hasAttribute('data-open')).toBe(true)
      b.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
      expect(tip.hasAttribute('data-open')).toBe(false)
      ev(b, 'focusin')
      vi.advanceTimersByTime(400)
      expect(tip.hasAttribute('data-open')).toBe(true)
      ev(b, 'focusout')
      expect(tip.hasAttribute('data-open')).toBe(false)
    })
  })

  describe(`toast() and <Toaster> (.${surface})`, () => {
    it('a polite region; the last three show; an error is an alert; a toast goes after 5 s', async () => {
      const { toast, Toaster } = await load(`toast/toast.${surface}`)
      const t = await mount(Toaster, {})
      for (const n of [1, 2, 3, 4]) toast({ title: `Order ${n} saved`, kind: 'success' })
      toast({ title: "Couldn't refund", kind: 'error' })
      const shown = () => t.all('.ui-toast-title').map((x) => x.textContent)
      expect([t.q('.ui-toast-list').getAttribute('aria-live'), shown(), t.all('.ui-toast').map((x) => x.getAttribute('role'))]).toEqual(['polite', ['Order 3 saved', 'Order 4 saved', "Couldn't refund"], ['status', 'status', 'alert']])
      vi.advanceTimersByTime(5000)
      expect(shown().filter((x) => x === "Couldn't refund")).toEqual([])
      // (the two pushed out do not come back once the three have gone)
      expect(shown()).toEqual([])
      // (one that waits for its update stays, pushed out or not, and shows what it is updated to)
      const job = toast({ title: 'Exporting', kind: 'pending' })
      for (const n of [5, 6, 7]) toast({ title: `Order ${n} saved` })
      vi.advanceTimersByTime(5000)
      expect(shown()).toEqual(['Exporting'])
      job.update({ title: 'Exported', kind: 'success' })
      expect(shown()).toEqual(['Exported'])
    })
    it('hover pauses it; a pending one waits until it is updated; the action runs and dismisses', async () => {
      const { toast, Toaster } = await load(`toast/toast.${surface}`)
      const t = await mount(Toaster, {})
      let ran = 0
      toast({ title: 'Order saved', action: { label: 'Undo', run: () => ran++ } })
      const job = toast({ title: 'Exporting', kind: 'pending' })
      const card = t.all('.ui-toast')[0]
      ev(card, 'pointerenter')
      vi.advanceTimersByTime(10_000)
      expect(t.all('.ui-toast').length).toBe(2)
      ;(t.q('.ui-toast-action') as HTMLButtonElement).click()
      expect([ran, t.all('.ui-toast-title').map((x) => x.textContent)]).toEqual([1, ['Exporting']])
      vi.advanceTimersByTime(60_000)
      expect(t.all('.ui-toast').length).toBe(1)
      job.update({ title: 'Export ready', kind: 'success' })
      expect(t.q('.ui-toast-title').textContent).toBe('Export ready')
      vi.advanceTimersByTime(5000)
      expect(t.all('.ui-toast').length).toBe(0)
    })
    it('its time runs when neither hovered nor focused: the pointer leaving a focused toast does not start it (D367)', async () => {
      const { toast, Toaster } = await load(`toast/toast.${surface}`)
      const t = await mount(Toaster, {})
      toast({ title: 'Refund sent' })
      const shown = () => t.all('.ui-toast-title').filter((x) => x.textContent === 'Refund sent').length
      const card = t.all('.ui-toast').at(-1)!
      const dismiss = card.querySelector('.ui-toast-dismiss')!
      vi.advanceTimersByTime(1000)
      ev(card, 'pointerenter')
      ev(dismiss, 'focusin')
      ev(card, 'pointerleave')
      vi.advanceTimersByTime(10_000)
      expect(shown()).toBe(1)
      // (and focus leaving one still hovered)
      ev(card, 'pointerenter')
      ev(dismiss, 'focusout')
      vi.advanceTimersByTime(10_000)
      expect(shown()).toBe(1)
      // (what had passed is taken off once, D348: 4 s are left)
      ev(card, 'pointerleave')
      vi.advanceTimersByTime(3999)
      expect(shown()).toBe(1)
      vi.advanceTimersByTime(1)
      expect(shown()).toBe(0)
    })
  })
}
