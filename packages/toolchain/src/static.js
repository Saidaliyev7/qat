// `qatjs compress --static` (Phase 7, D174): every path of the route table that can be rendered
// without a request is rendered at build, complete, with its resume state — the routes whose
// `mode` is 'static', and under the `static` adapter the 'server' and 'island' ones too. A route
// with params is rendered once per entry of its page's `paths` option (and not at all without it).
//
//   adapter static   dist/<path>/index.html (/ → dist/index.html), dist/404.html from the '*'
//                    route, dist/200.html (the shell) when a route is left to the browser;
//                    dist/server/ is removed: nothing runs on a server
//   node, edge       the pages go to the server (dist/server/pages/, routes.json), which serves them
//
// and, with a site URL (`package.json#qat.site` or `--site`), dist/sitemap.xml: every path above
// that answered 200, the client routes without params too (guarded routes and '*' never), plus a
// `Sitemap:` line in a robots.txt of the build.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { stamp } from '@qatjs/schemas'
import { relativeURL } from './paths.js'
import { PAGE, writePage } from './server-build.js'

/**
 * where the static adapter writes a path's page: under a base (--base /shop/, which the route
 * table's paths carry) the file is the path's within it, since the host serves dist/ there
 */
export const fileOfPath = (/** @type {string} */ outDir, /** @type {string} */ path, base = '/') => {
  const p = base !== '/' && path.startsWith(base.slice(0, -1)) ? path.slice(base.length - 1) || '/' : path
  return join(outDir, p === '/' ? 'index.html' : decodeURIComponent(p).replace(/^\/|\/$/g, '') + '/index.html')
}

/** (the 404 page is rendered from a path no route of a usual table matches) */
const MISSING = '/__qat/404'

/**
 * A static page's `style:` values (`@qatjs/server/styles`, D248) as a file, not an inline <style>:
 * `assets/qs-<hash>.css`, linked with its integrity, so a `style-src 'self'` policy holds. A page
 * without them is returned as it is.
 */
export function styleFile(/** @type {string} */ html, /** @type {string} */ outDir, /** @type {string} */ base = '/') {
  const m = /<style data-qat-css="qs"[^>]*>([\s\S]*?)<\/style>/.exec(html)
  if (!m) return html
  const css = m[1]
  const name = `assets/qs-${createHash('sha256').update(css).digest('base64url').slice(0, 8)}.css`
  mkdirSync(join(outDir, 'assets'), { recursive: true })
  writeFileSync(join(outDir, name), css)
  const integrity = 'sha384-' + createHash('sha384').update(css).digest('base64')
  return html.replace(m[0], () => `<link rel="stylesheet" href="${base}${name}" integrity="${integrity}">`)
}

/**
 * @param {{ outDir: string, adapter: string, mode: string, site?: string | null, base?: string, env?: string[], log?: ((s: string) => void) | null }} o
 * @returns {Promise<{ pages: { path: string, file: string, status: number }[], skipped: { pattern: string, why: string }[], sitemap: string[] | null, shell: string | null }>}
 */
export async function prerender(o) {
  const { outDir, adapter, base = '/' } = o
  const serverDir = join(outDir, 'server')
  const mod = await import(pathToFileURL(join(serverDir, 'entry.mjs')).href + '?static=' + Date.now())
  const handler = mod.createHandler({ ...mod.options, template: mod.shell, pages: {}, prerender: true })
  const isStatic = adapter === 'static'
  const modeOf = (/** @type {any} */ e) => e.mode ?? o.mode
  const rendered = (/** @type {string | undefined} */ m) => m === 'static' || (isStatic && (m === 'server' || m === 'island'))
  /** @type {import('@qatjs/router/server').Entry[]} */
  const entries = await mod.entries(mod.routes)
  // (under a base the table's '/' is the base without its slash: the URL is the base itself)
  if (base !== '/') for (const e of entries) e.paths = e.paths.map((p) => (p === base.slice(0, -1) ? base : p))
  const pages = []
  const skipped = []
  /** @type {string[]} */
  const listed = []
  const meta = JSON.parse(readFileSync(join(serverDir, 'routes.json'), 'utf8'))
  const shell = readFileSync(join(outDir, 'index.html'), 'utf8')
  /** @type {[string, string, string][]} */
  const out = [] // [path, file, html]
  for (const e of entries) {
    const m = modeOf(e)
    if (e.guarded) {
      skipped.push({ pattern: e.pattern, why: 'a guard runs before it' })
      continue
    }
    if (!rendered(m)) {
      listed.push(...e.paths) // (listed: a route rendered elsewhere is a URL of the site all the same)
      if (m === 'client') continue
      skipped.push({ pattern: e.pattern, why: `mode '${m}' renders per request` })
      continue
    }
    // (`paths` given and none: the route has no page now, which is not "left to the browser", D354)
    if (!e.paths.length && !e.all) skipped.push({ pattern: e.pattern, why: 'params and no paths: page(…, { paths })' })
    for (const path of e.paths) {
      const res = await handler(new Request('http://localhost' + path))
      if (res.status !== 200) {
        skipped.push({ pattern: path, why: `answered ${res.status}` })
        continue
      }
      const html = await res.text()
      // (the sitemap lists canonical addresses: a page whose canonical link names another is not one)
      const canonical = /<link\b[^>]*\brel="canonical"[^>]*\bhref="([^"]+)"/.exec(html)?.[1]
      if (!canonical || new URL(canonical, 'http://localhost' + path).pathname === path) listed.push(path)
      out.push([path, isStatic ? fileOfPath(outDir, path, base) : join(outDir, PAGE(path)), html])
    }
  }
  // the '*' page, for a static host's 404
  let notFound = null
  if (isStatic) {
    const res = await handler(new Request('http://localhost' + base.slice(0, -1) + MISSING))
    if (res.status === 404) notFound = await res.text()
  }
  const prerendered = new Set(out.map(([p]) => p))
  // the shell, for what is left to the browser (a host's SPA fallback)
  const left = entries.some((e) => (!e.paths.length && !e.all) || e.paths.some((p) => !prerendered.has(p))) || (!notFound && isStatic)
  let shellFile = null
  // (the build's own server files go first: nothing runs on a server, and a route may be /server)
  if (isStatic) rmSync(serverDir, { recursive: true, force: true })
  for (const [path, file, html] of out) {
    if (isStatic) {
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, styleFile(html, outDir, base))
    } else {
      writePage(serverDir, path, html)
      if (!meta.pages.includes(path)) meta.pages.push(path)
    }
    // (static.json names files with `/`: `blog/a/index.html`, not `blog\a\index.html` on Windows)
    pages.push({ path, file: relativeURL(outDir, file), status: 200 })
  }
  if (isStatic) {
    if (notFound) writeFileSync(join(outDir, '404.html'), styleFile(notFound, outDir, base)), pages.push({ path: '*', file: '404.html', status: 404 })
    if (left && prerendered.has(base)) writeFileSync(join(outDir, (shellFile = '200.html')), shell)
    else if (left) shellFile = 'index.html'
  } else {
    writeFileSync(join(serverDir, 'cache.json'), JSON.stringify(stamp('cache', mod.dumpCache())))
    writeFileSync(join(serverDir, 'routes.json'), JSON.stringify(stamp('routes', meta), null, 2))
  }
  const sitemap = o.site ? writeSitemap(outDir, o.site, listed) : null
  writeFileSync(
    join(outDir, 'static.json'),
    JSON.stringify(stamp('static', { adapter, pages, skipped, shell: shellFile, sitemap: sitemap ? 'sitemap.xml' : null }), null, 2) + '\n',
  )
  o.log?.(`  --static: ${pages.length} pages${isStatic ? ' (dist/, no server)' : ' (served by dist/server/)'}${sitemap ? `, sitemap.xml (${sitemap.length} URLs)` : ''}${skipped.length ? `; not prerendered: ${skipped.map((s) => `${s.pattern} (${s.why})`).join(', ')}` : ''}`)
  return { pages, skipped, sitemap, shell: shellFile }
}

const esc = (/** @type {string} */ s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** the site's base URL, checked: absolute http(s), no query or fragment, no trailing slash */
export function siteURL(/** @type {unknown} */ site) {
  if (site == null || site === '') return null
  let u
  try {
    u = new URL(String(site))
  } catch {
    throw new Error(`qatjs compress: the site URL ${JSON.stringify(site)} is not an absolute URL (package.json#qat.site or --site, e.g. "https://example.com")`)
  }
  if (!/^https?:$/.test(u.protocol) || u.search || u.hash) throw new Error(`qatjs compress: the site URL ${JSON.stringify(site)} must be http(s), without a query or a fragment`)
  return u.href.replace(/\/+$/, '')
}

/** dist/sitemap.xml (sitemaps.org 0.9): one <url><loc> per path, sorted; a robots.txt gets its Sitemap line */
export function writeSitemap(/** @type {string} */ outDir, /** @type {string} */ site, /** @type {string[]} */ paths) {
  const base = /** @type {string} */ (siteURL(site))
  const urls = [...new Set(paths)].sort().map((p) => base + (p === '/' ? '/' : p))
  writeFileSync(join(outDir, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${esc(u)}</loc></url>`).join('\n')}\n</urlset>\n`)
  const robots = join(outDir, 'robots.txt')
  if (existsSync(robots)) {
    const text = readFileSync(robots, 'utf8')
    if (!/^sitemap:/im.test(text)) writeFileSync(robots, text.replace(/\n*$/, '\n') + `Sitemap: ${base}/sitemap.xml\n`)
  }
  return urls
}

/** the sitemap of a build without a server (no route renders on one): the table's paths without params */
export function sitemapOfTables(/** @type {string} */ outDir, /** @type {string} */ site, /** @type {{ routes: any[] }[]} */ tables) {
  const paths = tables.flatMap((t) => t.routes).filter((r) => !r.params.length && r.path !== '*' && !r.path.endsWith('/**')).map((r) => r.path)
  return writeSitemap(outDir, site, paths)
}

