// @vitest-environment happy-dom
// (island mode, in a file of its own: one runtime per document)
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
import { page, router } from '@qat/router'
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

describe('island', () => {
  it('island mode: a pure component (no state, handlers, effects or context; plain props) never resumes', async () => {
    const f = build(files(`{ mode: 'island' }`))
    const { html } = await serverRender(f.server, 'http://localhost/', { mode: 'island' })
    expect(html).toContain('<!--q:0:0:s--><span class="badge">')
    ;(globalThis as any).__setups = []
    const r = await resume(html, f.client)
    await tick(40)
    expect((globalThis as any).__setups).toEqual(['page', 'search', 'card a', 'card b', 'card c'])
    expect(r.root.querySelector('.badge')!.textContent).toBe('new')
    ;(r.root.querySelector('.card button') as HTMLElement).click()
    expect(r.root.querySelector('.card button')!.textContent).toBe('1')
  })

})
