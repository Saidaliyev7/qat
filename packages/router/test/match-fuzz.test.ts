// The matcher under random tables and paths (D358): a generator, seeded — not a list somebody
// thought of. For any route written with any characters: the table is made and a path is matched
// without a throw; a route with no param matches the path the browser writes for it, and not one
// that differs from it; a param is given back as it was put in.
import { describe, expect, it } from 'vitest'
import { flatten, matchPath } from '../src/match'

/** a seeded generator (mulberry32) */
const rng = (seed: number) => () => {
  seed |= 0
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const WORDS = ['a', 'users', 'haqqımızda', 'səbət', 'v1.0', 'a b', 'c++', '(x)', '[y]', '{z}', 'p|q', '^$', 'a\\b', '50%', 'x?y', 'h#i', '~', '日本', '😀', 'A', 'é', 'é', '.', '..', '...', '+', '$1', 'a-b', 'a_b', '0', "it's", 'a;b', 'a,b', 'a=b', 'a&b', 'a@b', '!', "'", '"', '<', '>', '`', '\t', '%41', '%zz', '%']
const PAGE = (name: string) => ({ _c: name }) as any
const browser = (path: string) => new URL('http://x' + path).pathname

// (twenty thousand pairs: seconds on a laptop, more than five on a slow runner)
describe('the matcher, fuzzed (D358)', { timeout: 120_000 }, () => {
  it('any table is made, any path matched, without a throw: 20,000 random pairs', () => {
    const r = rng(1)
    const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)]
    const junk = () => Array.from({ length: 1 + Math.floor(r() * 12) }, () => (r() < 0.3 ? pick(['/', ':', '*', '**', '%', '\\', '(', ')', '[', ']', '{', '}', '?', '+', '.', '|', '^', '$', '-']) : r() < 0.5 ? pick(WORDS) : String.fromCodePoint(32 + Math.floor(r() * 0x2fff)))).join('')
    for (let i = 0; i < 20_000; i++) {
      const pattern = (r() < 0.8 ? '/' : '') + junk()
      const path = '/' + junk()
      let routes: ReturnType<typeof flatten> = []
      expect(() => (routes = flatten({ [pattern]: PAGE('p'), '*': PAGE('404') })), `flatten ${JSON.stringify(pattern)}`).not.toThrow()
      const star = routes.find((x) => x._path == '*')
      expect(() => matchPath(routes, star, path), `match ${JSON.stringify(pattern)} with ${JSON.stringify(path)}`).not.toThrow()
      let asked = path
      try {
        asked = browser(path)
      } catch {}
      expect(() => matchPath(routes, star, asked)).not.toThrow()
    }
  })
  it('a route with no param matches the path the browser writes for it — and no other: 5,000 routes', () => {
    const r = rng(2)
    const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)]
    // (segments with none of the pattern's own marks, `:` and `*`, and no slash of their own)
    const seg = () => pick(WORDS)
    for (let i = 0; i < 5_000; i++) {
      const segs = Array.from({ length: 1 + Math.floor(r() * 3) }, seg)
      // ('.' and '..' are the URL's own: the browser resolves them away, and no route is asked for by them)
      // (and `?` and `#` end a path: what follows them is no part of any route)
      if (segs.some((s) => s == '.' || s == '..' || /[?#]|%(?![0-9a-f]{2})/i.test(s))) continue
      const path = '/' + segs.join('/')
      const other = '/' + [...segs.slice(0, -1), segs[segs.length - 1] + 'x'].join('/')
      const routes = flatten({ [path]: PAGE('here'), '*': PAGE('404') })
      const star = routes.find((x) => x._path == '*')
      const at = (p: string) => (matchPath(routes, star, p)[0]?._chain[0] as any)?._c
      expect(at(browser(path)), `${JSON.stringify(path)} asked as ${browser(path)}`).toBe('here')
      expect(at(browser(path) + '/'), `${JSON.stringify(path)} with a slash after it`).toBe('here')
      expect(at(browser(other)), `${JSON.stringify(path)} asked as ${browser(other)}`).toBe('404')
      expect(at(browser(path).replace(/%../g, (x) => x.toLowerCase()))).toBe('here')
    }
  })
  it('a param is given back as it was put in, whatever it holds: 5,000 values', () => {
    const r = rng(3)
    const routes = flatten({ '/users/:id': PAGE('user'), '/files/:dir/:name': PAGE('file'), '/docs/**': PAGE('docs'), '*': PAGE('404') })
    const star = routes.find((x) => x._path == '*')
    const text = () => Array.from({ length: 1 + Math.floor(r() * 8) }, () => (r() < 0.4 ? WORDS[Math.floor(r() * WORDS.length)] : String.fromCodePoint(33 + Math.floor(r() * 0x2fff)))).join('')
    for (let i = 0; i < 5_000; i++) {
      const [a, b] = [text(), text()]
      // (a segment that is '.' or '..' is the URL's own, and a lone surrogate has no escape)
      if ([a, b].some((s) => s == '.' || s == '..' || /[\ud800-\udfff]/.test(s))) continue
      const one = matchPath(routes, star, browser('/users/' + encodeURIComponent(a)))
      expect([(one[0]?._chain[0] as any)?._c, one[1].id], JSON.stringify(a)).toEqual(['user', a])
      const two = matchPath(routes, star, browser(`/files/${encodeURIComponent(a)}/${encodeURIComponent(b)}`))
      expect([(two[0]?._chain[0] as any)?._c, two[1]], JSON.stringify([a, b])).toEqual(['file', { dir: a, name: b }])
      const rest = matchPath(routes, star, browser(`/docs/${encodeURIComponent(a)}/${encodeURIComponent(b)}`))
      expect([(rest[0]?._chain[0] as any)?._c, rest[1].rest], JSON.stringify([a, b])).toEqual(['docs', `${a}/${b}`])
    }
  })
  it('a * that is not the whole route or its /** end is a character: /a*b matched /b, and /x/**/y stopped the app as its table was made', () => {
    const routes = flatten({ '/a*b': PAGE('star'), '/x/**/y': PAGE('mid'), '/files/*': PAGE('one'), '/docs/**': PAGE('rest'), '*': PAGE('404') })
    const star = routes.find((x) => x._path == '*')
    const at = (p: string) => (matchPath(routes, star, p)[0]?._chain[0] as any)?._c
    expect([at('/a*b'), at('/b'), at('/aab'), at('/x/**/y'), at('/x/y'), at('/files/*'), at('/files'), at('/docs/a/b'), at('/docs'), at('/nope')]).toEqual(['star', '404', '404', 'mid', '404', 'one', '404', 'rest', 'rest', '404'])
  })
})
