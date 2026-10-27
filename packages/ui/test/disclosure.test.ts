// @vitest-environment happy-dom
// qat/ui wave 2 (9b B2), both surfaces: accordion (heading + button, aria-expanded, a region; ↑/↓
// Home/End), tree (one Tab stop, ↑/↓ → ← Home/End, Enter selects, typing jumps), disclosure,
// popover (a dialog by its trigger; focus in, Esc and outside close, focus back), and the
// reorderable list (by keyboard: pick up, move, drop, put back; each move said).
import { afterEach, describe, expect, it } from 'vitest'
import { load, mount } from './harness'

afterEach(() => (document.body.innerHTML = ''))
const key = (el: Element, k: string) => el.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }))
const files = [
  { id: 'src', label: 'src', children: [{ id: 'components', label: 'components', children: [{ id: 'cart', label: 'Cart.qx' }, { id: 'total', label: 'Total.qx' }] }, { id: 'routes', label: 'routes', children: [{ id: 'home', label: 'home.qx' }] }] },
  { id: 'config', label: 'qat.config.js' },
]

for (const surface of ['qx', 'tsx']) {
  describe(`<Accordion>, <Tree>, <Disclosure> (.${surface})`, () => {
    it('Accordion: headings with buttons, the open one shows its region; several open, or one with single; ↓/↑/End move', async () => {
      const { Accordion } = await load(`disclosure/disclosure.${surface}`)
      const got: string[][] = []
      const items = [{ id: 'time', title: 'How long?' }, { id: 'address', title: 'Change the address?' }, { id: 'damaged', title: 'Damaged?' }]
      const t = await mount(Accordion, { items, open: ['time'], 'on:update:open': (v: string[]) => got.push(v), children: (id: string) => `answer ${id}` })
      const b = t.all('.ui-accordion-button')
      expect([t.all('[role=heading]').map((h) => h.getAttribute('aria-level')), b.map((x) => x.getAttribute('aria-expanded')), t.q('[role=region]').textContent, t.q('[role=region]').getAttribute('aria-labelledby') === b[0].id]).toEqual([['3', '3', '3'], ['true', 'false', 'false'], 'answer time', true])
      b[1].click()
      expect([t.all('[role=region]').length, got]).toEqual([2, [['time', 'address']]])
      b[0].focus()
      key(b[0], 'ArrowDown')
      expect(document.activeElement).toBe(b[1])
      key(b[1], 'End')
      expect(document.activeElement).toBe(b[2])
      const one = await mount(Accordion, { items, single: true, open: ['time'], children: (id: string) => id })
      one.all('.ui-accordion-button')[2].click()
      expect(one.all('[role=region]').map((r) => r.textContent)).toEqual(['damaged'])
    })
    it('Tree: one Tab stop on the selected row; levels, set sizes; → opens then enters, ← closes then goes up; Enter selects; typing jumps', async () => {
      const { Tree } = await load(`disclosure/disclosure.${surface}`)
      const sel: string[] = []
      const t = await mount(Tree, { label: 'Files', items: files, expanded: ['src'], selected: 'config', 'on:update:selected': (v: string) => sel.push(v) })
      const rows = () => t.all('[role=treeitem]')
      const tree = t.q('[role=tree]')
      expect([tree.getAttribute('aria-label'), rows().map((r) => r.textContent), rows().map((r) => r.getAttribute('tabindex')), rows().map((r) => r.getAttribute('aria-level')), rows()[0].getAttribute('aria-expanded'), rows()[3].getAttribute('aria-selected')]).toEqual(['Files', ['src', 'components', 'routes', 'qat.config.js'], ['-1', '-1', '-1', '0'], ['1', '2', '2', '1'], 'true', 'true'])
      key(tree, 'Home')
      expect(document.activeElement?.textContent).toBe('src')
      key(tree, 'ArrowDown')
      key(tree, 'ArrowRight')
      expect(rows().map((r) => r.textContent)).toEqual(['src', 'components', 'Cart.qx', 'Total.qx', 'routes', 'qat.config.js'])
      key(tree, 'ArrowRight')
      expect(document.activeElement?.textContent).toBe('Cart.qx')
      key(tree, 'Enter')
      key(tree, 'ArrowLeft')
      expect(document.activeElement?.textContent).toBe('components')
      key(tree, 'ArrowLeft')
      expect(rows().length).toBe(4)
      key(tree, 'q')
      expect([document.activeElement?.textContent, sel]).toEqual(['qat.config.js', ['cart']])
      rows()[2].click() // (a click on a folder selects it and opens it)
      expect([rows().map((r) => r.textContent).slice(2, 4), sel.at(-1)]).toEqual([['routes', 'home.qx'], 'routes'])
    })
    it('Disclosure: Show more / Show less, the body hidden until then', async () => {
      const { Disclosure } = await load(`disclosure/disclosure.${surface}`)
      const t = await mount(Disclosure, { children: () => 'Kept for seven years.' })
      const b = t.q('button')
      expect([b.textContent, b.getAttribute('aria-expanded'), t.q('.ui-disclosure-body').hidden]).toEqual(['Show more', 'false', true])
      b.click()
      expect([b.textContent, b.getAttribute('aria-expanded'), t.q('.ui-disclosure-body').hidden, document.getElementById(b.getAttribute('aria-controls')!)?.textContent]).toEqual(['Show less', 'true', false, 'Kept for seven years.'])
    })
  })

  describe(`<Popover> (.${surface})`, () => {
    it('a trigger that opens a named dialog; focus goes in; Esc closes and gives focus back; outside closes', async () => {
      const { default: Popover } = await load(`popover/popover.${surface}`)
      const open: boolean[] = []
      const t = await mount(Popover, { label: 'Filters', title: () => 'Show orders that are', children: () => Object.assign(document.createElement('button'), { textContent: 'Apply' }), 'on:update:open': (v: boolean) => open.push(v) })
      const trigger = t.q('button')
      expect([trigger.textContent, trigger.getAttribute('aria-expanded'), (t.q('[role=dialog]') as HTMLElement).hidden]).toEqual(['Filters', 'false', true])
      trigger.click()
      const dialog = t.q('[role=dialog]')
      expect([trigger.getAttribute('aria-expanded'), trigger.getAttribute('aria-controls') === dialog.id, document.getElementById(dialog.getAttribute('aria-labelledby')!)?.textContent, document.activeElement?.textContent]).toEqual(['true', true, 'Show orders that are', 'Apply'])
      key(document.activeElement!, 'Escape')
      expect([dialog.hidden, document.activeElement, open]).toEqual([true, trigger, [true, false]])
      trigger.click()
      expect([dialog.hidden, document.activeElement?.textContent]).toEqual([false, 'Apply']) // (the same panel, its content kept)
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
      expect([dialog.hidden, open]).toEqual([true, [true, false, true, false]])
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
      expect(open.length).toBe(4) // (outside, while closed: nothing to close, nothing emitted)
    })
  })

  describe(`<List>, <DescriptionList> (.${surface})`, () => {
    const steps = [{ id: 'confirm', title: 'Confirm the order', description: 'Sends an SMS', meta: '1' }, { id: 'pack', title: 'Pack' }, { id: 'hand', title: 'Hand to courier' }]
    it('by keyboard: Space picks up, ↓ moves (said in the status), Space drops; Esc puts it back; the grip keeps the focus', async () => {
      const { List } = await load(`list/list.${surface}`)
      const moves: number[][] = []
      const t = await mount(List, { label: 'Delivery steps', items: steps, reorderable: true, 'on:reorder': (a: number, b: number) => moves.push([a, b]) })
      const titles = () => t.all('.ui-list-text > span:first-child').map((s) => s.textContent)
      const grip = t.all('.ui-grip')[0]
      grip.focus()
      key(grip, ' ')
      expect([grip.getAttribute('aria-pressed'), t.q('[role=status]').textContent]).toEqual(['true', 'Confirm the order, picked up, position 1 of 3'])
      key(grip, 'ArrowDown')
      expect([titles(), t.q('[role=status]').textContent, moves, (document.activeElement as HTMLElement).getAttribute('aria-label')]).toEqual([['Pack', 'Confirm the order', 'Hand to courier'], 'Confirm the order, moved to position 2 of 3', [[0, 1]], 'Reorder Confirm the order'])
      key(document.activeElement!, 'ArrowDown')
      key(document.activeElement!, 'Escape')
      expect([titles(), t.q('[role=status]').textContent]).toEqual([['Confirm the order', 'Pack', 'Hand to courier'], 'Confirm the order, put back, position 1 of 3'])
      const g2 = t.all('.ui-grip')[2]
      g2.focus()
      key(g2, 'Enter')
      key(g2, 'ArrowUp')
      key(document.activeElement!, 'Enter')
      expect([titles(), t.q('[role=status]').textContent, t.all('.ui-grip[aria-pressed=true]').length]).toEqual([['Confirm the order', 'Hand to courier', 'Pack'], 'Hand to courier, dropped, position 2 of 3', 0])
    })
    it('a plain list: no grips; the description and meta; DescriptionList pairs terms and details', async () => {
      const { List, DescriptionList } = await load(`list/list.${surface}`)
      const t = await mount(List, { label: 'Steps', items: steps })
      expect([t.q('.ui-grip'), t.q('ul').getAttribute('aria-label'), t.q('.ui-list-desc').textContent, t.q('.ui-list-meta').textContent]).toEqual([null, 'Steps', 'Sends an SMS', '1'])
      const d = await mount(DescriptionList, { items: [{ term: 'Order', detail: '10482', mono: true }, { term: 'Courier', detail: 'Azərpoçt' }] })
      expect([d.all('dt').map((x) => x.textContent), d.all('dd').map((x) => x.textContent), d.q('dd').className]).toEqual([['Order', 'Courier'], ['10482', 'Azərpoçt'], 'ui-mono'])
    })
  })
}
