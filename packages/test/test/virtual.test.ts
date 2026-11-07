// @vitest-environment happy-dom
// Phase 11a A1, D293: `virtual()` (@qatjs/ui/virtual) and the compiler's recycler over it. happy-dom
// lays nothing out, so the scroller's size and the rows' measured sizes are given here (a
// ResizeObserver stub that reports what the test says). What is checked is what the browser would
// see: the window of rows, their offsets and places, which nodes a scroll writes, anchoring, a kept
// page's offset, the selection's two rows.
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { render } from '../src/index.js'
import { mismatches, shadow } from '../src/rules.js'
import { load } from './harness'

const fixtures = join(process.cwd(), 'packages/test/test/fixtures/virtual')
// (the files named from packages/: the fixtures import qat/ui's virtual.ts, which must stay under .out)
const packages = join(process.cwd(), 'packages')
const G = globalThis as any
let observers: { cb: (e: any[]) => void; els: Set<Element> }[] = []
/** what the stub reports as an element's size (px) */
const sizes = new Map<Element, number>()
const resize = (els?: Element[]) => {
  for (const o of observers) {
    const list = [...o.els].filter((e) => !els || els.includes(e))
    if (list.length) o.cb(list.map((target) => ({ target, borderBoxSize: [{ blockSize: sizes.get(target) ?? 32, inlineSize: 100 }] })))
  }
}
beforeEach(() => {
  observers = []
  G.ResizeObserver = class {
    o: { cb: (e: any[]) => void; els: Set<Element> }
    constructor(cb: (e: any[]) => void) {
      observers.push((this.o = { cb, els: new Set() }))
    }
    observe(e: Element) {
      this.o.els.add(e)
    }
    disconnect() {
      this.o.els.clear()
    }
  }
})
afterEach(() => (document.body.innerHTML = ''))

const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i, name: 'row ' + i, price: i % 97 }))
async function mount(n = 100_000, props = {}) {
  const Rows = (await load(join(fixtures, 'rows.qx'), packages)).default
  const r = render(Rows, { rows: rows(n), ...props })
  const scroller = document.querySelector('.scroller') as HTMLElement
  Object.defineProperty(scroller, 'clientHeight', { value: 320, configurable: true })
  resize([scroller])
  const drawn = () => [...document.querySelectorAll('.row')].filter((e) => (e as HTMLElement).style.display !== 'none') as HTMLElement[]
  const scroll = (px: number) => ((scroller.scrollTop = px), scroller.dispatchEvent(new Event('scroll')))
  return { r, scroller, drawn, scroll }
}
const index = (e: Element) => Number(e.getAttribute('data-index'))

describe('virtual: the window', () => {
  it('100k rows: only the view and its overscan are drawn, each at its offset, aria-rowcount the whole', async () => {
    const { scroller, drawn } = await mount()
    // (320 px of 32 px rows: 10 in view, + 2 overscan below)
    expect(drawn().length).toBe(12)
    expect(drawn().map(index).sort((a, b) => a - b)).toEqual([...Array(12).keys()])
    expect(scroller.getAttribute('aria-rowcount')).toBe('100000')
    expect((document.querySelector('.body') as HTMLElement).style.height).toBe('3200000px')
    const r5 = drawn().find((e) => index(e) === 5)!
    expect([r5.style.transform, r5.getAttribute('aria-rowindex'), r5.querySelector('.name')!.textContent]).toEqual(['translateY(160px)', '6', 'row 5'])
  })
  it('scrolling by a row: the slot that leaves is hidden, the one that enters gets its row — no other node is written', async () => {
    const { scroll, drawn } = await mount()
    scroll(32 * 5) // (the overscan above fills up first)
    const nodes = document.querySelectorAll('.row').length
    const names = new Map([...document.querySelectorAll('.row')].map((r) => [r, r.querySelector('.name')!.textContent]))
    const writes: Node[] = []
    const mo = new MutationObserver((ms) => ms.forEach((m) => writes.push(m.target)))
    mo.observe(document.querySelector('.body')!, { subtree: true, childList: true, attributes: true, characterData: true })
    scroll(32 * 6)
    await Promise.resolve()
    mo.disconnect()
    const row = (n: Node) => (n.nodeType === 1 ? (n as Element) : n.parentElement!).closest('.row') as HTMLElement
    const rowsWritten = new Set(writes.map(row))
    // (the pool is larger than this window — 20 slots from the first, unmeasured draw: item i is
    // slot i mod 20, so a slot leaves at the top and another enters at the bottom)
    expect(rowsWritten.size).toBe(2)
    const shown = [...rowsWritten].find((r) => r.style.display !== 'none')!
    expect([index(shown), shown.querySelector('.name')!.textContent]).toEqual([6 + 9 + 2, 'row 17'])
    // (the hidden one keeps its text: only the entering slot's bindings ran)
    const hidden = [...rowsWritten].find((r) => r !== shown)!
    expect([hidden.style.display, hidden.querySelector('.name')!.textContent]).toEqual(['none', names.get(hidden)])
    expect(document.querySelectorAll('.row').length).toBe(nodes) // (no node made)
    expect(drawn().length).toBe(2 + 10 + 2)
  })
  it('a jump to row 50,000: the same pool, the rows there', async () => {
    const { scroll, drawn } = await mount()
    const pool = document.querySelectorAll('.row').length
    scroll(32 * 50_000)
    expect(document.querySelectorAll('.row').length).toBe(pool)
    expect(Math.min(...drawn().map(index))).toBe(49_998)
    expect(drawn().find((e) => index(e) === 50_000)!.querySelector('.name')!.textContent).toBe('row 50000')
  })
  it('the selection: a selector — picking a row writes that row and the one picked before', async () => {
    const { drawn } = await mount()
    ;(drawn()[3].querySelector('button') as HTMLElement).click()
    const writes: Node[] = []
    const mo = new MutationObserver((ms) => ms.forEach((m) => writes.push(m.target)))
    mo.observe(document.querySelector('.body')!, { subtree: true, attributes: true })
    ;(drawn()[7].querySelector('button') as HTMLElement).click()
    await Promise.resolve()
    mo.disconnect()
    expect(new Set(writes).size).toBe(2)
    expect(document.querySelectorAll('.row.sel').length).toBe(1)
  })
  it('a kept page coming back: its offset is written back when the scroller is laid out again', async () => {
    const { scroller, scroll } = await mount()
    scroll(32 * 1234)
    scroller.scrollTop = 0 // (parked out of the document: the browser forgot it)
    resize([scroller])
    expect(scroller.scrollTop).toBe(32 * 1234)
  })
})

describe('virtual: measured sizes', () => {
  it('a drawn row measured taller moves the rows after it; one above the view moves the view with it (anchoring)', async () => {
    const { scroller, scroll, drawn } = await mount(1000, { measure: true })
    scroll(32 * 20)
    const above = drawn().find((e) => index(e) === 19)!
    const below = drawn().find((e) => index(e) === 25)!
    const before = Number(below.style.transform.match(/[\d.]+/)![0])
    sizes.set(above, 32 + 40)
    resize([above])
    expect(scroller.scrollTop).toBe(32 * 20 + 40)
    const moved = drawn().find((e) => index(e) === 25)!
    expect(Number(moved.style.transform.match(/[\d.]+/)![0])).toBe(before + 40)
    expect(index(above)).toBe(19)
    expect((document.querySelector('.body') as HTMLElement).style.height).toBe(1000 * 32 + 40 + 'px')
  })
})

describe('virtual over an incremental derived (10b B6)', () => {
  it('100k rows filtered in delta mode: a price change rewrites that one drawn row; the delta results match the chain', async () => {
    const Filtered = (await load(join(fixtures, 'filtered.qx'), packages)).default
    render(Filtered, { initial: rows(100_000) })
    const scroller = document.querySelector('.scroller') as HTMLElement
    Object.defineProperty(scroller, 'clientHeight', { value: 320, configurable: true })
    resize([scroller])
    const click = (sel: string) => (document.querySelector(sel) as HTMLElement).click()
    expect(document.querySelector('.count')!.textContent).toBe('100000')
    click('.bump') // (the first change builds the chain's per-element graph)
    shadow.checks = 0
    mismatches.length = 0
    const writes: Node[] = []
    const mo = new MutationObserver((ms) => ms.forEach((m) => writes.push(m.target)))
    mo.observe(document.querySelector('.body')!, { subtree: true, childList: true, characterData: true, attributes: true })
    click('.bump')
    await Promise.resolve()
    mo.disconnect()
    const rowsWritten = new Set(writes.map((n) => (n.nodeType === 1 ? (n as Element) : n.parentElement!).closest('.row')))
    expect(rowsWritten.size).toBe(1)
    expect([...rowsWritten][0]!.querySelector('.price')!.textContent).toBe(String((3 % 97) + 2))
    expect([shadow.checks > 0, mismatches]).toEqual([true, []])
    // (a signal every callback reads: the whole chain — and the window shows what passes)
    click('.raise')
    const drawn = [...document.querySelectorAll('.row')].filter((e) => (e as HTMLElement).style.display !== 'none')
    expect(drawn.every((e) => Number(e.querySelector('.price')!.textContent) >= 50)).toBe(true)
    expect(mismatches).toEqual([])
  }, 60_000) // (100k rows: the chain's per-element graph is built, and checked against the chain, under a loaded suite)
})

describe('virtual: horizontal, and a grid of both', () => {
  it('1,000 × 500: the rows in view, and in each the columns in view, each placed on its axis', async () => {
    const Cols = (await load(join(fixtures, 'cols.qx'), packages)).default
    render(Cols, { rows: rows(1000), cols: Array.from({ length: 500 }, (_, i) => 'c' + i) })
    const scroller = document.querySelector('.scroller') as HTMLElement
    Object.defineProperty(scroller, 'clientHeight', { value: 300, configurable: true })
    Object.defineProperty(scroller, 'clientWidth', { value: 400, configurable: true })
    resize([scroller])
    scroller.scrollLeft = 100 * 50
    scroller.dispatchEvent(new Event('scroll'))
    const shown = (sel: string, root: ParentNode = document) => [...root.querySelectorAll(sel)].filter((e) => (e as HTMLElement).style.display !== 'none') as HTMLElement[]
    // (300 px of 30 px rows: 10, + 1 overscan below; 400 px of 100 px columns at 5,000: 4, + 1 each side)
    expect(shown('.row').length).toBe(11)
    const cells = shown('.cell', shown('.row')[0]).map((e) => e.textContent)
    expect(cells.sort()).toEqual(['row 0:c49', 'row 0:c50', 'row 0:c51', 'row 0:c52', 'row 0:c53', 'row 0:c54'].sort())
    const c50 = shown('.cell', shown('.row')[0]).find((e) => e.textContent === 'row 0:c50')!
    expect([c50.style.transform, (document.querySelector('.body') as HTMLElement).style.width]).toEqual(['translateX(5000px)', '50000px'])
  })
})
