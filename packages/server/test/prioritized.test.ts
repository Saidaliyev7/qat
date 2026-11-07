// @vitest-environment happy-dom
// Prioritized resume (additions §6.2): `page(p, { resume: ['#search'] })` — the listed subtree
// resumes in the first pass; components holding none of it are left for later (their
// interactive elements `aria-busy`), resumed in idle slices in document order, under their owner,
// with their events queued and replayed. Island mode: pure components never resume.
import { afterEach, describe, expect, it } from 'vitest'
import { build, nodes, resume, serverRender, tick } from './harness'

afterEach(() => {
  document.body.innerHTML = ''
  delete (globalThis as any).__setups
  delete (globalThis as any).__qatq
})

const ROUTES = (opts: string) => `
import { page, router } from '@qatjs/router'
export default router({ '/': page('./page.qx', ${opts}) })
`
const PAGE = `
import Search from './search.qx'
import Card from './card.qx'
import Badge from './badge.qx'
const log = (n) => (globalThis.__setups ??= []).push(n)
export default function Page() {
  log('page')
  let items = state(['a', 'b', 'c'])
  return (
    <main>
      <Search />
      <section class="cards">{for (const x of items)}<Card name={x} />{/for}</section>
      <Badge label="new" />
    </main>
  )
}`
const SEARCH = `
export default function Search() {
  ;(globalThis.__setups ??= []).push('search')
  let q = state('')
  return <form id="search"><input bind:value={q} /><output>{q}</output></form>
}`
const CARD = `
export default function Card({ name }) {
  ;(globalThis.__setups ??= []).push('card ' + name)
  let likes = state(0)
  return <article class="card"><h3>{name}</h3><button on:click={() => likes++}>{likes}</button></article>
}`
const BADGE = `export default function Badge({ label }) { (globalThis.__setups ??= []).push('badge'); return <span class="badge">{label}</span> }`

const files = (opts: string) => ({ 'routes.js': ROUTES(opts), 'page.qx': PAGE, 'search.qx': SEARCH, 'card.qx': CARD, 'badge.qx': BADGE })

describe('prioritized resume', () => {
  it('the listed subtree resumes first; the rest later, in document order; aria-busy and replayed events', async () => {
    const f = build(files(`{ resume: ['#search'], mode: 'server' }`))
    const { html } = await serverRender(f.server)
    // three cards and the badge left for later: their ranges carry the load counters
    expect(html.match(/<!--q:0:0-->/g)!.length).toBe(4)
    expect(html).toContain('<button aria-busy="true">')
    expect(html).not.toMatch(/<form id="search"[^>]*aria-busy/)
    ;(globalThis as any).__setups = []
    let before: Node[] = []
    ;(globalThis as any).__qatq = []
    // what had run when the first pass ended (resume sets __qatr then)
    let first: string[] = []
    Object.defineProperty(globalThis, '__qatr', { configurable: true, set: (v) => ((first = [...(globalThis as any).__setups]), Object.defineProperty(globalThis, '__qatr', { value: v, configurable: true, writable: true })) })
    const r = await resume(html, f.client, () => {
      before = nodes(document.getElementById('app')!)
      // a click on the second card before anything resumed: queued by the inline bootstrap
      const b = document.querySelectorAll('.card button')[1]
      const e = new MouseEvent('click', { bubbles: true })
      Object.defineProperty(e, 'target', { value: b })
      ;(globalThis as any).__qatq.push(e)
    })
    await tick(80)
    const setups: string[] = (globalThis as any).__setups
    // the first pass: the page and the search, not the cards (they resume in idle slices after it)
    expect(first).toEqual(['page', 'search'])
    expect(setups).toEqual(['page', 'search', 'card a', 'card b', 'card c', 'badge'])
    const root = r.root
    expect(root.querySelectorAll('[aria-busy]').length).toBe(0)
    // the queued click reached the second card once it resumed
    expect([...root.querySelectorAll('.card button')].map((b) => b.textContent)).toEqual(['0', '1', '0'])
    // and every node is still the server's (the protocol's markers aside)
    expect(nodes(root).filter((n) => !before.includes(n) && !(n.nodeType === 3 && !n.textContent))).toEqual([])
    // the search works; a card resumed later works
    const input = root.querySelector('#search input') as HTMLInputElement
    input.value = 'qat'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    expect(root.querySelector('output')!.textContent).toBe('qat')
    ;(root.querySelectorAll('.card button')[2] as HTMLElement).click()
    expect(root.querySelectorAll('.card button')[2].textContent).toBe('1')
  })

  it('without the option, the page resumes in one pass, in document order', async () => {
    const f = build(files(`{ mode: 'server' }`))
    const { html } = await serverRender(f.server)
    expect(html).not.toContain('<!--q:')
    ;(globalThis as any).__setups = []
    await resume(html, f.client)
    await tick(30)
    expect((globalThis as any).__setups).toEqual(['page', 'search', 'card a', 'card b', 'card c', 'badge'])
  })
})
