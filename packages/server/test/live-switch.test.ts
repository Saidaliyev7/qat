// @vitest-environment happy-dom
// A live switch on a server-rendered page (Phase 12 A1, D310), in happy-dom: the page resumed, a
// newer build found (@qatjs/core/version's `outdated`), its changed component's variant imported where
// live() imports it, and the component re-created where it was — its state and its load's data
// kept (no request: the load's function is called with an aborted signal), the page's other nodes
// untouched. (In Chrome, on the shop: examples/shop/e2e/version.spec.js.)
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { build, resume, serverRender, tick } from './harness'

// (where live() imports a newer build's variants from: /assets/live/<running id>/, the project's root here)
const variants = join(import.meta.dirname, '../../../assets')
afterAll(() => rmSync(variants, { recursive: true, force: true }))
const live = (file: string) => ({ record: 'src/' + file, hotFrom: '@qatjs/core/version/live' })

describe('a live switch on a resumed page', () => {
  it('switched: a newer card re-created where it was, its state and its load’s data kept (no request), the rest untouched', async () => {
    const card = (label: string) =>
      `export default function Card({ name }) { let k = state(0); let r = load(({ signal }) => fetch('/api/' + name, { signal }).then((x) => x.json())); return <p class="card"><span>{name}</span> <b>{k}</b><i on:click={() => k++}>${label}</i><u>{r.data?.n}</u></p> }`
    const files = { 'a.qx': `import Card from './card.qx'\nexport default function A() { let n = state(1); return <main><h1>Shop {n}</h1><Card name="ada" /><button on:click={() => n++}>+</button></main> }`, 'card.qx': card('more') }
    const f = build(files, live)
    const asked: string[] = []
    const fetch0 = globalThis.fetch
    // (as a browser's: an aborted signal makes no request)
    globalThis.fetch = (async (u: string, o?: RequestInit) => {
      if (o?.signal?.aborted) throw new DOMException('aborted', 'AbortError')
      asked.push(u)
      return new Response(JSON.stringify({ n: asked.length }))
    }) as any
    try {
      const { html } = await serverRender(f.server)
      const { root, dispose } = await resume(html, f.client, () => {
        const meta = document.createElement('meta')
        meta.name = 'qat-version'
        meta.content = 'aaaaaaaaaaaa'
        document.head.append(meta)
      })
      void dispose
      await tick(10)
      const h1 = root.querySelector('h1')!
      ;(root.querySelector('i') as HTMLElement).click()
      ;(root.querySelector('button') as HTMLElement).click()
      expect([root.querySelector('b')!.textContent, h1.textContent, root.querySelector('u')!.textContent]).toEqual(['1', 'Shop 2', '1'])
      const seen = asked.length
      // the newer build: card.qx changed (a label), its variant for the running build where live() imports it
      const newer = build({ ...files, 'card.qx': card('more…') }, live)
      mkdirSync(join(variants, 'live/aaaaaaaaaaaa'), { recursive: true })
      // (its imports pointing at the running build's files, as compress writes a variant's)
      const at = (spec: string) => {
        const [, pkg, sub] = /^((?:@qatjs\/)?[\w-]+)(\/.*)?$/.exec(spec)!
        const dir = join(import.meta.dirname, '../..', (pkg === '@qatjs/core' ? 'qat' : pkg.replace('@qatjs/', '')))
        const e = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).exports['.' + (sub ?? '')]
        return JSON.stringify(join(dir, typeof e === 'string' ? e : e.default))
      }
      writeFileSync(join(variants, 'live/aaaaaaaaaaaa/card-BBBBBBBB.js'), readFileSync(newer.client.replace(/a_qx\.mjs$/, 'card_qx.mjs'), 'utf8').replace(/from '((?:@qatjs\/)?[\w-]+(?:\/[\w/]+)?)'/g, (_, spec) => `from ${at(spec)}`))
      const entry = (id: string, card: string) => ({ id, chunks: ['assets/qat-AAAAAAAA.js', card], modules: { 'src/a.qx': 'assets/a-AAAAAAAA.js', 'src/card.qx': card }, routes: [], components: { 'src/card.qx#Card': 's', 'src/a.qx#A': 's' }, stores: {}, api: null, markup: { 'src/card.qx': 'm', 'src/a.qx': 'm' } })
      const { outdated } = await import('@qatjs/core/version')
      const { status } = await import('@qatjs/core/version/live')
      outdated.set({ current: { ...entry('bbbbbbbbbbbb', 'assets/card-BBBBBBBB.js'), live: { aaaaaaaaaaaa: ['assets/card-BBBBBBBB.js'] } }, previous: [entry('aaaaaaaaaaaa', 'assets/card-AAAAAAAA.js')] } as any)
      for (let i = 0; i < 100 && status.state !== 'switched'; i++) await tick(20)
      expect({ ...status }).toEqual({ state: "switched", running: "bbbbbbbbbbbb", reason: null, newest: "bbbbbbbbbbbb" })
      // (the newer card, with the running one's state and data; the page's own nodes are the same)
      expect(root.querySelector('i')!.textContent).toBe('more…')
      expect([root.querySelector('b')!.textContent, root.querySelector('u')!.textContent]).toEqual(['1', '1'])
      expect(root.querySelector('h1')).toBe(h1)
      expect(asked.length).toBe(seen)
      ;(root.querySelector('i') as HTMLElement).click()
      expect(root.querySelector('b')!.textContent).toBe('2')
      expect(root.querySelectorAll('p.card').length).toBe(1)
    } finally {
      globalThis.fetch = fetch0
    }
  })
})
