// @vitest-environment happy-dom
// qat/ui wave 3 (9b B2), both surfaces: keys, pagination (the window of pages, aria-current),
// breadcrumb (the current page, the middle collapsed into a menu), the OTP field (advance, back,
// paste, complete), the colour field (hex in, presets), the sliders (WAI-APG keys, a range that
// never crosses, a rating in halves).
import { afterEach, describe, expect, it } from 'vitest'
import { load, mount } from './harness'

afterEach(() => (document.body.innerHTML = ''))
const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))
const input = (i: HTMLInputElement, v: string) => ((i.value = v), i.dispatchEvent(new Event('input', { bubbles: true })))
const change = (i: HTMLInputElement, v: string) => ((i.value = v), i.dispatchEvent(new Event('change', { bubbles: true })))

for (const surface of ['qx', 'tsx']) {
  describe(`wave 3 inputs (.${surface})`, () => {
    it('Kbd: each key of a combination its own <kbd> (a + of its own stays a key)', async () => {
      const { default: Kbd } = await load(`kbd/kbd.${surface}`)
      const t = await mount(Kbd, { keys: '⌘+K' })
      const p = await mount(Kbd, { keys: 'Ctrl++' })
      expect([t.all('kbd').map((k) => k.textContent), p.all('kbd').map((k) => k.textContent)]).toEqual([['⌘', 'K'], ['Ctrl', '+']])
    })
    it('Pagination: the first, the last, the current with its neighbours, gaps; aria-current; previous and next, disabled at the ends', async () => {
      const { default: Pagination, pageWindow } = await load(`pagination/pagination.${surface}`)
      expect([pageWindow(1, 25), pageWindow(12, 25), pageWindow(3, 4)]).toEqual([[1, 2, 0, 25], [1, 0, 11, 12, 13, 0, 25], [1, 2, 3, 4]])
      const got: number[] = []
      const t = await mount(Pagination, { pages: 25, page: 2, 'on:update:page': (p: number) => got.push(p) })
      const pages = () => t.all('.ui-page').map((b) => b.textContent || b.getAttribute('aria-label'))
      expect([t.q('nav').getAttribute('aria-label'), pages(), t.q('[aria-current=page]').textContent]).toEqual(['Pagination', ['Previous page', '1', '2', '3', '…', '25', 'Next page'], '2'])
      ;(t.q('[aria-label="Next page"]') as HTMLButtonElement).click()
      const p25 = t.q('[aria-label="Page 25"]') as HTMLButtonElement
      p25.focus()
      p25.click()
      expect(document.activeElement?.getAttribute('aria-current')).toBe('page') // (the buttons are drawn anew: the focus is on the current page)
      expect([got, (t.q('[aria-label="Next page"]') as HTMLButtonElement).disabled, t.q('[aria-current=page]').textContent]).toEqual([[3, 25], true, '25'])
    })
    it('Breadcrumb: links, the page itself current; past four levels the middle ones are a "…" menu', async () => {
      const { default: Breadcrumb } = await load(`breadcrumb/breadcrumb.${surface}`)
      const short = await mount(Breadcrumb, { items: [{ label: 'Orders', href: '/orders' }, { label: 'Order 10482' }] })
      expect([short.q('nav').getAttribute('aria-label'), short.all('a').map((a) => a.textContent), short.q('[aria-current=page]').textContent]).toEqual(['Breadcrumb', ['Orders'], 'Order 10482'])
      const t = await mount(Breadcrumb, { items: [{ label: 'Kassa', href: '/' }, { label: 'Orders', href: '/orders' }, { label: '2026', href: '/orders/2026' }, { label: 'October', href: '/orders/2026-10' }, { label: 'Order 10482' }] })
      const more = t.q('[aria-label="Show hidden levels"]') as HTMLButtonElement
      expect([t.all('.ui-crumb').map((c) => c.textContent), more.textContent]).toEqual([['Kassa', '…', 'October', 'Order 10482'], '…'])
      more.click()
      expect(t.all('[role=menuitem]').map((m) => m.textContent)).toEqual(['Orders', '2026'])
    })
    it('OtpField: typing advances, Backspace in an empty cell goes back and clears; a pasted code spreads; complete fires with the code', async () => {
      const { default: OtpField } = await load(`otp/otp.${surface}`)
      const codes: string[] = []
      const done: string[] = []
      const t = await mount(OtpField, { label: 'Code from the SMS', length: 4, 'on:update:value': (v: string) => codes.push(v), 'on:complete': (v: string) => done.push(v) })
      const cells = t.all('input') as HTMLInputElement[]
      expect([t.q('[role=group]').getAttribute('aria-label'), cells.map((c) => c.getAttribute('aria-label')), cells[0].getAttribute('autocomplete'), t.q('label').getAttribute('for') === cells[0].id]).toEqual(['Code from the SMS', ['Digit 1 of 4', 'Digit 2 of 4', 'Digit 3 of 4', 'Digit 4 of 4'], 'one-time-code', true])
      cells[0].focus()
      input(cells[0], '7')
      expect([codes.at(-1), document.activeElement]).toEqual(['7', cells[1]])
      input(cells[1], 'x')
      expect([cells[1].value, codes.length]).toEqual(['', 1])
      key(cells[1], 'Backspace')
      expect([codes.at(-1), document.activeElement, cells[0].value]).toEqual(['', cells[0], ''])
      input(cells[0], '4821')
      expect([cells.map((c) => c.value), done, document.activeElement]).toEqual([['4', '8', '2', '1'], ['4821'], cells[3]])
      key(cells[3], 'ArrowLeft')
      expect(document.activeElement).toBe(cells[2])
    })
    it('ColorField: hex typed in any of its forms is #RRGGBB; a wrong one says so; a preset chooses (aria-pressed); the system picker is a named input', async () => {
      const { default: ColorField, hex } = await load(`color/color.${surface}`)
      expect([hex('#06c'), hex('0a66c2'), hex(' #0A66C2 '), hex('#0a66c'), hex('blue')]).toEqual(['#0066CC', '#0A66C2', '#0A66C2', null, null])
      const got: string[] = []
      const t = await mount(ColorField, { label: () => 'Label colour', value: '#0a66c2', swatches: ['#0F6E49', '#B22E36'], 'on:update:value': (v: string) => got.push(v) })
      const text = t.q('input.ui-input') as HTMLInputElement
      expect([text.value, t.q('.ui-color-swatch').style.background !== '', t.q('input[type=color]').getAttribute('aria-label')]).toEqual(['#0A66C2', true, 'Choose a colour'])
      change(text, '#b22e36')
      expect([got, text.value, t.all('.ui-swatch').map((s) => s.getAttribute('aria-pressed'))]).toEqual([['#B22E36'], '#B22E36', ['false', 'true']])
      change(text, 'red')
      expect(text.getAttribute('aria-invalid')).toBe('true')
      ;(t.q('.ui-swatch') as HTMLButtonElement).click()
      expect([got.at(-1), text.value, text.getAttribute('aria-invalid')]).toEqual(['#0F6E49', '#0F6E49', null])
    })
    it('Slider: a named slider with its value; →/↑ step, PageUp ten steps, Home/End; the value text', async () => {
      const { Slider, snap } = await load(`slider/slider.${surface}`)
      expect([snap(63, 0, 100, 5), snap(-3, 0, 100, 5), snap(104, 0, 100, 5)]).toEqual([65, 0, 100])
      const got: number[] = []
      const t = await mount(Slider, { label: 'Volume', value: 62, text: (v: number) => `${v} %`, 'on:update:value': (v: number) => got.push(v) })
      const s = t.q('[role=slider]')
      expect([document.getElementById(s.getAttribute('aria-labelledby')!)?.textContent, s.getAttribute('aria-valuenow'), s.getAttribute('aria-valuetext'), s.style.left]).toEqual(['Volume', '62', '62 %', '62%'])
      key(s, 'ArrowRight')
      key(s, 'PageUp')
      key(s, 'End')
      key(s, 'End')
      key(s, 'Home')
      expect([got, s.getAttribute('aria-valuenow')]).toEqual([[63, 73, 100, 0], '0'])
    })
    it('RangeSlider: two named thumbs that never cross (each one bounds the other); ticks', async () => {
      const { RangeSlider } = await load(`slider/slider.${surface}`)
      const got: number[][] = []
      const t = await mount(RangeSlider, { label: 'Price', min: 0, max: 500, step: 10, ticks: 5, value: [100, 350], 'on:update:value': (v: number[]) => got.push(v) })
      const [lo, hi] = t.all('[role=slider]')
      expect([lo.getAttribute('aria-label'), hi.getAttribute('aria-label'), lo.getAttribute('aria-valuemax'), hi.getAttribute('aria-valuemin'), t.all('.ui-tick').length]).toEqual(['Price, minimum', 'Price, maximum', '350', '100', 5])
      key(lo, 'End')
      key(hi, 'Home')
      expect([got, lo.getAttribute('aria-valuenow'), hi.getAttribute('aria-valuenow')]).toEqual([[[350, 350]], '350', '350'])
    })
    it('Rating: a slider "3.5 of 5"; ← and → step by a half with half; a click on a star chooses it', async () => {
      const { Rating } = await load(`slider/slider.${surface}`)
      const got: number[] = []
      const t = await mount(Rating, { label: 'Delivery', half: true, value: 3.5, 'on:update:value': (v: number) => got.push(v) })
      const s = t.q('[role=slider]')
      expect([s.getAttribute('aria-label'), s.getAttribute('aria-valuetext'), t.all('.ui-full').length, t.all('.ui-half').length, t.q('.ui-rating-text').textContent]).toEqual(['Delivery', '3.5 of 5', 3, 1, '3.5 of 5'])
      key(s, 'ArrowRight')
      key(s, 'Home')
      ;(t.all('.ui-star')[4] as HTMLElement).click()
      expect([got, s.getAttribute('aria-valuenow')]).toEqual([[4, 0.5, 5], '5'])
    })
  })
}
