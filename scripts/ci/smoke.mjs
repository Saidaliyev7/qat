// The qat CLI on this OS (CI job `smoke`: Linux and Windows), on examples/shop, with Node:
//   1. `qatjs dev examples/shop` starts; GET / has the import map; one .qx module is transformed to
//      JavaScript; the HMR socket (/__qat/hmr) sends an update when that file changes (the file is
//      put back afterwards, whatever happened)
//   2. `qatjs compress examples/shop` writes dist/ with hashed chunks, and every file it names in
//      index.html and in the import map exists
// Run after `pnpm install && pnpm build`: `node scripts/ci/smoke.mjs`. PORT: the dev port (5198).
// Everything is started through process.execPath and script paths, never a shell or a .cmd shim.
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const root = join(import.meta.dirname, '../..')
const port = Number(process.env.PORT ?? 5198)
const qat = join(root, 'packages/toolchain/bin/qatjs.js')
const shop = join(root, 'examples/shop')
/** @type {string[]} */
const failures = []
const ok = (/** @type {string} */ m) => console.log('ok   ' + m)
const fail = (/** @type {string} */ m) => (failures.push(m), console.log('FAIL ' + m))
const wait = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms))
console.log(`node ${process.version} on ${process.platform}-${process.arch}`)

// 1. dev
{
  const t0 = performance.now()
  const child = spawn(process.execPath, [qat, 'dev', shop, '--port', String(port)], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, QAT_NO_OPEN: '1' } })
  let out = ''
  child.stdout.on('data', (d) => (out += d))
  child.stderr.on('data', (d) => (out += d))
  const ready = await new Promise((done) => {
    const timer = setTimeout(() => done(false), 30_000)
    const check = () => /qatjs dev on http/.test(out) && (clearTimeout(timer), done(true))
    child.stdout.on('data', check)
    child.on('exit', () => (clearTimeout(timer), done(false)))
  })
  const file = findQx(join(shop, 'src'))
  const original = readFileSync(file, 'utf8')
  try {
    if (!ready) fail(`qatjs dev did not start:\n${out}`)
    else {
      ok(`qatjs dev started (${(performance.now() - t0).toFixed(0)} ms to the ready line)`)
      const base = `http://localhost:${port}`
      const page = await fetch(base + '/')
      const html = await page.text()
      if (page.status === 200 && html.includes('<script type="importmap">')) ok('GET / → 200 with the import map')
      else fail(`GET / → ${page.status}:\n${html.slice(0, 400)}`)
      // one transform: a .qx module, by its URL (always `/`, whatever the OS separator)
      const url = '/' + relative(shop, file).split(/[\\/]/).join('/')
      const mod = await fetch(base + url)
      const js = await mod.text()
      // (and no import specifier with a `\`: a Windows path leaking into a URL)
      const specs = [...js.matchAll(/\b(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)].map((m) => m[1])
      if (mod.status === 200 && /javascript/.test(mod.headers.get('content-type') ?? '') && specs.includes('@qatjs/core') && !specs.some((x) => x.includes('\\'))) ok(`GET ${url} → compiled JavaScript (${js.length} bytes)`)
      else fail(`GET ${url} → ${mod.status} ${mod.headers.get('content-type')}:\n${js.slice(0, 400)}`)
      // an HMR message: the page's socket, then an edit of the module it was served
      /** @type {any[]} */
      const messages = []
      const ws = new WebSocket(base.replace('http', 'ws') + '/__qat/hmr')
      await new Promise((resolve, reject) => ((ws.onopen = resolve), (ws.onerror = reject)))
      ws.onmessage = (e) => messages.push(JSON.parse(String(e.data)))
      await wait(200)
      const t1 = performance.now()
      writeFileSync(file, original + '\n// qat smoke: an edit\n')
      let got = null
      for (let i = 0; i < 100 && !got; i++, await wait(50)) got = messages.find((m) => m.file === url || m.files?.includes(url)) ?? null
      if (got && got.kind !== 'error') ok(`HMR: ${got.kind} for ${url} (${(performance.now() - t1).toFixed(0)} ms after the edit)`)
      else fail(`HMR: no update for ${url} after the edit; got ${JSON.stringify(messages)}`)
      ws.close()
    }
  } catch (e) {
    fail(`qatjs dev: ${/** @type {Error} */ (e).stack}`)
  } finally {
    writeFileSync(file, original)
    child.kill()
    await new Promise((r) => (child.exitCode !== null ? r(null) : child.on('exit', r)))
  }
}

// 2. compress
{
  const t0 = performance.now()
  const r = spawnSync(process.execPath, [qat, 'compress', shop], { cwd: root, encoding: 'utf8', timeout: 180_000 })
  const dist = join(shop, 'dist')
  const html = existsSync(join(dist, 'index.html')) ? readFileSync(join(dist, 'index.html'), 'utf8') : ''
  const assets = existsSync(join(dist, 'assets')) ? readdirSync(join(dist, 'assets')) : []
  if (r.status === 0 && /src="\/assets\/[\w-]+-[\w-]{8}\.js"/.test(html) && assets.some((f) => f.endsWith('.js'))) ok(`qatjs compress (${((performance.now() - t0) / 1000).toFixed(1)} s): ${(r.stdout || '').trim().split('\n').pop()}`)
  else fail(`qatjs compress (exit ${r.status}${r.error ? ', ' + r.error.message : ''}):\n${r.stdout}\n${r.stderr}`)
  // every URL the page and its import map name: `/` separators, and the file is there
  const map = /<script type="importmap"[^>]*>([^]*?)<\/script>/.exec(html)?.[1]
  const urls = [...html.matchAll(/\s(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1])
  if (map) for (const v of Object.values(JSON.parse(map).imports ?? {})) if (typeof v === 'string' && v.startsWith('/assets/')) urls.push(v)
  const bad = urls.filter((u) => u.includes('\\') || !existsSync(join(dist, u.slice(1))))
  if (urls.length && !bad.length) ok(`dist/index.html and its import map: ${urls.length} URLs, all with / and all on disk`)
  else fail(`dist/index.html: ${urls.length ? `missing or with \\: ${bad.join(', ')}` : 'no asset URLs'}`)
}

if (failures.length) {
  console.log(`\nsmoke: ${failures.length} failed`)
  process.exit(1)
}
console.log('\nsmoke: all passed')

/** the first .qx file under `dir` (by name: the same on every OS) */
function findQx(/** @type {string} */ dir) {
  for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    const p = join(dir, e.name)
    if (e.isFile() && e.name.endsWith('.qx')) return p
    if (e.isDirectory()) {
      const hit = findQx(p)
      if (hit) return hit
    }
  }
  return ''
}
