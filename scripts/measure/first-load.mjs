// First load (Phase 14, owner's measurement rule): the JS and CSS a browser fetches to open '/',
// each response body gzipped (level 9) and summed. Two apps:
//   - examples/everything, served as its e2e serves it (e2e/serve.mjs: the federation remotes, the
//     shell built with `compress`, the vault's notes), at fixed ports;
//   - examples/shop, built with `compress` into dist-first-load/ and served by `preview`.
// Headless Chrome; '/' until the network is idle, then 1.5 s more; files sorted by path. It also
// searches every fetched body and every built file for the runtime's package names.
//
//   node scripts/measure/first-load.mjs [--tree <checkout>] [--json <out.json>]
// (--tree: another checkout — a worktree of an older commit — built and served with its own
// toolchain, bin/qatjs.js or, before the @qatjs scope, bin/qat.js)
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'

const arg = (/** @type {string} */ name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : null)
const repo = join(import.meta.dirname, '../..')
const tree = resolve(arg('--tree') ?? repo)
const bin = [join(tree, 'packages/toolchain/bin/qatjs.js'), join(tree, 'packages/toolchain/bin/qat.js')].find(existsSync)
if (!bin) throw new Error(`first-load: no toolchain in ${tree}`)
const ports = { shell: 47401, payments: 47402, 'ng-orders': 47403, 'vue-widgets': 47404, notes: 47405, shop: 47410 }
const env = { ...process.env, ...Object.fromEntries(Object.entries(ports).map(([k, v]) => [`QAT_TEST_PORT_EVERYTHING_${k.toUpperCase().replace(/\W/g, '_')}`, String(v)])) }
const NAMES = ['@qatjs/core', '@qat/core', '"qat"', "'qat'"]
const { chromium } = createRequire(join(repo, 'examples/shop/package.json'))('@playwright/test')

const wait = async (/** @type {string} */ url) => {
  for (let i = 0; i < 600; i++) {
    if (await fetch(url).then((r) => r.ok, () => false)) return
    await new Promise((r) => setTimeout(r, 500))
  }
  throw new Error('first-load: no server at ' + url)
}
/** @returns {string[]} */
const filesUnder = (/** @type {string} */ d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? filesUnder(join(d, f)) : [join(d, f)]))
/** the files a browser is served (the build's own reports, audit.json and the like, left out) */
const served = (/** @type {string} */ d) => filesUnder(d).filter((f) => /\.(m?js|css|html)$/.test(f))
const namesIn = (/** @type {string} */ dir) => served(dir).flatMap((f) => NAMES.filter((n) => readFileSync(f, 'utf8').includes(n)).map((n) => `${f.slice(dir.length + 1)}: ${n}`))

async function load(/** @type {string} */ url) {
  const browser = await chromium.launch({ channel: 'chrome', args: ['--disable-features=LocalNetworkAccessChecks'] })
  const page = await browser.newPage()
  /** @type {{ path: string, raw: number, gzip: number, names: string[] }[]} */ const seen = []
  const pending = []
  page.on('response', (r) => {
    const u = r.url()
    if (!/\.(m?js|css)(\?|$)/.test(u) && !/javascript|css/.test(r.headers()['content-type'] ?? '')) return
    pending.push(
      r.body().then(
        (body) => void seen.push({ path: u.replace(/^https?:\/\/[^/]+/, '') + (new URL(u).port === String(ports.shell) || new URL(u).port === String(ports.shop) ? '' : ` (port ${new URL(u).port})`), raw: body.length, gzip: gzipSync(body, { level: 9 }).length, names: NAMES.filter((n) => body.toString('utf8').includes(n)) }),
        () => {},
      ),
    )
  })
  await page.goto(url, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1500)
  await Promise.all(pending)
  await browser.close()
  seen.sort((a, b) => a.path.localeCompare(b.path))
  return { files: seen.length, gzip: seen.reduce((s, x) => s + x.gzip, 0), raw: seen.reduce((s, x) => s + x.raw, 0), list: seen }
}

const out = { tree, at: execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: tree, encoding: 'utf8' }).trim(), node: process.version }
const ev = spawn(process.execPath, [join(tree, 'examples/everything/e2e/serve.mjs')], { cwd: join(tree, 'examples/everything'), env, stdio: ['ignore', 'ignore', 'pipe'] })
let evErr = ''
ev.stderr.on('data', (d) => (evErr += d))
try {
  await wait(`http://localhost:${ports.shell}/`)
  out.everything = { ...(await load(`http://localhost:${ports.shell}/`)), namesInDist: namesIn(join(tree, 'examples/everything/dist')) }
} catch (e) {
  throw new Error(`${e}\n${evErr.slice(-2000)}`)
} finally {
  ev.kill()
}
const shop = join(tree, 'examples/shop')
execFileSync(process.execPath, [bin, 'compress', shop, '--out', 'dist-first-load'], { stdio: 'ignore', env })
const sp = spawn(process.execPath, [bin, 'preview', shop, '--port', String(ports.shop), '--out', 'dist-first-load'], { env, stdio: 'ignore' })
try {
  await wait(`http://localhost:${ports.shop}/`)
  out.shop = { ...(await load(`http://localhost:${ports.shop}/`)), namesInDist: namesIn(join(shop, 'dist-first-load')) }
} finally {
  sp.kill()
  rmSync(join(shop, 'dist-first-load'), { recursive: true, force: true })
}
if (arg('--json')) writeFileSync(resolve(/** @type {string} */ (arg('--json'))), JSON.stringify(out, null, 2) + '\n')
for (const app of /** @type {const} */ (['everything', 'shop'])) console.log(`first-load ${out.at} ${app}: ${out[app].gzip} B gzip in ${out[app].files} files (${out[app].raw} B raw); package names in fetched files: ${out[app].list.filter((x) => x.names.length).length}, in served dist files: ${out[app].namesInDist.length}`)
process.exit(0)
