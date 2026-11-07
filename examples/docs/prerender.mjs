// The site's build: `qatjs compress --static` (package.json#qat.adapter is "static"). Every route is
// `mode: 'static'`, so each one is rendered at build into dist/<route>/index.html (/ →
// dist/index.html, the 404 page → dist/404.html) with its resume state: without JavaScript it is
// the page, with JavaScript the browser resumes it in place (no second copy, no rebuild). This
// file is what the checks share: the route list, the file of a route, the build, `qatjs preview`.
//
//   node prerender.mjs            build (and report the pages)
//   node prerender.mjs --no-build report the dist/ that is there
import { spawn, spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { readDocs } from './plugins/docs.js'
import { COMPONENTS } from './src/data/components.js'

const here = import.meta.dirname
const qat = join(dirname(createRequire(join(here, 'package.json')).resolve('@qatjs/toolchain/package.json')), 'bin/qatjs.js')

/** the base URL the e2e suite serves the site on: its sitemap.xml points there (no host exists yet, D153) */
export const SITE = 'http://localhost:4196'

/** every route of the site: the landing page, one per docs page (README at /docs), qat/ui's pages, the playgrounds, the benchmark pages */
export const routes = () => ['/', ...readDocs().map((p) => (p.slug === 'README' ? '/docs' : '/' + p.slug)), '/ui', ...COMPONENTS.map((c) => '/ui/' + c.slug), '/play', '/play/migrate', '/benchmark', '/agents']

/** the file a route is written to */
export const fileOf = (route) => join(here, 'dist', route === '/' ? 'index.html' : route.slice(1) + '/index.html')

/** `qatjs preview` of dist/ on a free port: { url, close() } */
export async function startPreview(port = 0) {
  const child = spawn(process.execPath, [qat, 'preview', here, '--port', String(port)], { stdio: ['ignore', 'pipe', 'inherit'] })
  const url = await new Promise((resolve, reject) => {
    let out = ''
    child.stdout.on('data', (d) => {
      out += d
      const m = /on (http:\/\/localhost:\d+)/.exec(out)
      if (m) resolve(m[1])
    })
    child.on('exit', (code) => reject(new Error(`qatjs preview exited (${code}): ${out}`)))
  })
  return { url, close: () => new Promise((r) => (child.once('exit', r), child.kill())) }
}

/** `qatjs compress --static`, then the pages it wrote (dist/static.json) */
export async function prerender({ build = true, log = console.log } = {}) {
  if (build) {
    const r = spawnSync(process.execPath, [qat, 'compress', here, '--static', '--site', SITE], { stdio: 'inherit' })
    if (r.status) throw new Error('qatjs compress --static failed')
  }
  const { pages } = JSON.parse(readFileSync(join(here, 'dist/static.json'), 'utf8'))
  const rows = pages.map((p) => {
    const html = readFileSync(join(here, 'dist', p.file))
    return { route: p.path === '*' ? '(404)' : p.path, file: 'dist/' + p.file, bytes: html.length, gzip: gzipSync(html).length }
  })
  log?.(`prerendered ${rows.length} pages:`)
  for (const r of rows) log?.(`  ${r.route.padEnd(16)} ${r.file.padEnd(32)} ${(r.bytes / 1e3).toFixed(1).padStart(6)} kB, ${(r.gzip / 1e3).toFixed(1).padStart(5)} kB gzip`)
  return rows
}

if (process.argv[1] === import.meta.filename) await prerender({ build: !process.argv.includes('--no-build') })
