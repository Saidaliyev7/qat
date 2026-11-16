// The page around the app: what <Head> gives is text, whatever characters it holds.
import { describe, expect, it } from 'vitest'
import { page } from '../src/document'
import { page as route, resolve, router } from '@qatjs/router/server'

const template = '<html><head><title>t</title></head><body><div id="app"></div></body></html>'

describe('page()', () => {
  it("a `$` in the head is text: $$, $& and $' are not replacement patterns", () => {
    const head = "<title>Win $$100, $& and $' and $`</title>"
    const [first, last] = page(template, { app: '<p>x</p>', root: 'app', head, css: [], preload: [], state: '{}' })
    expect(first).toContain(head + '</head>')
    expect(first.match(/<body>/g)).toHaveLength(1)
    expect(first).toContain('<div id="app"><p>x</p></div>')
    expect(last).toBe('</body></html>')
  })
})

describe('the server router', () => {
  const C = () => null
  const app = router({ '/u/:id': route(() => C), '/v1.0/x': route(() => C), '*': route(() => C) })
  const pathOf = async (p: string) => (await resolve(app, new URL('http://h' + p), new AbortController().signal))?.route.path
  it('a malformed %-escape is the * route, not a 500', async () => {
    expect(await pathOf('/u/%E0%A4%A')).toBe('*')
    expect(await pathOf('/u/a%20b')).toBe('/u/:id')
  })
  it('a load that fails into its catch page: the error’s own status, else 500', async () => {
    const gone = router({
      '/p/:id': route(() => C, { load: ({ params }) => Promise.reject(Object.assign(new Error('no such product'), params.id === 'x' ? {} : { status: 404 })), catch: () => C }),
    })
    const statusOf = async (p: string) => (await resolve(gone, new URL('http://h' + p), new AbortController().signal))?.status
    expect(await statusOf('/p/9')).toBe(404)
    expect(await statusOf('/p/x')).toBe(500)
  })
  it('a path that is no route’s is missing: the * route’s, or none at all', async () => {
    const { missing } = await import('@qatjs/router/server')
    const at = (p: string) => missing(app, new URL('http://h' + p))
    expect([at('/u/7'), at('/nope'), at('/v1.0/x')]).toEqual([false, true, false])
    expect(missing(router({ '/a': route(() => C) }), new URL('http://h/b'))).toBe(true)
  })
  it("a path's characters are literal", async () => {
    expect(await pathOf('/v1X0/x')).toBe('*')
    expect(await pathOf('/v1.0/x')).toBe('/v1.0/x')
  })
})
