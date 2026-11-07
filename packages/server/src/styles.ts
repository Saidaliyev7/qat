// SPDX-License-Identifier: MIT
/**
 * `@qatjs/server/styles` (9b B5, D248): a server-rendered page carries its `style:` values. A server
 * writes no style attribute (D132: a strict CSP allows none), so a component whose layout comes
 * from `style:` — a week view's event positions, a grid's column widths — was laid out without it
 * until the browser resumed, and moved. Imported, it records the elements a pass gives a style;
 * once the pass is over, each one still in the page gets `data-qs="n"` and one rule,
 *
 *   [data-qs="3"]:not([style]) { top: 96px; height: 72px }
 *
 * gathered in the page's `<style data-qat-css="qs">` — and never sent inline, so a `style-src
 * 'self'` policy holds: `qatjs compress --static` moves it to a file, and a server's handler wrapped
 * in `withStyles` links it from `/__qat/qs/<rules>.css`, which it answers itself (the rules in the
 * URL, checked against their one shape: no state, any instance of the server answers). The rules
 * stop matching by themselves: resuming sets each element's styles through the CSSOM, which gives
 * it a `style` attribute — nothing to remove, no byte in the browser. A page with no `style:` value
 * is unchanged, byte for byte. Values that could leave a declaration (`;`, braces, `<`) or load
 * something (`url(`) are left to the browser.
 */
import { type Context, current, ext } from './context'
import { SNode } from './dom'

/** the nonce placeholder (`qatjs compress`'s secure.js: a server that sets nonces replaces it per response) */
export const NONCE = '__QAT_CSP_NONCE__'

/** the elements each pass gave a style, in creation order (a pass is synchronous: `current()`) */
const styled = new WeakMap<Context, SNode[]>()
const own = Object.getOwnPropertyDescriptor(SNode.prototype, 'style')!
Object.defineProperty(SNode.prototype, 'style', {
  configurable: true,
  get(this: SNode) {
    const ctx = current()
    // (recorded once: the first time its style is asked for)
    if (ctx && !this._qsSeen) (this._qsSeen = true), (styled.get(ctx) ?? styled.set(ctx, []).get(ctx)!).push(this)
    return own.get!.call(this)
  },
})

const top = (n: SNode) => {
  while (n.parentNode) n = n.parentNode
  return n
}
const SAFE = /^(?!.*url\()[^;{}<>\\]*$/i

/** the page's rules; the elements marked */
export function collect(ctx: Context): string {
  const all = styled.get(ctx)
  if (!all?.length) return ''
  // (the page is the last pass's tree: an earlier pass of a static render, or a branch left out, has another root)
  const page = top(all[all.length - 1])
  let n = 0
  let css = ''
  for (const el of all) {
    if (top(el) !== page) continue
    const decls = [...((own.get!.call(el) as any)._m as Map<string, string>)].filter(([k, v]) => /^-{0,2}[\w-]+$/.test(k) && SAFE.test(v)).map(([k, v]) => `${k}:${v}`)
    if (!decls.length) continue
    el.setAttribute('data-qs', String(++n))
    css += `[data-qs="${n}"]:not([style]){${decls.join(';')}}`
  }
  return css
}

// after the pass, with whatever else plugs in there (`@qatjs/server/form` sets `ext.done` too, before
// or after this module: both run)
const hooks: ((ctx: Context) => void)[] = ext.done ? [ext.done] : []
const done = (ctx: Context) => {
  for (const h of hooks) h(ctx)
  const css = collect(ctx)
    // (the handler writes `<style data-qat-css="${key}">`: the key carries the nonce placeholder, for a
  // server that would rather send it inline with a nonce than wrap its handler)
  if (css) ctx.css.set(`qs" nonce="${NONCE}`, css)
}
Object.defineProperty(ext, 'done', { configurable: true, get: () => done, set: (h: (ctx: Context) => void) => void hooks.push(h) })

/** one page's rules, as `collect` writes them and nothing else */
const RULES = /^(\[data-qs="\d+"\]:not\(\[style\]\)\{-{0,2}[\w-]+:(?!.*url\()[^;{}<>\\]*(;-{0,2}[\w-]+:(?!.*url\()[^;{}<>\\]*)*\})+$/i
const BLOCK = /<style data-qat-css="qs"[^>]*>([\s\S]*?)<\/style>/
/** the longest rules sent in a URL (beyond it, the page is left to the browser, as without this module) */
const MAX = 6000
const b64 = (s: string) => btoa(String.fromCharCode(...new TextEncoder().encode(s))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const unb64 = (s: string) => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)))

/**
 * A server's handler that links a page's `style:` rules instead of sending them inline, and answers
 * the link: `/__qat/qs/<rules>.css` under `base`. What `qatjs compress` writes for a server
 * (dist/server/entry.mjs, the edge adapters) wraps its handler in it.
 * @example export const handler = withStyles(createHandler(options))
 */
export const withStyles =
  (handler: (request: Request) => Promise<Response>, o: { base?: string } = {}) =>
  async (request: Request): Promise<Response> => {
    const at = (o.base ?? '/') + '__qat/qs/'
    const path = new URL(request.url).pathname
    if (path.startsWith(at) && path.endsWith('.css')) {
      let css = ''
      try {
        css = unb64(path.slice(at.length, -4))
      } catch {
        // (not base64: not ours)
      }
      return RULES.test(css) ? new Response(css, { headers: { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'public, max-age=31536000, immutable' } }) : new Response('', { status: 404 })
    }
    const res = await handler(request)
    if (!res.body || !res.headers.get('content-type')?.includes('text/html')) return res
    // (the rules are in <head>: the first chunk the handler sends)
    const reader = res.body.getReader()
    const first = await reader.read()
    if (first.done) return res
    const text = new TextDecoder().decode(first.value)
    const m = BLOCK.exec(text)
    const head = !m ? text : text.replace(m[0], () => (m[1].length > MAX ? '' : `<link rel="stylesheet" href="${at}${b64(m[1])}.css">`))
    const body = new ReadableStream<Uint8Array>({
      start: (c) => c.enqueue(new TextEncoder().encode(head)),
      pull: async (c) => {
        const r = await reader.read()
        r.done ? c.close() : c.enqueue(r.value)
      },
      cancel: (why) => reader.cancel(why),
    })
    return new Response(body, { status: res.status, statusText: res.statusText, headers: res.headers })
  }
