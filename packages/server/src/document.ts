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
 */
export const BOOT = `(()=>{const q=[];self.__qatq=q;const h=e=>{const r=self.__qatr;if(!r||r(e.target)){q.push(e);e.stopImmediatePropagation();(e.type=="click"||e.type=="submit")&&e.preventDefault()}};for(const t of["click","input","change","keydown","submit"])addEventListener(t,h,true)})()`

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
