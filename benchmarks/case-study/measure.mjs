// The case study's measurement kit (11b B5, D305): traffic-free numbers from a deployed Qat app.
// Nothing here sees a user: the build's own files, the app's own aggregate endpoints, and Lighthouse
// loading the public pages (PRIVACY.md).
//
//   node benchmarks/case-study/measure.mjs --app <the app's directory, built> --site <its URL>
//        [--endpoint <its vitals rows: /vitals, a URL on its origin, or a file>] [--window 28d]
//        [--devices <its device counter: a URL on its origin, or a file>] [--lighthouse]
//        [--routes /,/products] [--out results/<name>]
//
//   bundle per route   `qatjs budget --json` on the app's build: each route's first-load JS (gzip)
//   field vitals       the same, from the app's own @qatjs/vitals rows: p75 LCP, INP, CLS and the
//                      sample count per route, over the window
//   device split       the app's own counter: { "mobile": n, "tablet": n, "desktop": n } — counts
//                      only; anything else in it is refused (no identifiers, no rows)
//   Lighthouse         each route (no params) of the deployed site: Lighthouse's mobile profile,
//                      the four categories and LCP, TBT, CLS (with --lighthouse; Chrome through
//                      Playwright)
//
// Writes <out>.json and <out>.md (TEMPLATE.md filled in).
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { dirname, join, resolve } from 'node:path'
import { parseArgs } from 'node:util'

const here = import.meta.dirname
const qat = join(here, '../../packages/toolchain/bin/qatjs.js')
const DEVICES = ['mobile', 'tablet', 'desktop', 'other']

/** the app's own: a file, or a URL on the site's origin (its endpoints, nobody else's) */
export async function readOwn(/** @type {string} */ where, /** @type {string} */ site) {
  // (a file when there is one; else a path on the site, or a URL)
  if (!/^https?:\/\//.test(where) && existsSync(resolve(where))) return JSON.parse(readFileSync(resolve(where), 'utf8'))
  const url = new URL(where, site)
  if (url.origin !== new URL(site).origin) throw new Error(`measure: ${where} is not on ${new URL(site).origin} — the kit reads the app's own endpoints only (PRIVACY.md)`)
  const r = await fetch(url)
  if (!r.ok) throw new Error(`measure: ${url} answered ${r.status}`)
  return r.json()
}

/** a device counter's counts, as shares; anything but a count of a device class is refused */
export function deviceSplit(/** @type {unknown} */ counts) {
  if (!counts || typeof counts !== 'object' || Array.isArray(counts)) throw new Error('measure: the device counter answers an object of counts: { "mobile": n, "tablet": n, "desktop": n }')
  const extra = Object.keys(counts).filter((k) => !DEVICES.includes(k))
  if (extra.length) throw new Error(`measure: the device counter holds ${extra.join(', ')}: only counts of ${DEVICES.join(', ')} are read (no identifiers, no rows: PRIVACY.md)`)
  const entries = Object.entries(/** @type {Record<string, unknown>} */ (counts))
  for (const [k, v] of entries) if (!Number.isInteger(v) || /** @type {number} */ (v) < 0) throw new Error(`measure: the device counter's ${k} is not a count`)
  const total = entries.reduce((n, [, v]) => n + /** @type {number} */ (v), 0)
  return { total, shares: Object.fromEntries(entries.map(([k, v]) => [k, total ? Math.round((/** @type {number} */ (v) / total) * 1000) / 10 : 0])) }
}

/** the build and field table: `qatjs budget --json` on the app */
export function budget(/** @type {string} */ app, /** @type {{ endpoint?: string, window?: string }} */ o = {}) {
  const args = [qat, 'budget', app, '--json', ...(o.endpoint ? ['--endpoint', o.endpoint] : []), ...(o.window ? ['--window', o.window] : [])]
  let out
  try {
    out = execFileSync(process.execPath, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  } catch (e) {
    // (over a budget: the table is still the answer)
    out = /** @type {any} */ (e).stdout
  }
  return JSON.parse(out)
}

const freePort = () => new Promise((r) => { const s = createServer().listen(0, () => { const { port } = /** @type {any} */ (s.address()); s.close(() => r(port)) }) })

/** Lighthouse on each route of the deployed site (its mobile profile, the four categories) */
export async function lighthouseOf(/** @type {string} */ site, /** @type {string[]} */ routes) {
  const { chromium } = await import('@playwright/test')
  const { default: lighthouse } = await import('lighthouse')
  const port = await freePort()
  const browser = await chromium.launch({ channel: 'chrome', args: [`--remote-debugging-port=${port}`] })
  const CATS = ['performance', 'accessibility', 'best-practices', 'seo']
  const out = []
  try {
    for (const route of routes) {
      const { lhr } = /** @type {any} */ (await lighthouse(new URL(route, site).href, { port: /** @type {number} */ (port), output: 'json', logLevel: 'error', onlyCategories: CATS }))
      out.push({ route, ...Object.fromEntries(CATS.map((c) => [c, Math.round((lhr.categories[c].score ?? 0) * 100)])), LCP: lhr.audits['largest-contentful-paint']?.numericValue ?? null, TBT: lhr.audits['total-blocking-time']?.numericValue ?? null, CLS: lhr.audits['cumulative-layout-shift']?.numericValue ?? null, lighthouse: lhr.lighthouseVersion })
    }
  } finally {
    await browser.close()
  }
  return out
}

const kB = (/** @type {number | null} */ n) => (n == null ? '—' : `${(n / 1000).toFixed(1)} kB`)
const ms = (/** @type {number | null} */ n) => (n == null ? '—' : `${Math.round(n)} ms`)

/** the report: TEMPLATE.md with its tables */
export function report(/** @type {any} */ m) {
  const routes = ['| route | first-load JS (gzip) | chunks | LCP p75 | INP p75 | CLS p75 | samples |', '|---|---|---|---|---|---|---|', ...m.routes.map((r) => `| \`${r.path}\` | ${kB(r.build.gzip)} | ${r.build.chunks} | ${ms(r.field.LCP)} | ${ms(r.field.INP)} | ${r.field.CLS ?? '—'} | ${r.field.samples} |`)].join('\n')
  const devices = m.devices ? ['| device | share |', '|---|---|', ...Object.entries(m.devices.shares).map(([k, v]) => `| ${k} | ${v} % |`), '', `${m.devices.total} visits counted.`].join('\n') : 'Not measured: the app has no device counter (`--devices`).'
  const lh = m.lighthouse ? ['| route | performance | accessibility | best practices | SEO | LCP | TBT | CLS |', '|---|---|---|---|---|---|---|---|', ...m.lighthouse.map((r) => `| \`${r.route}\` | ${r.performance} | ${r.accessibility} | ${r['best-practices']} | ${r.seo} | ${ms(r.LCP)} | ${ms(r.TBT)} | ${r.CLS == null ? '—' : r.CLS.toFixed(3)} |`)].join('\n') : 'Not measured (`--lighthouse`).'
  return readFileSync(join(here, 'TEMPLATE.md'), 'utf8')
    .replaceAll('{{site}}', m.site)
    .replaceAll('{{date}}', m.measured.slice(0, 10))
    .replaceAll('{{qat}}', m.qat)
    .replaceAll('{{window}}', m.window)
    .replaceAll('{{field}}', m.field)
    .replace('{{routes}}', routes)
    .replace('{{devices}}', devices)
    .replace('{{lighthouse}}', lh)
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const { values: o } = parseArgs({ options: { app: { type: 'string' }, site: { type: 'string' }, endpoint: { type: 'string' }, window: { type: 'string' }, devices: { type: 'string' }, lighthouse: { type: 'boolean' }, routes: { type: 'string' }, out: { type: 'string' } } })
  if (!o.app || !o.site) throw new Error('usage: node measure.mjs --app <dir> --site <url> [--endpoint …] [--window 28d] [--devices …] [--lighthouse] [--routes /,/a] [--out results/<name>]')
  const app = resolve(o.app)
  const b = budget(app, { endpoint: o.endpoint, window: o.window })
  const routes = o.routes ? o.routes.split(',') : b.routes.map((/** @type {any} */ r) => r.path).filter((/** @type {string} */ p) => !p.includes(':') && !p.includes('*'))
  const m = {
    $comment: 'benchmarks/case-study/measure.mjs (11b B5): aggregate numbers only, PRIVACY.md',
    version: 1,
    site: o.site,
    measured: new Date().toISOString(),
    qat: JSON.parse(readFileSync(join(here, '../../packages/toolchain/package.json'), 'utf8')).version,
    window: o.window ?? '28d',
    field: b.field,
    routes: b.routes.filter((/** @type {any} */ r) => routes.includes(r.path)).map((/** @type {any} */ r) => ({ path: r.path, build: r.build, field: r.field })),
    devices: o.devices ? deviceSplit(await readOwn(o.devices, o.site)) : null,
    lighthouse: o.lighthouse ? await lighthouseOf(o.site, routes) : null,
  }
  const out = resolve(o.out ?? join(here, 'results', new URL(o.site).hostname + '-' + m.measured.slice(0, 10)))
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out + '.json', JSON.stringify(m, null, 2) + '\n')
  writeFileSync(out + '.md', report(m))
  console.log(`case study: ${m.routes.length} routes${m.devices ? ', the device split' : ''}${m.lighthouse ? ', Lighthouse' : ''} → ${out}.json, ${out}.md`)
}
