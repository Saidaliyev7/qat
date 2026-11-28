// The docs site's plugin (listed in package.json "qat.plugins"; a Rollup/Vite plugin, so it runs in
// `qatjs dev` and in `qatjs compress` alike). The content stays Markdown in the repository's docs/; this
// turns it into modules at build and dev time:
//
//   ~docs              the page index: slug, title, group, table of contents (the sidebar, the
//                      layouts, prev/next); `doc(slug)` imports one page's HTML (its own chunk)
//   ~docs/page/<slug>  { slug, title, description, html } for one page
//   ~docs/search       the URL of the search index (JSON: every section's heading and text),
//                      fetched on the first use of the search box
//   ~docs/play         the URLs of the playgrounds' worker, compilers and parser .wasm
//   ~docs/samples      the playgrounds' samples with their output, compiled here (Node), so a
//                      playground shows it before its compiler has loaded
//   ~docs/data/<name>  data/benchmark.json, data/agents.json (the benchmark pages)
//   ~docs/home         the landing page's numbers and code, every one read or computed here: the
//                      runtime's size (scripts/size/sizes.json), the server render's p95 (the
//                      scale benchmark's result file), migrate's coverage (examples/docs/data/launch.json),
//                      Bill.qx compiled, the .qx/.tsx pair compiled, a real `qatjs check` finding
//   ~docs/archive      the docs by minor: the previous one's (docs/archive/<minor>/, written by
//                      scripts/docs/archive-docs.mjs when a minor starts) and the current one's,
//                      each page at /v/<minor>/<page>: `paths`, `archived(minor, slug)` (each page its
//                      own chunk: ~docs/archive/page/…, the current one's ~docs/page/…)
//   ~docs/ui           `ui(slug)`: one qat/ui page's data (its own chunk)
//   ~docs/ui/<slug>    { slug, name, add, keys, components, source } for one folder of qat/ui:
//                      each component's props and events from @qatjs/ui's custom-elements.json,
//                      the live example's source (src/ui-examples/<slug>.qx) as a code block
//
// In `qatjs compress` the JSON and the playground files are emitted as hashed assets; in `qatjs dev`
// this plugin serves them under /@docs/.
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, extname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { renderCode, renderPage } from './markdown.js'
import { COMPONENTS } from '../src/data/components.js'
import { KEYS } from './ui-keys.js'
import { copyUI } from '../copy-ui.js'

// (qat/ui, by copy: the site's components are the set's own, fresh at every start)
copyUI()

const here = import.meta.dirname
const site = join(here, '..')
/** a sample as the page shows it: without `i18n-ignore` (the check's mark: it never reaches the output; the samples' text is the demo's, not the site's prose) */
const shown = (/** @type {string} */ src) => src.replace(/ i18n-ignore(?=[\s/>])/g, '')
const DOCS = join(site, '../../docs')
/** the current minor (the qat package's version): its pages are served under /v/<minor>/ too */
const CURRENT = JSON.parse(readFileSync(join(site, '../../packages/qat/package.json'), 'utf8')).version.split('.').slice(0, 2).join('.')
const require = createRequire(join(site, 'package.json'))
const pkgDir = (name) => dirname(require.resolve(name + '/package.json'))

/** the sidebar: groups in reading order; a page not listed here goes to the last group */
export const GROUPS = [
  ['start', ['README', 'reactivity', 'components', 'events', 'styling', 'tsx']],
  ['data', ['state', 'load', 'form', 'router', 'head', 'collaboration', 'secrets', 'vault', 'threat-model']],
  ['backend', ['backend']],
  ['tooling', ['dev', 'debug', 'testing', 'compress', 'optimization', 'server', 'migrate', 'federation']],
  ['reference', ['runtime', 'virtual', 'datagrid', 'security', 'browsers', 'scale']],
]

/**
 * An image of the docs (a file under docs/, the screenshots in docs/assets/): its size from the
 * file's header, and its URL — `/@docs/img/<path>` in `qatjs dev`, a content-hashed
 * `assets/docs/<name>-<h8>.<ext>` in a build (emitted by the page module that shows it).
 */
export function imageOf(src, { dir = DOCS, command = 'serve' } = {}) {
  if (/^[a-z]+:|^\/|\.\.(\/|$)/.test(src) || !/\.(png|webp)$/.test(src)) return null
  const file = join(dir, src)
  if (!existsSync(file)) throw new Error(`docs: ${src}: no such image under docs/`)
  const bytes = readFileSync(file)
  const size = imageSize(bytes)
  if (!size) throw new Error(`docs: ${src}: not a PNG or WebP file`)
  const name = src.replace(/^.*\//, '')
  const fileName = `assets/docs/${name.replace(/\.(\w+)$/, '')}-${createHash('sha256').update(bytes).digest('hex').slice(0, 8)}${extname(name)}`
  return { ...size, file, fileName, url: command === 'build' ? '/' + fileName : '/@docs/img/' + src }
}

/** a PNG's or a WebP's width and height, from its header */
export function imageSize(b) {
  if (b.readUInt32BE(0) === 0x89504e47) return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) }
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WEBP') return null
  const kind = b.toString('ascii', 12, 16)
  if (kind === 'VP8 ') return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff }
  if (kind === 'VP8L') {
    const v = b.readUInt32LE(21)
    return { width: (v & 0x3fff) + 1, height: ((v >> 14) & 0x3fff) + 1 }
  }
  if (kind === 'VP8X') return { width: b.readUIntLE(24, 3) + 1, height: b.readUIntLE(27, 3) + 1 }
  return null
}

/** every page of docs/, rendered (cached per file version) */
const cache = new Map()
export function readDocs(dir = DOCS, { command = 'serve', base = '' } = {}) {
  const files = readdirSync(dir).filter((f) => extname(f) === '.md').sort()
  const slugs = new Set(files.map((f) => f.slice(0, -3)))
  const listed = GROUPS.flatMap(([, s]) => s)
  const order = [...listed.filter((s) => slugs.has(s)), ...[...slugs].filter((s) => !listed.includes(s))]
  return order.map((slug) => {
    const file = join(dir, slug + '.md')
    const key = file + statSync(file).mtimeMs + command + base
    const images = []
    const image = (src) => {
      const img = imageOf(src, { dir, command })
      if (img) images.push(img)
      return img
    }
    if (!cache.has(key)) cache.set(key, { slug, group: GROUPS.find(([, s]) => s.includes(slug))?.[0] ?? GROUPS.at(-1)[0], ...renderPage(readFileSync(file, 'utf8'), { pages: slugs, image, base }), images })
    return cache.get(key)
  })
}

/**
 * The previous minor's docs (docs/archive/<minor>/<slug>.md): the site serves the current docs and
 * those (B3, D303). One minor is archived at a time: the release script replaces it.
 * @param {string} command
 */
export function archives(command, dir = join(DOCS, 'archive')) {
  if (!existsSync(dir)) return []
  return readdirSync(dir).filter((m) => /^\d+\.\d+$/.test(m) && statSync(join(dir, m)).isDirectory()).sort().map((minor) => ({ minor, pages: readDocs(join(dir, minor), { command, base: '/v/' + minor }) }))
}

/** the search index: one entry per section (a page's intro, each h2/h3), text capped */
export function searchIndex(pages) {
  return pages.flatMap((p) => p.sections.map((s) => ({ slug: p.slug, page: p.title, id: s.id, heading: s.heading, text: s.text.slice(0, 1200) })))
}

/**
 * A data file of the benchmark pages: data/<name>.json (QAT_DOCS_DATA=<dir> reads another
 * directory: the e2e suite's fixtures). agents.json is written by the agent benchmark's report
 * script; until then the page shows "results pending".
 */
export function readData(name) {
  const dir = process.env.QAT_DOCS_DATA ? join(site, process.env.QAT_DOCS_DATA) : join(site, 'data')
  if (!/^(benchmark|agents)$/.test(name)) throw new Error(`~docs/data/${name}: no such data file (benchmark, agents)`)
  const file = join(dir, name + '.json')
  if (!existsSync(file)) return name === 'agents' ? { models: [] } : { groups: [], frameworks: [] }
  return JSON.parse(readFileSync(file, 'utf8'))
}

/** the playgrounds' files: [published name, file on disk] */
function playFiles() {
  const compiler = join(pkgDir('@qatjs/compiler'), 'dist/browser')
  const toolchain = join(pkgDir('@qatjs/toolchain'), 'dist/browser')
  return {
    worker: ['play-worker.js', join(site, 'src/play/worker.js')],
    compiler: ['qat-compiler.js', join(compiler, 'qat-compiler.js')],
    migrate: ['qat-migrate.js', join(toolchain, 'qat-migrate.js')],
    wasm: ['oxc-parser.wasm', join(compiler, 'oxc-parser.wasm')],
  }
}

const QX_SAMPLE = `// Edit me: the output and the diagnostics follow as you type.
export default function Counter({ start = 0 }) {
  let count = state(start)
  let double = derived(count * 2)

  return (
    <button on:click={() => count++}>
      {count} × 2 = {double}
    </button>
  )
}

<style>
  button { font: inherit; padding: 0.5em 1em; }
</style>
`
const REACT_SAMPLE = `import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { format } from 'date-fns'
import { Button } from '@mui/material'

export function Orders({ userId }) {
  const [orders, setOrders] = useState([])
  const [query, setQuery] = useState('')
  const shown = useMemo(() => orders.filter((o) => o.title.includes(query)), [orders, query])

  useEffect(() => {
    fetch('/api/users/' + userId + '/orders').then((r) => r.json()).then(setOrders)
  }, [userId])

  return (
    <section className="orders">
      <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Filter" />
      {shown.length === 0 && <p>No orders yet</p>}
      <ul>
        {shown.map((o) => (
          <li key={o.id}>
            <Link to={'/orders/' + o.id}>{o.title}</Link> {format(new Date(o.date), 'PP')}
          </li>
        ))}
      </ul>
      <Button onClick={() => setOrders([])}>Clear</Button>
    </section>
  )
}
`

async function samples() {
  const { compile } = await import('@qatjs/compiler')
  const { auditImports, convert, importsOf } = await import(pathToFileURL(join(pkgDir('@qatjs/toolchain'), 'src/migrate.js')).href) // (a URL: import() of C:\… fails on Windows)
  const qx = compile(QX_SAMPLE, { filename: 'playground.qx' })
  const file = 'Orders.jsx'
  return {
    qx: { source: QX_SAMPLE, code: qx.code, diagnostics: qx.diagnostics },
    react: { source: REACT_SAMPLE, tsx: convert(REACT_SAMPLE, { file, to: 'tsx' }), qx: convert(REACT_SAMPLE, { file, to: 'qx' }), audit: auditImports(importsOf(REACT_SAMPLE, file)) },
  }
}

const REPO = join(site, '../..')
/** the server-render run the landing page quotes (benchmarks/scale: `node measure-ssr.js`) */
const SSR_RESULT = 'benchmarks/scale/results/phase-9a-a1-server.json'

/** the landing page's data: nothing typed, everything read from a result file or compiled here */
export async function homeData() {
  const { compile } = await import('@qatjs/compiler')
  const { convert } = await import(pathToFileURL(join(pkgDir('@qatjs/toolchain'), 'src/migrate.js')).href)
  const read = (f) => readFileSync(join(REPO, f), 'utf8')
  const sample = (f) => shown(readFileSync(join(site, f), 'utf8'))
  const gz = (code) => gzipSync(code).length
  const { sizes } = JSON.parse(read('scripts/size/sizes.json'))
  const size = (prefix) => Object.entries(sizes).find(([k]) => k.startsWith(prefix))[1]
  const ssr = JSON.parse(read(SSR_RESULT))
  const lines = /generated app of \*\*([\d,]+) lines/.exec(read('docs/scale.md'))?.[1]
  const numbers = JSON.parse(read('examples/docs/data/launch.json'))
  // Bill.qx, the hero's component: its compiled output, gzip
  const bill = sample('src/home/Bill.qx')
  const billCode = compile(bill, { filename: 'Bill.qx' }).code
  // the same component in .qx and in .tsx: one compiler, the same output (blank lines aside)
  const qx = sample('samples/Account.qx')
  const tsx = sample('samples/Account.tsx')
  const out = (src, filename) => compile(src, { filename }).code
  const norm = (code) => code.replace(/\n\s*\n/g, '\n')
  const qxCode = out(qx, 'Account.qx')
  const tsxCode = out(tsx, 'Account.tsx')
  // a finding `qatjs check` reports, as it prints it
  const search = sample('samples/Search.qx')
  const found = compile(search, { filename: 'src/Search.qx' }).diagnostics
  const check = [
    '$ qatjs check',
    ...found.flatMap((d) => [`src/Search.qx:${d.line}:${d.col} ${d.severity} ${d.code} ${d.message}`, ...(d.fix ? [`  fix: ${d.fix.message}`] : [])]),
    `1 files, ${found.filter((d) => d.severity === 'error').length} errors, ${found.filter((d) => d.severity === 'warning').length} warnings`,
  ].join('\n')
  // React in, .qx out: qatjs migrate, run here
  const react = sample('samples/Total.jsx')
  const migrated = convert(react, { file: 'Total.jsx', to: 'qx' }).code
  return {
    slug: 'home',
    core: size('qat core'),
    resume: size('@qatjs/resume (server'),
    later: size('@qatjs/resume + /later'),
    ssr: { p95: ssr.p95, p50: ssr.p50, requests: ssr.requests, lines, file: SSR_RESULT },
    migrate: { ...numbers.qat.migrate, file: 'examples/docs/data/launch.json' },
    bill: { html: renderCode(bill, 'jsx Bill.qx'), gzip: gz(billCode) },
    account: { qx: renderCode(qx, 'jsx Account.qx'), tsx: renderCode(tsx, 'tsx Account.tsx'), same: norm(qxCode) === norm(tsxCode), gzip: gz(norm(qxCode)), tsxGzip: gz(norm(tsxCode)) },
    check: { html: renderCode(check, 'sh Terminal'), findings: found.length },
    react: { before: renderCode(react, 'jsx Total.jsx'), after: renderCode(migrated, 'jsx Total.qx') },
  }
}

/** qat/ui's manifest: its modules by folder */
const manifest = () => JSON.parse(readFileSync(join(pkgDir('@qatjs/ui'), 'custom-elements.json'), 'utf8'))

/** one qat/ui page: the folder's components (props, events) and its example's source, highlighted */
export function uiPage(slug) {
  const page = COMPONENTS.find((c) => c.slug === slug)
  const mod = manifest().modules.find((m) => m.path === `components/${slug}/${slug}.qx`)
  if (!page || !mod) return null
  const attrs = (d) => new Set((d.attributes ?? []).map((a) => a.fieldName))
  const components = mod.declarations.map((d) => ({
    name: d.name,
    tag: d.tagName,
    description: d.description ?? '',
    props: d.members.filter((m) => m.kind === 'field').map((m) => ({ name: m.name, type: m.type?.text ?? '', attribute: attrs(d).has(m.name) })),
    events: (d.events ?? []).map((e) => ({ name: e.name, type: e.type?.text ?? '' })),
  }))
  // (shown as it reads in an app after `qatjs add`: the components in ./ui/)
  const source = shown(readFileSync(join(site, 'src/ui-examples', slug + '.qx'), 'utf8')).replace(/'\.\.\/ui\//g, "'./ui/")
  return { slug, name: page.name, add: `qatjs add ${slug}`, keys: KEYS[slug] ?? [], components, source: renderCode(source, 'jsx Example.qx'), addCode: renderCode(`npx qatjs add ${slug}`, 'sh') }
}

/** @returns {any} */
export default function docs() {
  let command = 'serve'
  /** emitted assets, once per build */
  let emitted = null
  /** the images emitted, by file name */
  let emittedImages = new Set()
  return {
    name: 'qat-docs',
    configResolved(config) {
      command = config.command
    },
    buildStart() {
      emitted = null
      emittedImages = new Set()
    },
    resolveId(id) {
      if (id === '~docs' || id.startsWith('~docs/')) return '\0' + id
      return null
    },
    async load(id) {
      if (!id.startsWith('\0~docs')) return null
      const what = id.slice('\0~docs'.length).replace(/^\//, '')
      const pages = readDocs(DOCS, { command })
      if (what === '') {
        const index = pages.map(({ slug, title, group }) => ({ slug, title, group }))
        return [
          `export const groups = ${JSON.stringify(GROUPS.map(([g]) => g))}`,
          `export const pages = ${JSON.stringify(index)}`,
          `const content = {\n${pages.map((p) => `  ${JSON.stringify(p.slug)}: () => import(${JSON.stringify('~docs/page/' + p.slug)}),`).join('\n')}\n}`,
          '/** one page: { slug, title, description, html }, or null when there is no such page */',
          'export const doc = async (slug) => (Object.hasOwn(content, slug) ? (await content[slug]()).default : null)',
          '',
        ].join('\n')
      }
      if (what.startsWith('page/')) {
        const p = pages.find((x) => x.slug === what.slice(5))
        if (!p) return null
        // (its images, beside the assets under their content-hashed names)
        if (command === 'build') for (const img of p.images) if (!emittedImages.has(img.fileName)) emittedImages.add(img.fileName), this.emitFile({ type: 'asset', fileName: img.fileName.replace(/^assets\//, ''), source: readFileSync(img.file) }) // (relative to the build's assets/)
        return `export default ${JSON.stringify({ slug: p.slug, title: p.title, description: p.description, html: p.html, toc: p.toc })}\n`
      }
      if (what === 'archive') {
        // (the current minor's pages too, under its own version: those addresses stay when it is archived)
        // (the current one's from ~docs itself: its pages and their chunks are there already)
        const old = archives(command).flatMap((m) => m.pages.map((p) => ({ minor: m.minor, slug: p.slug })))
        return [
          "import { doc, pages } from '~docs'",
          `const current = ${JSON.stringify(CURRENT)}`,
          `export const paths = [...${JSON.stringify(old)}, ...pages.map((p) => ({ minor: current, slug: p.slug }))]`,
          `const content = {\n${old.map(({ minor, slug }) => `  ${JSON.stringify(minor + '/' + slug)}: () => import(${JSON.stringify(`~docs/archive/page/${minor}/${slug}`)}),`).join('\n')}\n}`,
          '/** one page of a minor: { minor, current, slug, title, description, html }, or null */',
          'export const archived = async (minor, slug) => {',
          '  const d = minor == current ? await doc(slug) : Object.hasOwn(content, minor + "/" + slug) ? (await content[minor + "/" + slug]()).default : null',
          '  return d && { ...d, minor, current: minor == current }',
          '}',
          '',
        ].join('\n')
      }
      if (what.startsWith('archive/page/')) {
        const [minor, slug] = what.slice('archive/page/'.length).split('/')
        const p = archives(command).find((m) => m.minor === minor)?.pages.find((x) => x.slug === slug)
        if (!p) return null
        if (command === 'build') for (const img of p.images) if (!emittedImages.has(img.fileName)) emittedImages.add(img.fileName), this.emitFile({ type: 'asset', fileName: img.fileName.replace(/^assets\//, ''), source: readFileSync(img.file) })
        return `export default ${JSON.stringify({ minor, slug: p.slug, title: p.title, description: p.description, html: p.html })}\n`
      }
      if (what === 'home') return `export default ${JSON.stringify(await homeData())}\n`
      if (what === 'ui') {
        return [
          `const pages = {\n${COMPONENTS.map((c) => `  ${JSON.stringify(c.slug)}: () => import(${JSON.stringify('~docs/ui/' + c.slug)}),`).join('\n')}\n}`,
          '/** one qat/ui page: { slug, name, add, keys, components, source }, or null */',
          'export const ui = async (slug) => (Object.hasOwn(pages, slug) ? (await pages[slug]()).default : null)',
          '',
        ].join('\n')
      }
      if (what.startsWith('ui/')) {
        const data = uiPage(what.slice(3))
        return data && `export default ${JSON.stringify(data)}\n`
      }
      if (what === 'samples') return `export default ${JSON.stringify(await samples())}\n`
      if (what.startsWith('data/')) return `export default ${JSON.stringify(readData(what.slice(5)))}\n`
      if (what === 'search' || what === 'play') {
        if (command !== 'build') {
          if (what === 'search') return `export default '/@docs/search.json'\n`
          return Object.entries(playFiles()).map(([k, [name]]) => `export const ${k} = '/@docs/play/${name}'`).join('\n') + '\n'
        }
        // (hashed assets; the URL is resolved against the chunk at runtime)
        emitted ??= {
          search: this.emitFile({ type: 'asset', name: 'search.json', source: JSON.stringify(searchIndex(pages)) }),
          play: Object.fromEntries(Object.entries(playFiles()).map(([k, [name, file]]) => [k, this.emitFile({ type: 'asset', name, source: readFileSync(file) })])),
        }
        if (what === 'search') return `export default import.meta.ROLLUP_FILE_URL_${emitted.search}\n`
        return Object.entries(emitted.play).map(([k, ref]) => `export const ${k} = import.meta.ROLLUP_FILE_URL_${ref}`).join('\n') + '\n'
      }
      return null
    },
    configureServer(server) {
      const types = { '.js': 'text/javascript', '.wasm': 'application/wasm', '.json': 'application/json' }
      server.middlewares.use('/@docs/', (req, res, next) => {
        // (the path after /@docs/, whether or not the server strips the prefix, as connect does)
        const path = req.url.split('?')[0].replace(/^\/(@docs\/)?/, '')
        if (path.startsWith('img/')) {
          const img = imageOf(decodeURIComponent(path.slice(4)))
          if (!img) return next()
          return res.writeHead(200, { 'content-type': 'image/' + extname(img.file).slice(1), 'cache-control': 'no-cache' }).end(readFileSync(img.file))
        }
        if (path === 'search.json') return res.writeHead(200, { 'content-type': types['.json'] }).end(JSON.stringify(searchIndex(readDocs())))
        const f = Object.values(playFiles()).find(([name]) => path === 'play/' + name)
        if (!f) return next()
        res.writeHead(200, { 'content-type': types[extname(f[1])], 'cache-control': 'no-cache' }).end(readFileSync(f[1]))
      })
    },
  }
}
