// Each implementation's own tools, at their defaults: how long a production build takes (with
// what the tool keeps from one build to the next removed, and kept), how long the dev server takes
// from its start to the page being there in Chrome, and how long an edit to the catalog's
// component takes to show — and whether what was typed in the page is still there after it.
//   node measure/tooling.mjs [runs]   →   results/tooling.json
import { spawn, spawnSync } from 'node:child_process'
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chrome, here, median, names, stats } from './lib.mjs'
import { items } from '../shared/data.mjs'

const RUNS = Number(process.argv[2] ?? 5)
const repo = join(here, '../..')
const node24 = join(process.env.HOME, '.nvm/versions/node/v24.22.0/bin/node')
const vite = ['node_modules/vite/bin/vite.js']
const TOOLS = {
  qat: { build: [[process.execPath, [join(repo, 'packages/toolchain/bin/qatjs.js'), 'compress', '.']]], dev: (p) => [process.execPath, [join(repo, 'packages/toolchain/bin/qatjs.js'), 'dev', '.', '--port', p]], kept: ['node_modules/.qat'], file: 'src/pages/catalog.qx' },
  react: { build: [[process.execPath, [...vite, 'build']]], dev: (p) => [process.execPath, [...vite, '--port', p, '--strictPort']], kept: ['node_modules/.vite'], file: 'src/pages/Catalog.jsx' },
  preact: { build: [[process.execPath, [...vite, 'build']]], dev: (p) => [process.execPath, [...vite, '--port', p, '--strictPort']], kept: ['node_modules/.vite'], file: 'src/pages/Catalog.jsx' },
  solid: { build: [[process.execPath, [...vite, 'build']]], dev: (p) => [process.execPath, [...vite, '--port', p, '--strictPort']], kept: ['node_modules/.vite'], file: 'src/pages/Catalog.jsx' },
  vue: { build: [[process.execPath, [...vite, 'build']]], dev: (p) => [process.execPath, [...vite, '--port', p, '--strictPort']], kept: ['node_modules/.vite'], file: 'src/pages/Catalog.vue' },
  svelte: { build: [[process.execPath, [...vite, 'build']]], dev: (p) => [process.execPath, [...vite, 'dev', '--port', p, '--strictPort']], kept: ['node_modules/.vite', '.svelte-kit'], file: 'src/routes/+page.svelte' },
  angular: { build: [[node24, ['node_modules/@angular/cli/bin/ng.js', 'build']]], dev: (p) => [node24, ['node_modules/@angular/cli/bin/ng.js', 'serve', '--port', p]], kept: ['.angular'], file: 'src/app/pages/catalog.ts' },
  qwik: { build: [[process.execPath, [...vite, 'build']], [process.execPath, [...vite, 'build', '-c', 'adapters/static/vite.config.ts']]], dev: (p) => [process.execPath, [...vite, '--mode', 'ssr', '--port', p, '--strictPort']], kept: ['node_modules/.vite', 'tmp'], file: 'src/routes/index.tsx' },
}
const out = {}
const browser = await chrome()
for (const name of names) {
  const cwd = join(here, 'apps', name)
  const t = TOOLS[name]
  const clear = () => t.kept.forEach((k) => rmSync(join(cwd, k), { recursive: true, force: true }))
  const build = () => {
    const t0 = performance.now()
    for (const [cmd, args] of t.build) {
      const r = spawnSync(cmd, args, { cwd, encoding: 'utf8' })
      if (r.status !== 0) throw new Error(`${name}: build failed\n${r.stdout}\n${r.stderr}`)
    }
    return performance.now() - t0
  }
  const cold = []
  const warm = []
  for (let i = 0; i < RUNS; i++) (clear(), cold.push(build()), warm.push(build()))
  // ---- the dev server: from its start to the page in Chrome
  const port = String(4300 + names.indexOf(name))
  const start = async () => {
    const [cmd, args] = t.dev(port)
    const t0 = performance.now()
    const child = spawn(cmd, args, { cwd, stdio: 'ignore', detached: true })
    let answered = 0
    for (;;) {
      try {
        const r = await fetch(`http://localhost:${port}/`)
        if (r.ok) break
      } catch {}
      if (performance.now() - t0 > 120_000) throw new Error(`${name}: the dev server did not answer`)
      await new Promise((r) => setTimeout(r, 15))
    }
    answered = performance.now() - t0
    const page = await browser.newPage()
    await page.route('**/api/items', (r) => r.fulfill({ json: items.map(({ about, ...row }) => row) }))
    await page.goto(`http://localhost:${port}/`)
    await page.waitForFunction(() => document.querySelectorAll('.row').length === 500, null, { timeout: 120_000 })
    return { child, page, answered, shown: performance.now() - t0 }
  }
  const stop = (s) => new Promise((r) => (s.child.once('exit', r), process.kill(-s.child.pid, 'SIGKILL')))
  const first = []
  const again = []
  const answered = []
  let hmr = null
  for (let i = 0; i < RUNS; i++) {
    clear()
    let s = await start()
    first.push(s.shown)
    await s.page.close()
    await stop(s)
    s = await start()
    again.push(s.shown)
    answered.push(s.answered)
    if (i === RUNS - 1) {
      // ---- an edit: the search box's placeholder changed in the component's file
      const file = join(cwd, t.file)
      const source = readFileSync(file, 'utf8')
      await s.page.locator('#search').fill('zz')
      await s.page.evaluate(() => void (window.__same = true))
      const times = []
      let kept = true
      let reloaded = false
      try {
        for (let k = 0; k < 5; k++) {
          const word = `Find ${k}`
          const t0 = performance.now()
          writeFileSync(file, source.replace('placeholder="Search"', `placeholder="${word}"`))
          await s.page.waitForFunction((w) => document.getElementById('search')?.getAttribute('placeholder') === w, word, { timeout: 30_000, polling: 'raf' })
          times.push(performance.now() - t0)
          kept &&= (await s.page.inputValue('#search')) === 'zz'
          reloaded ||= !(await s.page.evaluate(() => window.__same === true))
          await s.page.waitForTimeout(300)
        }
        hmr = { ...stats(times, 0), stateKept: kept, pageReloaded: reloaded }
      } catch (e) {
        hmr = { failed: String(e.message).split('\n')[0] }
      } finally {
        writeFileSync(file, source)
      }
    }
    await s.page.close()
    await stop(s)
  }
  out[name] = { build: { cold: stats(cold, 0), warm: stats(warm, 0) }, dev: { first: stats(first, 0), again: stats(again, 0), answered: stats(answered, 0) }, edit: hmr }
  console.log(name.padEnd(8), `build ${out[name].build.cold.median} / ${out[name].build.warm.median} ms; dev ${out[name].dev.first.median} / ${out[name].dev.again.median} ms (answers in ${median(answered).toFixed(0)}); edit ${JSON.stringify(hmr)}`)
}
await browser.close()
writeFileSync(join(here, 'results/tooling.json'), JSON.stringify({ runs: RUNS, unit: 'ms', apps: out }, null, 2) + '\n')
process.exit(0)
