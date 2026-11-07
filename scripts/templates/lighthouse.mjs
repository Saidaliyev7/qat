// Lighthouse on each `qatjs init --template` app's first page (9c A2 gate: ≥ 95), as the docs site
// measures itself (examples/docs/lighthouse.mjs): `qatjs init` into packages/toolchain/test/.out/lh/,
// its dependencies linked to the workspace, `qatjs compress` (docs: --static), `qatjs preview`, the
// local Chrome, Lighthouse's default mobile profile (simulated throttling), all four categories, in
// the light and the dark colour scheme. Writes scripts/templates/lighthouse.json. Run it on an idle
// machine (the owner's rule for gated numbers).
//
//   node scripts/templates/lighthouse.mjs
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { dirname, join } from 'node:path'
import { compress } from '../../packages/toolchain/src/compress.js'
import { preview } from '../../packages/toolchain/src/preview.js'

const repo = join(import.meta.dirname, '../..')
const docs = createRequire(join(repo, 'examples/docs/package.json'))
const { chromium } = docs('@playwright/test')
const lighthouse = (await import(docs.resolve('lighthouse'))).default
const CATEGORIES = ['performance', 'accessibility', 'best-practices', 'seo']
const MIN = 95
const SCHEMES = ['light', 'dark']
const METRICS = { 'first-contentful-paint': 'FCP', 'largest-contentful-paint': 'LCP', 'total-blocking-time': 'TBT', 'cumulative-layout-shift': 'CLS', 'speed-index': 'SI' }
const FIRST = { admin: '/orders', shop: '/', docs: '/' }

const freePort = () => new Promise((r) => { const s = createServer().listen(0, () => { const { port } = s.address(); s.close(() => r(port)) }) })

/** a template's app, built: its directory */
async function build(template) {
  const out = join(repo, 'packages/toolchain/test/.out/lh')
  const dir = join(out, `my-${template}`)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  execFileSync(process.execPath, [join(repo, 'packages/toolchain/bin/qatjs.js'), 'init', `my-${template}`, '--template', template], { cwd: out, stdio: 'ignore' })
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  for (const name of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })) {
    const to = join(dir, 'node_modules', name)
    mkdirSync(dirname(to), { recursive: true })
    symlinkSync(name === '@qatjs/core' ? join(repo, 'packages/qat') : name.startsWith('@qatjs/') ? join(repo, 'packages', name.slice('@qatjs/'.length)) : dirname(docs.resolve(`${name}/package.json`)), to, 'dir')
  }
  await compress({ root: dir, log: null, static: template === 'docs' })
  return dir
}

const pages = []
let env = {}
for (const template of Object.keys(FIRST)) {
  const dir = await build(template)
  const server = await preview({ root: dir, port: 0, log: null })
  try {
    for (const scheme of SCHEMES) {
      const port = await freePort()
      const browser = await chromium.launch({ channel: 'chrome', args: [`--remote-debugging-port=${port}`, `--blink-settings=preferredColorScheme=${scheme === 'dark' ? 0 : 1}`] })
      try {
        const { lhr } = await lighthouse(server.url + FIRST[template], { port, output: 'json', logLevel: 'error', onlyCategories: CATEGORIES })
        const scores = Object.fromEntries(CATEGORIES.map((c) => [c, Math.round((lhr.categories[c].score ?? 0) * 100)]))
        const metrics = Object.fromEntries(Object.entries(METRICS).map(([id, name]) => [name, lhr.audits[id]?.displayValue ?? null]))
        const misses = CATEGORIES.flatMap((c) => lhr.categories[c].auditRefs.filter((a) => a.weight > 0 && (lhr.audits[a.id].score ?? 1) < 1).map((a) => `${c}: ${a.id} (${lhr.audits[a.id].score})`))
        pages.push({ template, route: FIRST[template], scheme, ...scores, metrics, misses })
        console.log(`${template.padEnd(6)} ${FIRST[template].padEnd(8)} ${scheme.padEnd(5)} ${CATEGORIES.map((c) => `${c} ${scores[c]}`).join('  ')}  ${Object.entries(metrics).map(([k, v]) => `${k} ${v}`).join(', ')}${misses.length ? '\n    ' + misses.join('\n    ') : ''}`)
        env = { lighthouse: lhr.lighthouseVersion, chrome: /Chrome\/[\d.]+/.exec(lhr.environment?.hostUserAgent ?? '')?.[0] ?? null }
      } finally {
        await browser.close()
      }
    }
  } finally {
    await server.close()
  }
}
const low = pages.filter((p) => CATEGORIES.some((c) => p[c] < MIN))
writeFileSync(
  join(import.meta.dirname, 'lighthouse.json'),
  JSON.stringify({ date: new Date().toISOString(), ...env, profile: 'Lighthouse default: mobile (Moto G Power emulation), simulated throttling (150 ms RTT, 1.6 Mbps, 4× CPU)', served: 'qatjs preview of the built template app, localhost', minimum: MIN, pages, pass: !low.length }, null, 2) + '\n',
)
console.log(low.length ? `lighthouse: ${low.length} run(s) under ${MIN}: ${low.map((p) => `${p.template} (${p.scheme})`).join(', ')}` : `lighthouse: all ${pages.length} runs ≥ ${MIN} in all four categories`)
process.exit(low.length ? 1 : 0)
