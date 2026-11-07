// The site's content: content/*.md, rendered to HTML when the site is built or served (never in the
// browser). A plugin listed in package.json "qat.plugins" — a Rollup/Vite plugin, so it runs in
// `qatjs dev` and in `qatjs compress` alike. It gives two kinds of module:
//
//   ~content              `pages` (slug and title of each, in order: the sidebar, the search, the
//                         previous/next links) and `page(slug)`, which imports one page
//   ~content/page/<slug>  { slug, title, description, html, toc } for one page (its own chunk)
//
// A file's name is its order and its address: content/02-writing.md is the second page, at /writing.
// content/01-*.md is the front page, at /. Its first `# heading` is its title, its first paragraph
// its description.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import MarkdownIt from 'markdown-it'

const dir = join(import.meta.dirname, '../content')
const md = new MarkdownIt({ html: false, linkify: true, typographer: true })

/** a heading's text → its id (`Write a page` → `write-a-page`) */
const slugify = (s) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '')

/** the pages, in their files' order */
export function pages() {
  return readdirSync(dir)
    .filter((f) => f.endsWith('.md'))
    .sort()
    .map((f, i) => {
      const text = readFileSync(join(dir, f), 'utf8')
      const slug = i === 0 ? '' : f.replace(/^\d+-/, '').replace(/\.md$/, '')
      return { file: f, slug, title: /^# (.+)$/m.exec(text)?.[1] ?? slug, text }
    })
}

/** one page's HTML (headings with ids), table of contents (h2, h3) and description */
export function render(text) {
  const tokens = md.parse(text, {})
  const toc = []
  let description = ''
  tokens.forEach((t, i) => {
    if (t.type === 'heading_open') {
      const title = tokens[i + 1].content
      const id = slugify(title)
      t.attrSet('id', id)
      if (t.tag === 'h2' || t.tag === 'h3') toc.push({ id, title, level: Number(t.tag[1]) })
    }
    if (!description && t.type === 'paragraph_open') description = tokens[i + 1].content
  })
  return { html: md.renderer.render(tokens, md.options, {}), toc, description }
}

export default function content() {
  return {
    name: 'content',
    resolveId(id) {
      if (id === '~content' || id.startsWith('~content/')) return '\0' + id
    },
    load(id) {
      if (!id.startsWith('\0~content')) return
      const all = pages()
      for (const p of all) this.addWatchFile?.(join(dir, p.file))
      if (id === '\0~content')
        return [
          `export const pages = ${JSON.stringify(all.map(({ slug, title }) => ({ slug, title })))}`,
          `const imports = {\n${all.map((p) => `  ${JSON.stringify(p.slug)}: () => import(${JSON.stringify('~content/page/' + (p.slug || 'index'))}),`).join('\n')}\n}`,
          `/** one page's content, or null */`,
          `export const page = (slug) => (imports[slug] ? imports[slug]().then((m) => m.default) : Promise.resolve(null))`,
        ].join('\n')
      const slug = id.slice('\0~content/page/'.length)
      const p = all.find((x) => (x.slug || 'index') === slug)
      if (!p) return 'export default null'
      return `export default ${JSON.stringify({ slug: p.slug, title: p.title, ...render(p.text) })}`
    },
  }
}
