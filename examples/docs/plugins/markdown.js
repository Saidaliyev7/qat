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

for (const [name, lang] of Object.entries({ bash, css, ini, javascript, json, nginx, scss, typescript, xml })) hljs.registerLanguage(name, lang)
/** a fence's info → the highlight.js language (jsx is .qx: JavaScript with JSX and blocks) */
const LANGS = { js: 'javascript', jsx: 'javascript', ts: 'typescript', tsx: 'typescript', sh: 'bash', bash: 'bash', html: 'xml', css: 'css', scss: 'scss', json: 'json', ini: 'ini', nginx: 'nginx' }
/** what a fence is called above the code */
const LABELS = { jsx: '.qx', tsx: '.tsx', js: 'JavaScript', ts: 'TypeScript', sh: 'shell', bash: 'shell', html: 'HTML', css: 'CSS', json: 'JSON', ini: '.env', nginx: 'nginx' }

const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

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

/** the page a docs link points at: `router.md#x` → `/router#x`, `./README.md` → `/`; null when it leaves docs/ */
export function docHref(href, pages) {
  const m = /^(?:\.\/)?([\w-]+)\.md(#.*)?$/.exec(href)
  if (!m || (pages && !pages.has(m[1]))) return null
  return (m[1] === 'README' ? '/' : '/' + m[1]) + (m[2] ?? '')
}

/** base64url of UTF-8 text (the playground reads `#src=` with the same encoding) */
export const encodeSource = (s) => Buffer.from(s, 'utf8').toString('base64url')

/** the plain text of inline tokens */
const plain = (tokens) => tokens.map((t) => (t.children ? plain(t.children) : t.type === 'text' || t.type === 'code_inline' ? t.content : t.type === 'softbreak' || t.type === 'hardbreak' ? ' ' : '')).join('')

/**
 * Render one page.
 * @param {string} md the Markdown source
 * @param {{ pages?: Set<string>, image?: (src: string) => { url: string, width: number, height: number } | null }} [options]
 *   the slugs of every page (links to others are rewritten); an image's URL and size (without it,
 *   an image is its alt text)
 * @returns {{ title: string, description: string, html: string, toc: { level: number, id: string, text: string }[], sections: { id: string, heading: string, text: string }[] }}
 */
export function renderPage(md, { pages, image } = {}) {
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
    const to = docHref(href, pages)
    if (to) return ts[i].attrSet('href', to), self.renderToken(ts, i, opts)
    ts[i].meta = { dropped: true }
    for (let j = i + 1; j < ts.length; j++) if (ts[j].type === 'link_close') {
      ts[j].meta = { dropped: true }
      break
    }
    return `<span class="repo" title="${escape('in the repository: ' + href.replace(/^(\.\.\/)+/, ''))}">`
  }
  it.renderer.rules.link_close = (ts, i, opts, env, self) => (ts[i].meta?.dropped ? '</span>' : self.renderToken(ts, i, opts))
  it.renderer.rules.fence = (ts, i) => {
    const t = ts[i]
    const info = t.info.trim().split(/\s+/)[0]
    const lang = LANGS[info]
    const code = lang ? hljs.highlight(t.content, { language: lang, ignoreIllegals: true }).value : escape(t.content)
    // a .qx example can be opened in the playground (the source travels in the URL's #fragment)
    const tryIt = info === 'jsx' && /\bexport default function\b/.test(t.content) ? `<a class="try" href="/play#src=${encodeSource(t.content)}">Open in the playground</a>` : ''
    const label = LABELS[info] ? `<span class="lang">${LABELS[info]}</span>` : ''
    return `<div class="code">${label || tryIt ? `<div class="code-bar">${label}${tryIt}</div>` : ''}<pre tabindex="0"><code class="hljs${lang ? ' language-' + info : ''}">${code}</code></pre></div>\n`
  }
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
