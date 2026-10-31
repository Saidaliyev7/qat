// @vitest-environment happy-dom
// A live build with server-rendered routes (Phase 12 A1, D310): its components, behind
// qat/version/live's wrappers, claim the server's nodes as any resumed component does — the
// wrappers' markers, fresh nodes the claim cannot place, are put around each instance's nodes at
// mount, where a switch re-creates it. (The switch itself: examples/shop/e2e/version.spec.js.)
import { afterEach, describe, expect, it } from 'vitest'
import { build, nodes, resume, serverRender, tick } from './harness'

let stop: (() => void) | undefined
afterEach(() => {
  stop?.()
  document.head.innerHTML = ''
  document.body.innerHTML = ''
})

const live = (file: string) => ({ record: 'src/' + file, hotFrom: 'qat/version/live' })

describe('a live build resumes a server-rendered page', () => {
  it('claims the server nodes through the wrappers; each instance between its markers', async () => {
    const f = build(
      {
        'a.qx': `import Card from './card.qx'\nexport default function A() { let n = state(1); return <main><h1>Shop {n}</h1><Card name="Ada" /><Card name="Bo" /><button on:click={() => n++}>+</button></main> }`,
        'card.qx': `export default function Card({ name }) { let k = state(0); return <p class="card"><span>{name}</span> <b>{k}</b><i on:click={() => k++}>more</i></p> }`,
      },
      live,
    )
    const { html } = await serverRender(f.server)
    let before: Node[] = []
    const { root, dispose } = await resume(html, f.client, () => (before = nodes(document.getElementById('app')!)))
    stop = dispose
    await tick(10)
    // (claimed: no element or text made again; the markers are the only new nodes)
    expect(nodes(root).filter((n) => !before.includes(n) && n.nodeType !== 8)).toEqual([])
    const main = root.querySelector('main')!
    const cards = [...main.querySelectorAll('p.card')]
    for (const p of cards) {
      expect(p.previousSibling?.nodeType).toBe(8)
      expect(p.nextSibling?.nodeType).toBe(8)
    }
    // (the page's own instance: its markers around <main>)
    expect(main.previousSibling?.nodeType).toBe(8)
    expect(main.nextSibling?.nodeType).toBe(8)
    ;(cards[1].querySelector('i') as HTMLElement).click()
    ;(root.querySelector('button') as HTMLElement).click()
    expect(cards.map((p) => p.querySelector('b')!.textContent)).toEqual(['0', '1'])
    expect(root.querySelector('h1')!.textContent).toBe('Shop 2')
  })
})
