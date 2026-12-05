// @vitest-environment happy-dom
import { branch, component, insert, render, signal, template } from '@qatjs/core'
import { beforeEach, describe, expect, it } from 'vitest'
import { Head, head } from '../src'

const el = (html: string) => () => template(html)()
const titles = () => [...document.head.querySelectorAll('title')].map((t) => t.textContent)
const metas = (name: string) => [...document.head.querySelectorAll(`meta[name="${name}"]`)].map((m) => m.getAttribute('content'))
/** head updates land after the current update (a microtask) */
const tick = () => Promise.resolve()

beforeEach(() => {
  document.head.innerHTML = '<title>Shop</title><meta name="description" content="site">'
  document.body.innerHTML = ''
  head.length = 0
})

const page = (title: string, desc?: string) => () =>
  component(Head, { children: () => [el(`<title>${title}</title>`)(), ...(desc ? [el(`<meta name="description" content="${desc}">`)()] : [])] })

describe('<Head>', () => {
  it('title is single, meta by name; restored on unmount', async () => {
    const dispose = render(page('Cart', 'your cart'), document.body)
    await tick()
    expect(titles()).toEqual(['Cart'])
    expect(metas('description')).toEqual(['your cart'])
    dispose()
    await tick()
    expect(titles()).toEqual(['Shop'])
    expect(metas('description')).toEqual(['site'])
  })
  it('the deepest mounted wins; unmounting it restores the outer one', async () => {
    const inner = signal(true)
    const dispose = render(() => [component(Head, { children: () => el('<title>Layout</title>')() }), branch(() => (inner() ? 0 : -1), [page('Product')])], document.body)
    await tick()
    expect(titles()).toEqual(['Product'])
    inner.set(false)
    await tick()
    expect(titles()).toEqual(['Layout'])
    dispose()
    await tick()
    expect(titles()).toEqual(['Shop'])
  })
  it('a <Head> whose page is detached (a hidden keep page) drops out until it is back', async () => {
    const box = document.createElement('div')
    document.body.append(box)
    const dispose = render(page('Kept', 'kept page'), box)
    await tick()
    expect(metas('description')).toEqual(['kept page'])
    box.remove() // what the router does to a kept page it hides
    render(page('Other'), document.body)
    await tick()
    expect([titles(), metas('description')]).toEqual([['Other'], ['site']])
    document.body.prepend(box) // shown again
    render(() => component(Head, {}), document.body) // any head update re-evaluates
    await tick()
    expect(metas('description')).toEqual(['kept page'])
    dispose()
  })
  it('reactive content', async () => {
    const name = signal('A')
    const dispose = render(() => component(Head, { children: () => { const t = el('<title></title>')() as Element; insert(t, name); return t } }), document.body)
    await tick()
    expect(document.title).toBe('A')
    name.set('B')
    expect(document.title).toBe('B')
    dispose()
  })
  it('link by rel + href; elements without a key are just added', async () => {
    const dispose = render(() => component(Head, { children: () => [el('<link rel="canonical" href="/a">')(), el('<link rel="canonical" href="/a">')(), el('<script type="ld+json">{}</script>')()] }), document.body)
    await tick()
    expect(document.head.querySelectorAll('link[rel=canonical]').length).toBe(1)
    expect(document.head.querySelectorAll('script').length).toBe(1)
    dispose()
    await tick()
    expect(document.head.querySelectorAll('link, script').length).toBe(0)
  })
  it('a key is its kind’s own: <meta name="t"> and the title are two, a meta and a link that read the same too (D367)', async () => {
    const dispose = render(() => component(Head, { children: () => [el('<meta name="t" content="value">')(), el('<link rel="icon" href="/x">')(), el('<meta name="icon/x" content="m">')()] }), document.body)
    await tick()
    expect([titles(), metas('t'), metas('icon/x'), document.head.querySelectorAll('link').length]).toEqual([['Shop'], ['value'], ['m'], 1])
    dispose()
    await tick()
    expect([titles(), metas('t')]).toEqual([['Shop'], []])
  })
  it('a link’s key is its parts apart: two languages of one address, an icon in two sizes, a sheet for two media are each two (D374)', async () => {
    const links = [
      '<link rel="alternate" hreflang="x-default" href="/a">', '<link rel="alternate" hreflang="en" href="/a">',
      '<link rel="icon" sizes="16x16" href="/i.png">', '<link rel="icon" sizes="32x32" href="/i.png">',
      '<link rel="stylesheet" media="print" href="/s.css">', '<link rel="stylesheet" media="screen" href="/s.css">',
      '<link rel="a" href="bc">', '<link rel="ab" href="c">',
      '<link rel="canonical" href="/a">', '<link rel="canonical" href="/a">', // (the same link twice is one)
    ]
    const dispose = render(() => component(Head, { children: () => links.map((l) => el(l)()) }), document.body)
    await tick()
    expect(document.head.querySelectorAll('link').length).toBe(9)
    dispose()
  })
  it('the mounted heads are inspectable (for a future string renderer)', async () => {
    const dispose = render(page('X', 'd'), document.body)
    await tick()
    expect(head.map(([, els]) => els.map((e) => e.outerHTML))).toEqual([['<title>Shop</title>', '<meta name="description" content="site">'], ['<title>X</title>', '<meta name="description" content="d">']])
    dispose()
  })
})
