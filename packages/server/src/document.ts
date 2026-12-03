// SPDX-License-Identifier: MIT
/**
 * The page around the app (DESIGN.md §4): the client build's index.html with the app's markup in
 * its container, `<Head>`'s winners, the route's stylesheets and module preloads, the event-queue
 * bootstrap, the state, and the module scripts made `async` so they run while data still streams.
 */

/**
 * The event queue (inline, first in <head>): until the element an event targets is resumed,
 * `click/input/change/keydown/submit` are queued (clicks and submits prevented) and replayed by
 * `@qatjs/resume`. `__qatr(target)` (set by resume) says whether a target is not resumed yet.
 *
 * It stops holding events when the page's JavaScript will not take them: a script that did not
 * load (its `error`, which does not bubble: seen here on its way down) or one that threw (the
 * window's `error`), before resume has run. Until then every click on the page was prevented, a
 * link's and a form's too, for as long as the page stayed open — with the app's module gone from
 * the server, or failing as it started, nothing on a page the server had rendered whole could be
 * followed. From then on the browser does what it does without JavaScript: a link navigates, a
 * form posts (what was queued stays queued: a resume that still ends replays it).
 */
export const BOOT = `(()=>{const q=[];self.__qatq=q;let d;const h=e=>{const r=self.__qatr;if(r?r(e.target):!d){q.push(e);e.stopImmediatePropagation();(e.type=="click"||e.type=="submit")&&e.preventDefault()}};for(const t of["click","input","change","keydown","submit"])addEventListener(t,h,true);addEventListener("error",e=>{d||=(e.target.localName||"script")=="script"},true)})()`

/**
 * The build a page's shell belongs to: the `<meta name="qat-version">` `qatjs compress` writes into
 * the index.html of an app with server-rendered routes (and of one that uses `@qatjs/core/version`,
 * which reads the same). Undefined: a shell that names none (a dev page, one written by hand, a
 * build made before the mark was written).
 */
export const buildOf = (template: string): string | undefined => {
  const meta = /<meta\s[^>]*?name=["']?qat-version["']?[^>]*>/i.exec(template)?.[0]
  return (meta && /\scontent=["']?([^"'\s>]+)/i.exec(meta)?.[1]) || undefined
}

/**
 * Is the server's code of another build than its template (then: that build's id)? What such a
 * server renders is not what the template's JavaScript resumes: that claims the server's nodes by
 * the shape of its own templates and takes the loads' values by their position — a page one build
 * rendered and the other resumed stayed on the page twice, once dead, and a load took the value of
 * the one that stood at its position before. `build` is the server's (`createHandler`'s option);
 * without it, or with a template that names no build, nothing is compared.
 */
export const skewed = (o: { build?: string; template?: string }): string | undefined => {
  const shell = o.build && o.template ? buildOf(o.template) : undefined
  return shell && shell !== o.build ? shell : undefined
}

export interface PageParts {
  /** the app's markup (the container's content) */
  app: string
  /** the container's id */
  root: string
  head: string
  /** stylesheet hrefs */
  css: string[]
  /** module URLs to preload */
  preload: string[]
  /** the state (JSON, already safe for <script>) */
  state: string
  /** extra <head> markup (collected <style>s) */
  extra?: string
}

const escAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;')

/** split the page into what is sent first and the closing tags (sent after the streamed data) */
export function page(template: string, p: PageParts): [string, string] {
  let html = template
  // <Head>: its winners replace the template's own of the same key (one title; meta by name)
  if (/<title[\s>]/i.test(p.head)) html = html.replace(/<title[\s>][\s\S]*?<\/title>/i, '')
  for (const m of p.head.matchAll(/<meta\s[^>]*?(?:name|property)="([^"]+)"/g)) html = html.replace(new RegExp(`<meta\\s[^>]*?(?:name|property)=["']?${m[1].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}["']?[^>]*>`, 'i'), '')
  // module scripts move to the end of <body>, async (a module script waits for the end of parsing otherwise)
  const scripts: string[] = []
  html = html.replace(/<script\b(?=[^>]*\btype=["']?module["']?)(?=[^>]*\bsrc=)[^>]*><\/script>/gi, (s) => (scripts.push(s.replace(/<script\b/i, '<script async')), ''))
  // (a module's integrity, from the build's import map: a preload without it would not be used)
  let sri: Record<string, string> = {}
  try {
    sri = JSON.parse(/<script type="importmap"[^>]*>([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '{}').integrity ?? {}
  } catch {
    // (no import map)
  }
  const links = p.css.map((h) => `<link rel="stylesheet" href="${escAttr(h)}">`).join('') + p.preload.filter((h) => !html.includes(`href="${h}"`)).map((h) => `<link rel="modulepreload" href="${escAttr(h)}"${sri[h] ? ` integrity="${sri[h]}"` : ''}>`).join('')
  // (a function: a `$` in the head — a title's "$$100", `$&`, `$'` — is text, not a replacement pattern)
  html = html.replace(/<\/head>/i, () => `<script>${BOOT}</script>${p.head}${links}${p.extra ?? ''}</head>`)
  const re = new RegExp(`(<([\\w-]+)[^>]*\\bid=["']?${p.root}["']?[^>]*>)\\s*(</\\2>)`, 'i')
  if (!re.test(html)) html = html.replace(/<body[^>]*>/i, (b) => `${b}<div id="${p.root}"></div>`)
  html = html.replace(re, (_, open, _tag, close) => open + p.app + close)
  const end = html.search(/<\/body>/i)
  const head = end < 0 ? html : html.slice(0, end)
  const tail = end < 0 ? '' : html.slice(end)
  return [`${head}<script type="qat/state" id="qat-state">${p.state}</script>${scripts.join('')}`, tail]
}

export const dataChunk = (id: string | number, json: string) => `<script type="qat/data" for="${id}" id="qat-d${id}">${json}</script>`
