// Bun smoke test (CI job `bun`): the qat CLI run by Bun on examples/shop.
//   1. `bun packages/toolchain/bin/qatjs.js dev examples/shop --port 5199` starts and serves `/`
//      (with the import map) and a `.qx` module compiled to JavaScript
//   2. `bun packages/toolchain/bin/qatjs.js compress examples/shop` writes dist/ with hashed chunks
// Run with Node or Bun after `pnpm install && pnpm build`: `node scripts/bun-smoke.mjs`.
// BUN names the Bun binary (default: `bun` on PATH); PORT the dev port (default 5199).
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')
const bun = process.env.BUN ?? 'bun'
const port = Number(process.env.PORT ?? 5199)
const qat = join(root, 'packages/toolchain/bin/qatjs.js')
const shop = join(root, 'examples/shop')
const failures = []
const ok = (/** @type {string} */ m) => console.log('ok   ' + m)
const fail = (/** @type {string} */ m) => (failures.push(m), console.log('FAIL ' + m))

const version = spawnSync(bun, ['--version'], { encoding: 'utf8' })
if (version.status !== 0) {
  console.error(`bun-smoke: ${bun} --version failed: ${version.error?.message ?? version.stderr}`)
  process.exit(2)
}
console.log(`bun ${version.stdout.trim()}`)

// 1. dev
{
  const t0 = performance.now()
  const child = spawn(bun, [qat, 'dev', shop, '--port', String(port)], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] })
  let out = ''
  child.stdout.on('data', (d) => (out += d))
  child.stderr.on('data', (d) => (out += d))
  const ready = await new Promise((done) => {
    const timer = setTimeout(() => done(false), 20_000)
    const check = () => /qatjs dev on http/.test(out) && (clearTimeout(timer), done(true))
    child.stdout.on('data', check)
    child.on('exit', () => (clearTimeout(timer), done(false)))
  })
  if (!ready) fail(`qatjs dev did not start under Bun:\n${out}`)
  else {
    ok(`qatjs dev started (${(performance.now() - t0).toFixed(0)} ms to the ready line): ${out.trim().split('\n')[0]}`)
    try {
      const base = `http://localhost:${port}`
      const page = await fetch(base + '/')
      const html = await page.text()
      if (page.status === 200 && html.includes('<script type="importmap">')) ok('GET / → 200 with the import map')
      else fail(`GET / → ${page.status}:\n${html.slice(0, 400)}`)
      // a .qx module the page uses: the first one the shop's sources have
      const qx = findQx(join(shop, 'src'))
      const url = '/' + qx.slice(shop.length + 1).replaceAll('\\', '/')
      const mod = await fetch(base + url)
      const js = await mod.text()
      if (mod.status === 200 && /javascript/.test(mod.headers.get('content-type') ?? '') && /\bfrom ['"]@qatjs\/core['"]/.test(js)) ok(`GET ${url} → compiled JavaScript (${js.length} bytes)`)
      else fail(`GET ${url} → ${mod.status} ${mod.headers.get('content-type')}:\n${js.slice(0, 400)}`)
      const runtime = await fetch(base + '/@modules/@qatjs/core/' + (html.match(/"@qatjs\/core":"\/@modules\/@qatjs\/core\/([^"]+)"/)?.[1] ?? 'dist/index.js'))
      if (runtime.status === 200) ok('GET the qat runtime through the import map → 200')
      else fail(`the qat runtime → ${runtime.status}`)
    } catch (e) {
      fail(`qatjs dev requests: ${/** @type {Error} */ (e).stack}`)
    }
  }
  child.kill()
  await new Promise((r) => (child.exitCode !== null ? r(null) : child.on('exit', r)))
  if (/error|Error/.test(out.split('\n').slice(1).join('\n'))) console.log(`(qatjs dev output)\n${out}`)
}

// 2. compress
{
  const r = spawnSync(bun, [qat, 'compress', shop], { cwd: root, encoding: 'utf8', timeout: 120_000 })
  const dist = join(shop, 'dist')
  const assets = existsSync(join(dist, 'assets')) ? readdirSync(join(dist, 'assets')) : []
  const html = existsSync(join(dist, 'index.html')) ? readFileSync(join(dist, 'index.html'), 'utf8') : ''
  if (r.status === 0 && /src="\/assets\/[\w-]+-[\w-]{8}\.js"/.test(html) && assets.some((f) => f.endsWith('.js'))) ok(`qatjs compress: ${(r.stdout || '').trim().split('\n').pop()}`)
  else fail(`qatjs compress under Bun (exit ${r.status}${r.error ? ', ' + r.error.message : ''}):\n${r.stdout}\n${r.stderr}`)
}

if (failures.length) {
  console.log(`\nbun-smoke: ${failures.length} failed`)
  process.exit(1)
}
console.log('\nbun-smoke: all passed')

/** the first .qx file under `dir` */
function findQx(/** @type {string} */ dir) {
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = join(dir, e.name)
    if (e.isFile() && e.name.endsWith('.qx')) return p
    if (e.isDirectory()) {
      const hit = findQx(p)
      if (hit) return hit
    }
  }
  return ''
}
