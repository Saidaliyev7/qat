// The docs site's plugin (listed in package.json "qat.plugins"; a Rollup/Vite plugin, so it runs in
// `qat dev` and in `qat compress` alike). The content stays Markdown in the repository's docs/; this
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
//
// In `qat compress` the JSON and the playground files are emitted as hashed assets; in `qat dev`
// this plugin serves them under /@docs/.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, extname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { renderPage } from './markdown.js'

const here = import.meta.dirname
const site = join(here, '..')
const DOCS = join(site, '../../docs')
const require = createRequire(join(site, 'package.json'))
const pkgDir = (name) => dirname(require.resolve(name + '/package.json'))

/** the sidebar: groups in reading order; a page not listed here goes to the last group */
export const GROUPS = [
  ['start', ['README', 'reactivity', 'components', 'styling', 'tsx']],
  ['data', ['state', 'load', 'form', 'router', 'head']],
  ['tooling', ['dev', 'compress', 'server', 'migrate', 'federation']],
  ['reference', ['runtime', 'security', 'browsers', 'scale']],
]

/** every page of docs/, rendered (cached per file version) */
const cache = new Map()
export function readDocs(dir = DOCS) {
  const files = readdirSync(dir).filter((f) => extname(f) === '.md').sort()
  const slugs = new Set(files.map((f) => f.slice(0, -3)))
  const listed = GROUPS.flatMap(([, s]) => s)
  const order = [...listed.filter((s) => slugs.has(s)), ...[...slugs].filter((s) => !listed.includes(s))]
  return order.map((slug) => {
    const file = join(dir, slug + '.md')
    const key = file + statSync(file).mtimeMs
    if (!cache.has(key)) cache.set(key, { slug, group: GROUPS.find(([, s]) => s.includes(slug))?.[0] ?? GROUPS.at(-1)[0], ...renderPage(readFileSync(file, 'utf8'), { pages: slugs }) })
    return cache.get(key)
  })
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
  const compiler = join(pkgDir('@qat/compiler'), 'dist/browser')
  const toolchain = join(pkgDir('@qat/toolchain'), 'dist/browser')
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
  const { compile } = await import('@qat/compiler')
  const { auditImports, convert, importsOf } = await import(pathToFileURL(join(pkgDir('@qat/toolchain'), 'src/migrate.js')).href) // (a URL: import() of C:\… fails on Windows)
  const qx = compile(QX_SAMPLE, { filename: 'playground.qx' })
  const file = 'Orders.jsx'
  return {
    qx: { source: QX_SAMPLE, code: qx.code, diagnostics: qx.diagnostics },
    react: { source: REACT_SAMPLE, tsx: convert(REACT_SAMPLE, { file, to: 'tsx' }), qx: convert(REACT_SAMPLE, { file, to: 'qx' }), audit: auditImports(importsOf(REACT_SAMPLE, file)) },
  }
}

/** @returns {any} */
export default function docs() {
  let command = 'serve'
  /** emitted assets, once per build */
  let emitted = null
  return {
    name: 'qat-docs',
    configResolved(config) {
      command = config.command
    },
    buildStart() {
      emitted = null
    },
    resolveId(id) {
      if (id === '~docs' || id.startsWith('~docs/')) return '\0' + id
      return null
    },
    async load(id) {
      if (!id.startsWith('\0~docs')) return null
      const what = id.slice('\0~docs'.length).replace(/^\//, '')
      const pages = readDocs()
      if (what === '') {
        const index = pages.map(({ slug, title, group, toc }) => ({ slug, title, group, toc }))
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
        return `export default ${JSON.stringify({ slug: p.slug, title: p.title, description: p.description, html: p.html })}\n`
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
        if (path === 'search.json') return res.writeHead(200, { 'content-type': types['.json'] }).end(JSON.stringify(searchIndex(readDocs())))
        const f = Object.values(playFiles()).find(([name]) => path === 'play/' + name)
        if (!f) return next()
        res.writeHead(200, { 'content-type': types[extname(f[1])], 'cache-control': 'no-cache' }).end(readFileSync(f[1]))
      })
    },
  }
}
