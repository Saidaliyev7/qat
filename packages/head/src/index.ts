/**
 * `<Head>` (fix prompt A8): `<Head><title>…</title><meta name="description" content={…} /></Head>`.
 * Its elements move into `document.head`, reactive as anywhere else. Deduplicated by key — `title`
 * is single, `meta` by `name`/`property`, `link` by `rel` + `href` — with a stack per key: the
 * deepest (latest) mounted `<Head>` wins, and unmounting restores the previous element (or the
 * page's own). `head` holds the stacks, for a future string renderer to serialize.
 */
import { onCleanup } from 'qat'

/** the dedupe key: title, meta by name/property, link by rel + href; null: no dedupe */
const keyOf = (e: Element, t = e.tagName, a = (n: string) => e.getAttribute(n)) =>
  t == 'TITLE' ? t : t == 'META' ? t + (a('name') ?? a('property')) : t == 'LINK' ? t + a('rel') + a('href') : null

/** key → elements, last wins (the first are the page's own, if any); an element without a key is its own key */
export const head = new Map<unknown, Element[]>()

export function Head(props: { children?: () => unknown }): null {
  const h = document.head
  // elements only (whitespace text between them is dropped)
  const els = [props.children?.()].flat(9).filter((n: any): n is Element => n?.tagName)
  const keys = els.map((e) => {
    const key = keyOf(e) ?? e
    let s = head.get(key)
    if (!s) head.set(key, (s = [...h.children].filter((x) => keyOf(x) == key)))
    s.at(-1)?.remove()
    h.append(e)
    s.push(e)
    return key
  })
  onCleanup(() =>
    els.forEach((e, i) => {
      const s = head.get(keys[i])!
      const last = s.at(-1) == e
      s.splice(s.indexOf(e), 1)
      e.remove()
      if (last && s.length) h.append(s.at(-1)!)
    }),
  )
  return null
}
