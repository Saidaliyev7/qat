// @vitest-environment happy-dom
// @qatjs/core/version/live (11b B2 level 1, D302): the switch decided from versions.json — refused, with
// the reason, when a running component's state changed, the runtime or the route table changed, a
// running api operation changed, or a changed module is held by nothing a switch re-creates; and the
// state a re-created component keeps (by name and kind). The switch itself runs in Chrome:
// examples/shop/e2e/version.spec.js.
import { describe, expect, it } from 'vitest'

const meta = document.createElement('meta')
meta.name = 'qat-version'
meta.content = 'aaaaaaaaaaaa'
document.head.append(meta)
const { hot, refusal, status } = await import('../src/version-live')

const entry = (id: string, o: any = {}) => ({
  id,
  chunks: ['assets/qat-AAAAAAAA.js', `assets/page-${id.slice(0, 8)}.js`],
  modules: { 'src/page.qx': `assets/page-${id.slice(0, 8)}.js`, 'src/stores/s.js': 'assets/store-SSSSSSSS.js', ...o.modules },
  routes: ['/', '/a'],
  components: { 'src/page.qx#Page': 'sig1', ...o.components },
  stores: { 'src/stores/s.js#s': { version: 1, fields: {}, migrate: [] } },
  api: { 'orders.create': 'h1', ...o.api },
  live: { aaaaaaaaaaaa: ['x'] },
  ...o.top,
})
const v = (now: any) => ({ current: now, previous: [entry('aaaaaaaaaaaa')] })

describe('@qatjs/core/version/live: when a newer build is switched in', () => {
  it('a changed page whose state is the same: allowed', () => {
    expect(status.running).toBe('aaaaaaaaaaaa')
    expect(refusal(v(entry('bbbbbbbbbbbb')))).toBe(null)
    // (an added api operation is fine)
    expect(refusal(v(entry('bbbbbbbbbbbb', { api: { 'orders.list': 'h9' } })))).toBe(null)
  })
  it('refused, with the reason', () => {
    expect(refusal(v(entry('bbbbbbbbbbbb', { components: { 'src/page.qx#Page': 'sig2' } })))).toBe('src/page.qx#Page: its state changed')
    expect(refusal(v(entry('bbbbbbbbbbbb', { top: { chunks: ['assets/qat-ZZZZZZZZ.js'] } })))).toBe('the runtime changed')
    expect(refusal(v(entry('bbbbbbbbbbbb', { top: { routes: ['/', '/a', '/b'] } })))).toBe('the route table changed')
    expect(refusal(v(entry('bbbbbbbbbbbb', { api: { 'orders.create': 'h2' } })))).toBe('the api operation orders.create changed')
    expect(refusal(v(entry('bbbbbbbbbbbb', { modules: { 'src/util.js': 'assets/util-22222222.js' } })))).toBe(null)
    const helper = v(entry('bbbbbbbbbbbb', { modules: { 'src/util.js': 'assets/util-22222222.js' } }))
    helper.previous[0].modules['src/util.js'] = 'assets/util-11111111.js'
    expect(refusal(helper)).toBe('src/util.js changed, and no component or store a switch re-creates holds it')
    expect(refusal(v(entry('bbbbbbbbbbbb', { top: { live: {} } })))).toMatch(/nothing to switch/)
    expect(refusal({ current: entry('bbbbbbbbbbbb'), previous: [entry('cccccccccccc')] })).toMatch(/not among the ones versions.json keeps/)
  })
  it('a server-rendered build (12 A1, D310): a changed module whose markup changed is refused; one whose markup is the same is not', () => {
    const page = (m: string) => ({ top: { markup: { 'src/page.qx': m } } })
    const resumed = { current: entry('bbbbbbbbbbbb', page('m1')), previous: [entry('aaaaaaaaaaaa', page('m1'))] }
    expect(refusal(resumed)).toBe(null)
    resumed.current.markup['src/page.qx'] = 'm2'
    expect(refusal(resumed)).toBe('src/page.qx: its markup changed')
  })
  it('a component behind its wrapper: a state kept by name while its kind is the same', () => {
    let n = 0
    const Page = hot.c('src/x.qx', 'X', () => {
      const a = hot.s('a', 'number', () => ++n)
      const b = hot.s('b', 'string', () => 'b' + ++n)
      return document.createTextNode(`${a} ${b}`)
    })
    const host = document.createElement('div')
    host.append(...(Page({}) as Node[]))
    expect(host.textContent).toBe('1 b2')
  })
})
