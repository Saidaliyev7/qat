// @vitest-environment happy-dom
// Speculative navigation (additions §6.2): `@qatjs/router/speculate`.
import { effect, inject, insert, onCleanup, onMount, provide, render, template } from '@qatjs/core'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { layout, page, router } from '../src'
import { speculate } from '../src/speculate'

const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms))
const settle = async () => {
  for (let i = 0; i < 8; i++) await wait(5)
}
const el = (html: string) => {
  const node = template(html)() as Element
  for (const o of [node, ...node.querySelectorAll('qat-outlet')]) if (o.localName === 'qat-outlet') insert(o, inject(Symbol.for('qat.outlet')) as any)
  return node
}
let dispose: (() => void) | undefined
const app = () => document.getElementById('app')!.textContent
const link = (href: string) => document.querySelector(`a[href="${href}"]`) as HTMLElement
const hover = (href: string) => link(href).dispatchEvent(new MouseEvent('mouseover', { bubbles: true }))

/** a page that logs what runs when: setup, mount, effect, cleanup */
const traced = (log: string[], name: string) => () => (props: { data?: unknown }) => {
  log.push(`setup ${name} ${JSON.stringify(props.data ?? null)}`)
  onMount(() => void log.push(`mount ${name} ${el.isConnected}`))
  effect(() => void log.push(`effect ${name}`))
  onCleanup(() => log.push(`cleanup ${name}`))
  const el = template(`<p>${name}</p>`)() as Element
  return el
}
const home = (...hrefs: string[]) => () => () => el(`<nav>${hrefs.map((h) => `<a href="${h}">${h}</a>`).join(' ')}</nav>`)

beforeEach(() => {
  document.body.innerHTML = '<div id="app"></div>'
  history.replaceState(null, '', '/')
})
afterEach(() => {
  dispose?.()
  vi.useRealTimers()
  delete (navigator as any).connection
})

describe('speculate', () => {
  it('hover builds the page detached; the click commits it: one load, mount and effects at the commit', async () => {
    const log: string[] = []
    const load = vi.fn(async ({ params }: any) => (await wait(5), { id: params.id }))
    const r = speculate(router, { '/': page(home('/p/1')), '/p/:id': page(traced(log, 'product'), { load, speculate: true }) })
    dispose = render(r, document.getElementById('app')!)
    await settle()
    hover('/p/1')
    await settle()
    expect(log).toEqual(['setup product {"id":"1"}']) // built, not mounted, no effect
    expect(load).toHaveBeenCalledTimes(1)
    link('/p/1').click()
    await settle()
    expect(app()).toBe('product')
    expect(log).toEqual(['setup product {"id":"1"}', 'mount product true', 'effect product'])
    expect(load).toHaveBeenCalledTimes(1)
  })

  it('a route without speculate is left to the router; a link to it never builds', async () => {
    const log: string[] = []
    const r = speculate(router, { '/': page(home('/a', '/b')), '/a': page(traced(log, 'a')), '/b': page(traced(log, 'b'), { speculate: true }) })
    dispose = render(r, document.getElementById('app')!)
    await settle()
    hover('/a')
    hover('/b')
    await settle()
    expect(log).toEqual(['setup b null'])
  })

  it('at most two held trees: the least recently used is disposed', async () => {
    const log: string[] = []
    const r = speculate(router, { '/': page(home('/p/1', '/p/2', '/p/3')), '/p/:id': page(traced(log, 'p'), { load: ({ params }) => params.id, speculate: true }) })
    dispose = render(r, document.getElementById('app')!)
    await settle()
    for (const h of ['/p/1', '/p/2', '/p/3']) hover(h), await settle()
    expect(log).toEqual(['setup p "1"', 'setup p "2"', 'setup p "3"', 'cleanup p'])
    // /p/1 went: its click builds afresh; /p/3 is still held
    link('/p/1').click()
    await settle()
    expect(log.slice(4)).toEqual(['setup p "1"', 'mount p true', 'effect p'])
  })

  it('the held page is built under its layout: it injects what the layout provides', async () => {
    const T = Symbol()
    let layouts = 0
    const Shell = () => (layouts++, provide(T, 'from layout'), el('<main><a href="/s/b">b</a>[<qat-outlet></qat-outlet>]</main>'))
    const Page = () => (props: { data: unknown }) => el(`<p>${inject(T, 'none')}:${props.data}</p>`)
    history.replaceState(null, '', '/s/a')
    const r = speculate(router, { '/s': layout(() => Shell, { '/a': page(Page, { load: () => 'a' }), '/b': page(Page, { load: () => 'b', speculate: true }) }) })
    dispose = render(r, document.getElementById('app')!)
    await settle()
    expect(app()).toBe('b[from layout:a]')
    hover('/s/b')
    await settle()
    link('/s/b').click()
    await settle()
    expect(app()).toBe('b[from layout:b]')
    expect(layouts).toBe(1)
  })

  it('a held tree is discarded after 30 s', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const log: string[] = []
    const r = speculate(router, { '/': page(home('/p/1')), '/p/:id': page(traced(log, 'p'), { speculate: true }) })
    dispose = render(r, document.getElementById('app')!)
    await vi.advanceTimersByTimeAsync(100)
    hover('/p/1')
    await vi.advanceTimersByTimeAsync(100)
    expect(log).toEqual(['setup p null'])
    await vi.advanceTimersByTimeAsync(30_000)
    expect(log).toEqual(['setup p null', 'cleanup p'])
  })

  it('nothing is built on saveData, and a change to saveData discards what is held', async () => {
    const conn = Object.assign(new EventTarget(), { saveData: true, effectiveType: '4g' })
    ;(navigator as any).connection = conn
    const log: string[] = []
    const r = speculate(router, { '/': page(home('/p/1', '/p/2')), '/p/:id': page(traced(log, 'p'), { speculate: true }) })
    dispose = render(r, document.getElementById('app')!)
    await settle()
    hover('/p/1')
    await settle()
    expect(log).toEqual([])
    conn.saveData = false
    hover('/p/2')
    await settle()
    expect(log).toEqual(['setup p null'])
    conn.effectiveType = '2g'
    conn.dispatchEvent(new Event('change'))
    expect(log).toEqual(['setup p null', 'cleanup p'])
  })
})
