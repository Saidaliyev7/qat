// Prerender for SEO (the stopgap until Phase 7's `qat compress --static`): `qat compress`, then
// `qat preview`, then every route visited with headless Chrome (Playwright), and the rendered page
// written to dist/<route>/index.html (/ → dist/index.html; the 404 page → dist/404.html).
//
// The written HTML is the app's own output, so it reads without JavaScript; when JavaScript loads,
// the app renders beside it and removes it in the same task (src/boot.js): no hydration, no flash.
//
//   node prerender.mjs            build, prerender, report
//   node prerender.mjs --no-build prerender the dist/ that is there
import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { chromium } from '@playwright/test'
import { readDocs } from './plugins/docs.js'

const here = import.meta.dirname
const qat = join(dirname(createRequire(join(here, 'package.json')).resolve('@qat/toolchain/package.json')), 'bin/qat.js')

/** every route of the site: one per docs page, the playgrounds, the benchmark pages */
export const routes = () => [...readDocs().map((p) => (p.slug === 'README' ? '/' : '/' + p.slug)), '/play', '/play/migrate', '/benchmark', '/agents']

/** the file a route is written to */
export const fileOf = (route) => join(here, 'dist', route === '/' ? 'index.html' : route.slice(1) + '/index.html')

/** `qat preview` of dist/ on a free port: { url, close() } */
export async function startPreview(port = 0) {
  const child = spawn(process.execPath, [qat, 'preview', here, '--port', String(port)], { stdio: ['ignore', 'pipe', 'inherit'] })
  const url = await new Promise((resolve, reject) => {
    let out = ''
    child.stdout.on('data', (d) => {
      out += d
      const m = /on (http:\/\/localhost:\d+)/.exec(out)
      if (m) resolve(m[1])
    })
    child.on('exit', (code) => reject(new Error(`qat preview exited (${code}): ${out}`)))
  })
  return { url, close: () => new Promise((r) => (child.once('exit', r), child.kill())) }
}

/** the rendered page as HTML that works without JavaScript and boots the app with it */
async function snapshot(page, origin) {
  const html = await page.evaluate(() => {
    // form state lives in properties; the snapshot needs it in the markup
    for (const t of document.querySelectorAll('textarea')) t.textContent = t.value
    for (const s of document.querySelectorAll('select')) for (const o of s.options) o.toggleAttribute('selected', o.selected)
    // the visitor's theme is theirs (index.html applies it before the first paint)
    delete document.documentElement.dataset.theme
    return '<!doctype html>\n' + document.documentElement.outerHTML + '\n'
  })
  // (URLs the app made absolute point at the preview server: the site is served from anywhere)
  return html.replaceAll(origin + '/', '/').replaceAll(origin, '/')
}

/** visit `route` and wait until the app has rendered it */
async function render(context, url) {
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  const res = await page.goto(url, { waitUntil: 'networkidle' })
  await page.waitForFunction(() => document.querySelector('#app h1') && !document.querySelector('[data-status="loading"]'))
  // (<Head> moves the title and the description in a microtask)
  await page.evaluate(() => new Promise((r) => setTimeout(r, 0)))
  return { page, errors, status: res?.status() }
}

export async function prerender({ build = true, log = console.log } = {}) {
  if (build) {
    const r = spawnSync(process.execPath, [qat, 'compress', here], { stdio: 'inherit' })
    if (r.status) throw new Error('qat compress failed')
  }
  const server = await startPreview()
  const browser = await chromium.launch({ channel: 'chrome' })
  const rows = []
  try {
    const context = await browser.newContext({ colorScheme: 'light', locale: 'en-US' })
    // every route, from the app as served (dist/index.html is the shell until it is overwritten last)
    const list = routes()
    const pages = []
    for (const route of [...list, '/__not-found__']) {
      const { page, errors, status } = await render(context, server.url + route)
      if (errors.length) throw new Error(`prerender ${route}: ${errors.join('; ')}`)
      pages.push([route, await snapshot(page, server.url), status])
      await page.close()
    }
    for (const [route, html] of pages) {
      const file = route === '/__not-found__' ? join(here, 'dist/404.html') : fileOf(route)
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, html)
      rows.push({ route: route === '/__not-found__' ? '(404)' : route, file: file.slice(here.length + 1), bytes: Buffer.byteLength(html), gzip: gzipSync(html).length })
    }
  } finally {
    await browser.close()
    await server.close()
  }
  log?.(`prerendered ${rows.length} pages:`)
  for (const r of rows) log?.(`  ${r.route.padEnd(16)} ${r.file.padEnd(32)} ${(r.bytes / 1e3).toFixed(1).padStart(6)} kB, ${(r.gzip / 1e3).toFixed(1).padStart(5)} kB gzip`)
  return rows
}

if (process.argv[1] === import.meta.filename) await prerender({ build: !process.argv.includes('--no-build') })
