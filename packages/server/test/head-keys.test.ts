// The server's <Head> keys (as @qatjs/head's, D374): a key is its kind's own, and a link's is its
// parts apart — `<meta name="t">` had the title's key, and two languages of one address were one link.
import { describe, expect, it } from 'vitest'
import { headKey, winners } from '../src/head'

const el = (localName: string, attrs: Record<string, string> = {}) => ({ localName, getAttribute: (k: string) => attrs[k] ?? null }) as any

describe('@qatjs/server/head: keys', () => {
  it('a title, a meta named t and a link are three', () => {
    const els = [el('title'), el('meta', { name: 't', content: 'x' }), el('link', { rel: 't' })]
    expect(new Set(els.map(headKey)).size).toBe(3)
    expect(winners([els])).toHaveLength(3)
  })
  it('links that differ in hreflang, sizes or media are kept; the same link twice is one; a meta without a name has no key', () => {
    const links = [
      el('link', { rel: 'alternate', hreflang: 'x-default', href: '/a' }), el('link', { rel: 'alternate', hreflang: 'en', href: '/a' }),
      el('link', { rel: 'icon', sizes: '16x16', href: '/i.png' }), el('link', { rel: 'icon', sizes: '32x32', href: '/i.png' }),
      el('link', { rel: 'a', href: 'bc' }), el('link', { rel: 'ab', href: 'c' }),
      el('link', { rel: 'canonical', href: '/a' }), el('link', { rel: 'canonical', href: '/a' }),
    ]
    expect(winners([links])).toHaveLength(7)
    expect(headKey(el('meta', { charset: 'utf-8' }))).toBeNull()
  })
})
