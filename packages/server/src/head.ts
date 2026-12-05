// SPDX-License-Identifier: MIT
/**
 * `<Head>` on the server (a server build resolves `@qatjs/head` here): its elements are collected
 * for the request instead of moving into `document.head`; `headHTML()` writes the winners — one
 * `title`, `meta` by name/property, `link` by rel + href (+ hreflang, media, sizes), the last mounted winning — marked
 * `data-qat-head` so the browser's `<Head>` takes them over on resume.
 */
import { current } from './context'
import { type SNode, serialize } from './dom'

export const head: unknown[] = []

export function Head(props: { children?: () => unknown }): null {
  current()?.head.push([props.children?.()].flat(9).filter((n: any) => n?.nodeType === 1) as SNode[])
  return null
}

// (as @qatjs/head's keyOf: a key is its kind's own — `<meta name="t">` had the title's — and a
// link's is its parts apart: two languages of one address, an icon in two sizes, were one, D374)
export const headKey = (e: { localName: string; getAttribute(k: string): string | null }): string | null | undefined => {
  const meta = e.getAttribute('name') ?? e.getAttribute('property')
  return ({ title: 't', meta: meta == null ? meta : 'm ' + meta, link: 'l ' + ['rel', 'href', 'hreflang', 'media', 'sizes'].map((a) => e.getAttribute(a)) } as Record<string, string | null>)[e.localName]
}

/** the winning elements of the request's `<Head>`s, in mount order */
export function winners(entries: SNode[][]): SNode[] {
  const win = new Map<unknown, SNode>()
  for (const els of entries)
    for (const e of els) {
      const k = headKey(e) ?? e
      win.delete(k)
      win.set(k, e)
    }
  return [...win.values()]
}

export const headHTML = (els: SNode[]) =>
  els
    .map((e) => {
      const c = e.cloneNode(true)
      c.setAttribute('data-qat-head', '')
      return serialize(c)
    })
    .join('')
