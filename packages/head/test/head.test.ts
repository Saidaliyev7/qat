// @vitest-environment happy-dom
import { branch, component, insert, render, signal, template } from 'qat'
import { beforeEach, describe, expect, it } from 'vitest'
import { Head, head } from '../src'

const el = (html: string) => () => template(html)()
const titles = () => [...document.head.querySelectorAll('title')].map((t) => t.textContent)
const metas = (name: string) => [...document.head.querySelectorAll(`meta[name="${name}"]`)].map((m) => m.getAttribute('content'))

beforeEach(() => {
  document.head.innerHTML = '<title>Shop</title><meta name="description" content="site">'
  document.body.innerHTML = ''
  head.clear()
})

const page = (title: string, desc?: string) => () =>
  component(Head, { children: () => [el(`<title>${title}</title>`)(), ...(desc ? [el(`<meta name="description" content="${desc}">`)()] : [])] })

describe('<Head>', () => {
  it('title is single, meta by name; restored on unmount', () => {
    const dispose = render(page('Cart', 'your cart'), document.body)
    expect(titles()).toEqual(['Cart'])
    expect(metas('description')).toEqual(['your cart'])
    dispose()
    expect(titles()).toEqual(['Shop'])
    expect(metas('description')).toEqual(['site'])
  })
  it('the deepest mounted wins; unmounting it restores the outer one', () => {
    const inner = signal(true)
    const dispose = render(
      () => [component(Head, { children: () => el('<title>Layout</title>')() }), branch(() => (inner() ? 0 : -1), [page('Product')])],
      document.body,
    )
    expect(titles()).toEqual(['Product'])
    inner.set(false)
    expect(titles()).toEqual(['Layout'])
    dispose()
    expect(titles()).toEqual(['Shop'])
  })
  it('reactive content', () => {
    const name = signal('A')
    const dispose = render(
      () =>
        component(Head, {
          children: () => {
            const t = el('<title></title>')() as Element
            insert(t, name)
            return t
          },
        }),
      document.body,
    )
    expect(document.title).toBe('A')
    name.set('B')
    expect(document.title).toBe('B')
    dispose()
  })
  it('link by rel + href; elements without a key are just added', () => {
    const dispose = render(
      () => component(Head, { children: () => [el('<link rel="canonical" href="/a">')(), el('<link rel="canonical" href="/a">')(), el('<script type="ld+json">{}</script>')()] }),
      document.body,
    )
    expect(document.head.querySelectorAll('link[rel=canonical]').length).toBe(1)
    expect(document.head.querySelectorAll('script').length).toBe(1)
    dispose()
    expect(document.head.querySelectorAll('link, script').length).toBe(0)
  })
  it('the stacks are inspectable (for a future string renderer)', () => {
    const dispose = render(page('X', 'd'), document.body)
    expect([...head.keys()].filter((k) => typeof k === 'string')).toEqual(['TITLE', 'METAdescription'])
    expect(head.get('TITLE')!.map((t) => t.textContent)).toEqual(['Shop', 'X'])
    dispose()
  })
})
