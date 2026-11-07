// SPDX-License-Identifier: MIT
/**
 * `<Head>` on the server (a server build resolves `@qatjs/head` here): its elements are collected
 * for the request instead of moving into `document.head`; `headHTML()` writes the winners — one
 * `title`, `meta` by name/property, `link` by rel + href, the last mounted winning — marked
 * `data-qat-head` so the browser's `<Head>` takes them over on resume.
 */
import { current } from './context'
import { type SNode, serialize } from './dom'

export const head: unknown[] = []

export function Head(props: { children?: () => unknown }): null {
  current()?.head.push([props.children?.()].flat(9).filter((n: any) => n?.nodeType === 1) as SNode[])
  return null
}

export const headKey = (e: { localName: string; getAttribute(k: string): string | null }): string | null | undefined =>
  (({ title: 't', meta: e.getAttribute('name') ?? e.getAttribute('property'), link: e.getAttribute('rel')! + e.getAttribute('href') }) as Record<string, string | null>)[e.localName]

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
