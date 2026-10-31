// docs/*.md → HTML, at build and dev time (never in the browser): markdown-it, with code
// highlighted by highlight.js into classes (no inline styles: the site's CSP allows none, D134).
// Also each page's title, description, table of contents and the sections the search indexes.
// Pure functions of the Markdown text; plugins/docs.js turns them into modules.
import hljs from 'highlight.js/lib/core'
import bash from 'highlight.js/lib/languages/bash'
import css from 'highlight.js/lib/languages/css'
import ini from 'highlight.js/lib/languages/ini'
import javascript from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import nginx from 'highlight.js/lib/languages/nginx'
import scss from 'highlight.js/lib/languages/scss'
import typescript from 'highlight.js/lib/languages/typescript'
import xml from 'highlight.js/lib/languages/xml'
import MarkdownIt from 'markdown-it'
import { CONCEPTS, colour } from './code.js'

for (const [name, lang] of Object.entries({ bash, css, ini, javascript, json, nginx, scss, typescript, xml })) hljs.registerLanguage(name, lang)
/** a fence's info → the highlight.js language (jsx is .qx: JavaScript with JSX and blocks) */
const LANGS = { js: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript', sh: 'bash', bash: 'bash', html: 'xml', css: 'css', scss: 'scss', json: 'json', ini: 'ini', nginx: 'nginx' }
/** what a fence is called above the code */
const LABELS = { jsx: '.qx', tsx: '.tsx', js: 'JavaScript', ts: 'TypeScript', sh: 'shell', bash: 'shell', html: 'HTML', css: 'CSS', json: 'JSON', ini: '.env', nginx: 'nginx' }

const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** the languages whose names a `state`/`derived`/`load` declares are coloured where read */
const REACTIVE = new Set(['jsx', 'tsx', 'js', 'ts'])

/**
 * One code block, as the design's `Code` draws it: a bar (the file — a fence's second word, else its
 * language — the line count and the reactive names, "Open in the playground" for a whole .qx
 * component, Copy), the numbered lines, and a legend of the names in their concepts' colours.
 * @param {string} source
 * @param {string} infoString the fence's info: `jsx`, `jsx src/Bill.qx`
 */
export function renderCode(source, infoString = '') {
  const [info = '', file] = infoString.trim().split(/\s+/)
  const lang = LANGS[info]
  const highlighted = lang ? hljs.highlight(source, { language: lang, ignoreIllegals: true }).value : escape(source)
  const { html, lines, names } = colour(highlighted, source, { reactive: REACTIVE.has(info) })
  const ids = Object.keys(names)
  const name = file ?? LABELS[info] ?? ''
  const kind = /\.qx$|^\.qx$/.test(name) ? 'qx' : /\.tsx?$|^\.tsx$|^TypeScript$/.test(name) ? 'ts' : 'other'
  // a .qx example can be opened in the playground (the source travels in the URL's #fragment)
  const tryIt = info === 'jsx' && /\bexport default function\b/.test(source) ? `<a class="try" href="/play#src=${encodeSource(source)}">Open in the playground</a>` : ''
  const status = `${lines} ${lines === 1 ? 'line' : 'lines'}${ids.length ? `, ${ids.length} reactive ${ids.length === 1 ? 'name' : 'names'}` : ''}`
  const legend = ids.length ? `<div class="code-legend">${ids.map((id) => `<span><span class="code-dot q-${names[id]}" aria-hidden="true"></span><code>${id}</code> ${CONCEPTS[names[id]]}</span>`).join('')}</div>` : ''
  return (
    `<div class="code">` +
    `<div class="code-bar">${name ? `<span class="code-file"><span class="code-dot code-${kind}" aria-hidden="true"></span>${escape(name)}</span>` : ''}` +
    `<span class="code-status" data-status="${status}">${status}</span>${tryIt}<button type="button" class="code-copy">Copy</button></div>` +
    `<pre tabindex="0"><code class="hljs${lang ? ' language-' + info : ''}">${html}</code></pre>${legend}</div>\n`
  )
}

/** GitHub's heading anchors (the docs link to them: `federation.md#developing-a-remote`) */
export function slugger() {
  const seen = new Map()
  return (text) => {
    const base = text.toLowerCase().trim().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-')
    const n = seen.get(base) ?? 0
    seen.set(base, n + 1)
    return n ? `${base}-${n}` : base
  }
}

/** the page a docs link points at: `router.md#x` → `/router#x`, `./README.md` → `/docs`; null when it leaves docs/ */
export function docHref(href, pages, base = '') {
  const m = /^(?:\.\/)?([\w-]+)\.md(#.*)?$/.exec(href)
  if (!m || (pages && !pages.has(m[1]))) return null
  // (an archived minor's pages link among themselves: `/v/0.9/router`, its README `/v/0.9/README`)
  return (base ? `${base}/${m[1]}` : m[1] === 'README' ? '/docs' : '/' + m[1]) + (m[2] ?? '')
}

/** base64url of UTF-8 text (the playground reads `#src=` with the same encoding) */
export const encodeSource = (s) => Buffer.from(s, 'utf8').toString('base64url')

/** the plain text of inline tokens */
const plain = (tokens) => tokens.map((t) => (t.children ? plain(t.children) : t.type === 'text' || t.type === 'code_inline' ? t.content : t.type === 'softbreak' || t.type === 'hardbreak' ? ' ' : '')).join('')

/**
 * Render one page.
 * @param {string} md the Markdown source
 * @param {{ pages?: Set<string>, image?: (src: string) => { url: string, width: number, height: number } | null, base?: string }} [options]
 *   the slugs of every page (links to others are rewritten); an image's URL and size (without it,
 *   an image is its alt text)
 * @returns {{ title: string, description: string, html: string, toc: { level: number, id: string, text: string }[], sections: { id: string, heading: string, text: string }[] }}
 */
export function renderPage(md, { pages, image, base = '' } = {}) {
  const it = new MarkdownIt({ html: false, linkify: false, typographer: false })
  const slug = slugger()
  const tokens = it.parse(md, {})
  const toc = []
  const sections = [{ id: '', heading: '', text: [] }]
  let title = ''
  let description = ''
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (t.type === 'heading_open') {
      const text = plain(tokens[i + 1].children ?? [])
      const id = slug(text)
      t.attrSet('id', id)
      const level = Number(t.tag.slice(1))
      if (level === 1 && !title) title = text
      if (level === 2 || level === 3) toc.push({ level, id, text }), sections.push({ id, heading: text, text: [] })
    } else if (t.type === 'inline' && tokens[i - 1]?.type !== 'heading_open') {
      const text = plain(t.children ?? [])
      if (!description && tokens[i - 1]?.type === 'paragraph_open' && text.trim()) description = text.replace(/\s+/g, ' ').trim()
      sections[sections.length - 1].text.push(text)
    } else if (t.type === 'fence' || t.type === 'code_block') sections[sections.length - 1].text.push(t.content)
  }
  // links: other pages by route, anything else in the repository as plain text (it is not on the site)
  it.renderer.rules.link_open = (ts, i, opts, env, self) => {
    const href = ts[i].attrGet('href') ?? ''
    if (/^https?:\/\//.test(href)) return ts[i].attrSet('rel', 'noopener'), self.renderToken(ts, i, opts)
    if (href.startsWith('#')) return self.renderToken(ts, i, opts)
    const to = docHref(href, pages, base)
    if (to) return ts[i].attrSet('href', to), self.renderToken(ts, i, opts)
    ts[i].meta = { dropped: true }
    for (let j = i + 1; j < ts.length; j++) if (ts[j].type === 'link_close') {
      ts[j].meta = { dropped: true }
      break
    }
    return `<span class="repo" title="${escape('in the repository: ' + href.replace(/^(\.\.\/)+/, ''))}">`
  }
  it.renderer.rules.link_close = (ts, i, opts, env, self) => (ts[i].meta?.dropped ? '</span>' : self.renderToken(ts, i, opts))
  it.renderer.rules.fence = (ts, i) => renderCode(ts[i].content, ts[i].info)
  // images: a file under docs/ (the screenshots in docs/assets/), resolved by `image` to its URL and
  // its size (width and height on the tag: no layout shift); lazy, since they are below the text
  it.renderer.rules.image = (ts, i) => {
    const t = ts[i]
    const src = t.attrGet('src') ?? ''
    const alt = plain(t.children ?? [])
    const img = image?.(src)
    if (!img) return `<span class="repo" title="${escape('in the repository: ' + src)}">${escape(alt)}</span>`
    return `<img src="${escape(img.url)}" alt="${escape(alt)}" width="${img.width}" height="${img.height}" loading="lazy" decoding="async">`
  }
  it.renderer.rules.table_open = () => '<div class="table" tabindex="0"><table>\n'
  it.renderer.rules.table_close = () => '</table></div>\n'
  const html = it.renderer.render(tokens, it.options, {})
  return {
    title: title || 'Qat',
    description: description.length > 158 ? description.slice(0, 157).replace(/\s+\S*$/, '') + '…' : description,
    html,
    toc,
    sections: sections.map((s) => ({ id: s.id, heading: s.heading, text: s.text.join(' ').replace(/\s+/g, ' ').trim() })).filter((s) => s.heading || s.text),
  }
}
