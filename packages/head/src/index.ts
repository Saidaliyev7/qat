// SPDX-License-Identifier: MIT
/**
 * `<Head>` (fix prompt A8): `<Head><title>…</title><meta name="description" content={…} /></Head>`.
 * Its elements move into `document.head`, reactive as anywhere else. Deduplicated by key — `title`
 * is single, `meta` by `name`/`property`, `link` by all its attributes — with a stack per key: the
 * deepest (latest) mounted `<Head>` wins, and unmounting restores the previous element (or the
 * page's own). `head` holds the stacks, for a future string renderer to serialize.
 */
import { onCleanup, onMount } from '@qatjs/core'

/** the dedupe key: title, meta by name/property, a link by all it says; undefined: no dedupe */
// (a key is its kind's own — the title's a number, a link's a symbol: <meta name="t"> had the
// title's key, and one removed the other, D367)
// (a link's key is the link as written, so the same link twice is one and any other is its own:
// by rel + href, `x-default` and `en` naming one address, an icon in two sizes and a stylesheet
// for two media were one key, and the later took the earlier out — D374; and it is fewer bytes)
const keyOf = (e: Element): unknown =>
  (({ TITLE: 1, META: e.getAttribute('name') ?? e.getAttribute('property'), LINK: Symbol.for(e.outerHTML) }) as Record<string, unknown>)[e.tagName]

/**
 * Every mounted `<Head>`, in mount order, as `[anchor, elements]`; the first entry is the page's own
 * keyed elements. For each key the last element whose `<Head>` is in the document wins (one inside
 * a hidden `keep` page drops out until it is shown again).
 */
export const head: [Node, Element[]][] = []

/** put the winners in document.head — after the current update, so pages it moved count */
const refresh = () => {
  const win = new Map<unknown, Element>()
  for (const [a, els] of head) for (const e of els) e.remove(), a.isConnected && win.set(keyOf(e) ?? e, e)
  document.head.append(...win.values())
}

export function Head(props: { children?: () => unknown }): Node {
  head[0] ??= [document, [...document.head.children].filter(keyOf)]
  // elements only (whitespace text between them is dropped)
  const entry: [Node, Element[]] = [new Comment(), [props.children?.()].flat(9).filter((n: any) => n?.tagName) as Element[]]
  head.push(entry)
  // (at mount: once its anchor is in the document, also for a page built ahead, detached)
  onMount(refresh)
  onCleanup(() => {
    head.splice(head.indexOf(entry), 1)
    entry[1].forEach((e) => e.remove())
    queueMicrotask(refresh)
  })
  return entry[0]
}
