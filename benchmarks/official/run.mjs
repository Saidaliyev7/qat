#!/usr/bin/env node
// Reproduces the measured run of the OFFICIAL js-framework-benchmark (krausest) for Qat, SolidJS,
// Svelte 5, Vue, React (two builds: hooks, and React Compiler) and Angular, all keyed, on this
// machine. See METHOD.md.
//
//   bash benchmarks/official/run.sh             the measured run (Node 24 via nvm; or node run.mjs) (harness default iterations)
//   bash benchmarks/official/run.sh --smoke     1 iteration per benchmark: proves the pipeline
//
// Steps: clone the harness at the pinned commit → install it → build Qat (pnpm build, pnpm pack,
// npm install of the tarballs, `qatjs compress`) and the 6 reference implementations (npm ci,
// npm run build-prod; every install we run is --ignore-scripts: the packages are not ours) → start the harness server → isKeyed check → benchmarkRunner (CPU, memory,
// size) → createResultJS (the harness's results.json and results app) → our table:
// examples/docs/data/benchmark.json and benchmarks/official/results/<date>.md.
//
// Nothing leaves this machine (DECISIONS D116): the script downloads the harness and npm packages,
// and never pushes, publishes or uploads anything.
//
// Options:
//   --dir <path>        harness checkout (default: $TMPDIR/qat-jfb-<commit8>); reused when present
//   --smoke             1 iteration (CPU, memory); results go to results/smoke-<date>.{md,json}
//   --count <n>         iterations per benchmark (the harness's --count); default: its own counts
//   --benchmark <ids>   comma-separated id prefixes (the harness's --benchmark), e.g. 01_,22_
//   --frameworks <dirs> comma-separated keyed dirs (default: the seven below)
//   --headed            a visible Chrome window (the official published runs are headed)
//   --chrome <path>     Chrome binary (default: the harness's per-OS default path)
//   --port <n>          server port (default 8080, the harness's)
//   --skip-install      reuse installed harness and framework node_modules when present
//   --skip-repo-build   do not run `pnpm install && pnpm build` in this repo first
//   --table-only        only recompute the table from the harness's existing results
import { spawn, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

export const HARNESS_REPO = 'https://github.com/krausest/js-framework-benchmark'
export const HARNESS_COMMIT = '3ab4ceaf5591771228f83fb5161b9fda7e15934d' // 2026-10-17, master
/** keyed dir → our name; the reference implementations are the harness's own directories */
export const FRAMEWORKS = {
  qat: 'qat',
  solid: 'solid',
  svelte: 'svelte', // Svelte 5, runes ($state); `svelte-classic` is the Svelte 4 syntax
  vue: 'vue', // Vue 3, the plain keyed variant (SFC + vite)
  'react-hooks': 'react-hooks', // React 19, hooks (useReducer + memo), no compiler
  'react-compiler-hooks': 'react-compiler', // React 19 + React Compiler (babel-plugin-react-compiler), plain hooks
  'angular-cf-signals-nozone': 'angular', // control flow + signals, zoneless
}
/** what build each name is, for the tables (the two React columns are different builds) */
export const BUILDS = {
  'react-hooks': 'React hooks build: useReducer + memo, no compiler (the harness\'s react-hooks)',
  'react-compiler-hooks': 'React Compiler build: plain hooks compiled by babel-plugin-react-compiler (the harness\'s react-compiler-hooks)',
}
/** the official weights of the CPU geometric mean (webdriver-ts-results/src/Common.ts), rows 01–09 */
const CPU_WEIGHTS = [0.64280248137063, 0.5607178150466176, 0.5643800750716564, 0.1925635870170522, 0.13200612879341714, 0.5277091212292658, 0.5644449600965534, 0.5508359820582848, 0.4225836631419211]
// runtime + what `qatjs compress` needs: the toolchain depends on @qatjs/server and @qatjs/resume, and they
// on @qatjs/load and @qatjs/router (peers), so every @qatjs package comes from here, never from a registry
// (and what the toolchain itself depends on, since the packages became @qatjs/*: its panel, graph, schemas, relay and qat/ui, and the server's form)
const QAT_PACKAGES = ['qat', 'compiler', 'language', 'toolchain', 'server', 'resume', 'load', 'router', 'devtools-panel', 'graph', 'sync-server', 'schemas', 'ui', 'form']

const here = import.meta.dirname
const repo = resolve(here, '../..')
const args = process.argv.slice(2)
const flag = (/** @type {string} */ n) => args.includes(n)
const opt = (/** @type {string} */ n) => (args.includes(n) ? args[args.indexOf(n) + 1] : undefined)
const smoke = flag('--smoke')
const count = opt('--count') ?? (smoke ? '1' : undefined)
const port = opt('--port') ?? '8080'
const dirs = opt('--frameworks')?.split(',') ?? Object.keys(FRAMEWORKS)
const harness = resolve(opt('--dir') ?? join(os.tmpdir(), `qat-jfb-${HARNESS_COMMIT.slice(0, 8)}`))
const binDir = dirname(process.execPath)
const env = { ...process.env, PATH: `${binDir}${process.platform === 'win32' ? ';' : ':'}${process.env.PATH}`, PORT: port, LANG: 'en_US.UTF-8' }
const log = (/** @type {string} */ m) => console.log(`\n[official] ${m}`)

/** runs a command (inherited stdio); throws on a non-zero exit unless `ok` says otherwise */
function run(/** @type {string} */ cmd, /** @type {string[]} */ argv, /** @type {string} */ cwd, { allowFail = false } = {}) {
  console.log(`$ (${cwd.replace(harness, '<harness>').replace(repo, '<repo>')}) ${cmd} ${argv.join(' ')}`)
  const r = spawnSync(cmd, argv, { cwd, env, stdio: 'inherit', shell: process.platform === 'win32' })
  if (r.status !== 0 && !allowFail) throw new Error(`${cmd} ${argv.join(' ')} exited ${r.status}`)
  return r.status ?? 1
}
const output = (/** @type {string} */ cmd, /** @type {string[]} */ argv, cwd = repo) => {
  const r = spawnSync(cmd, argv, { cwd, env, encoding: 'utf8' })
  return r.status === 0 ? r.stdout.trim() : ''
}

function checkNode() {
  // Angular CLI 22 requires Node ≥ 22.22.3 (or ≥ 24.15); Qat needs ≥ 22.12
  const [maj, min, pat] = process.versions.node.split('.').map(Number)
  const ok = maj > 24 || (maj === 24 && min >= 15) || (maj === 22 && (min > 22 || (min === 22 && pat >= 3)))
  if (!ok) throw new Error(`Node ${process.versions.node}: the Angular CLI needs ≥ 22.22.3 or ≥ 24.15. Run this script with Node 24.`)
}

function cloneHarness() {
  if (existsSync(join(harness, '.git'))) {
    const head = output('git', ['-C', harness, 'rev-parse', 'HEAD'])
    if (head !== HARNESS_COMMIT) throw new Error(`${harness} is at ${head}, not ${HARNESS_COMMIT}: pass another --dir or remove it`)
    log(`harness: reusing ${harness} @ ${head}`)
    return
  }
  log(`harness: fetching ${HARNESS_REPO} @ ${HARNESS_COMMIT} into ${harness}`)
  mkdirSync(harness, { recursive: true })
  run('git', ['init', '-q'], harness)
  run('git', ['remote', 'add', 'origin', HARNESS_REPO], harness)
  run('git', ['fetch', '-q', '--depth', '1', 'origin', HARNESS_COMMIT], harness)
  run('git', ['checkout', '-q', '--detach', 'FETCH_HEAD'], harness)
}

function installHarness() {
  const done = ['webdriver-ts/dist/benchmarkRunner.js', 'server/node_modules', 'webdriver-ts-results/node_modules', 'node_modules'].every((p) => existsSync(join(harness, p)))
  if (done && flag('--skip-install')) return log('harness: installed (reused)')
  log('harness: npm ci (root, webdriver-ts, webdriver-ts-results, server)')
  // (the root devDependencies have an upstream peer conflict, eslint 10 vs eslint-plugin-react;
  // they are lint tools only, so the root install accepts it)
  run('npm', ['ci', '--legacy-peer-deps', '--ignore-scripts', '--no-audit', '--no-fund'], harness)
  run('npm', ['run', 'install-local'], harness)
}

function buildQat() {
  const fw = join(harness, 'frameworks/keyed/qat')
  if (!flag('--skip-repo-build')) {
    log('qat: pnpm install && pnpm build (this repo)')
    run('pnpm', ['install', '--frozen-lockfile'], repo)
    run('pnpm', ['build'], repo)
  }
  log('qat: copying benchmarks/official/frameworks/keyed/qat into the harness')
  rmSync(fw, { recursive: true, force: true })
  cpSync(join(here, 'frameworks/keyed/qat'), fw, { recursive: true, filter: (src) => !/[\\/](node_modules|dist|vendor)$|package-lock\.json$/.test(src) })
  // Qat is not on npm: the four packages are packed from this repo, exactly as they would be
  // published (`pnpm pack` writes workspace:* as the versions), and installed from the tarballs
  mkdirSync(join(fw, 'vendor'))
  for (const p of QAT_PACKAGES) run('pnpm', ['pack', '--pack-destination', join(fw, 'vendor')], join(repo, 'packages', p))
  // (named without their version, `vendor/qatjs-compiler.tgz`: package.json does not change with a release)
  for (const f of readdirSync(join(fw, 'vendor'))) {
    const m = /^(.+?)-\d+\.\d+\.\d+(?:-[\w.]+)?\.tgz$/.exec(f)
    if (m) renameSync(join(fw, 'vendor', f), join(fw, 'vendor', m[1] + '.tgz'))
  }
  // (npm install, not npm ci: the tarballs' integrity changes with every build, so the lockfile is
  // written here; the harness reads the qat version from it)
  run('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund'], fw)
  run('npm', ['run', 'build-prod'], fw)
}

function buildReference(/** @type {string} */ dir) {
  const fw = join(harness, 'frameworks/keyed', dir)
  if (!existsSync(join(fw, 'package.json'))) throw new Error(`the harness has no frameworks/keyed/${dir}`)
  log(`${dir}: npm ci && npm run build-prod`)
  // (the harness's lockfile, exactly; no install scripts: external code runs only in its build)
  if (!(flag('--skip-install') && existsSync(join(fw, 'node_modules')))) run('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], fw)
  run('npm', ['run', 'build-prod'], fw)
}

/** @type {any[] | undefined} */ let listing
/** the harness server's framework listing (versions from each package-lock.json); cached once read */
async function ls({ fresh = false } = {}) {
  if (listing && !fresh) return listing
  const r = await fetch(`http://localhost:${port}/ls`, { headers: { connection: 'close' } })
  if (!r.ok) throw new Error(`/ls ${r.status}`)
  return (listing = /** @type {any[]} */ (await r.json()))
}

async function startServer() {
  try {
    await ls({ fresh: true })
    throw new Error(`something already answers on http://localhost:${port}/ls: stop it or pass --port`)
  } catch (e) {
    if (String(e).includes('already answers')) throw e
  }
  log(`server: npm start (port ${port})`)
  const child = spawn('npm', ['start'], { cwd: join(harness, 'server'), env, stdio: ['ignore', 'inherit', 'inherit'], detached: process.platform !== 'win32', shell: process.platform === 'win32' })
  child.on('exit', (code, signal) => log(`server exited (${code ?? signal})`))
  const stop = () => {
    try {
      if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'])
      else process.kill(-(/** @type {number} */ (child.pid)), 'SIGTERM')
    } catch {
      /* already gone */
    }
  }
  process.on('exit', stop)
  for (let i = 0; i < 120; i++) {
    try {
      await ls({ fresh: true })
      return stop
    } catch {
      await new Promise((r) => setTimeout(r, 500))
    }
  }
  stop()
  throw new Error('server did not start')
}

function chromeVersion() {
  const bin = opt('--chrome')
  if (!bin && process.platform === 'darwin') return output('defaults', ['read', '/Applications/Google Chrome.app/Contents/Info', 'CFBundleShortVersionString'])
  return output(bin ?? 'google-chrome', ['--version']).replace(/^\D+/, '')
}

function machine() {
  const osName = process.platform === 'darwin' ? `macOS ${output('sw_vers', ['-productVersion'])}` : `${os.type()} ${os.release()}`
  const cpus = os.cpus()
  return `${osName}, ${cpus[0]?.model ?? 'cpu'} (${cpus.length} cores, ${Math.round(os.totalmem() / 2 ** 30)} GB), Chrome ${chromeVersion() || '?'}, Node ${process.versions.node}`
}

// ---- the table, computed as webdriver-ts-results computes it (src/Common.ts, src/store.ts) ----

const mean = (/** @type {number[]} */ v) => v.reduce((a, b) => a + b, 0) / v.length
const median = (/** @type {number[]} */ v) => {
  const s = [...v].sort((a, b) => a - b)
  const m = s.length >> 1
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}
/** sample standard deviation (jStat.stdev(v, true)) */
const stdev = (/** @type {number[]} */ v) => (v.length < 2 ? 0 : Math.sqrt(v.reduce((a, b) => a + (b - mean(v)) ** 2, 0) / (v.length - 1)))
const round = (/** @type {number} */ x, d = 2) => Number(x.toFixed(d))
const TYPES = { 0: 'cpu', 1: 'memory', 5: 'size' }
const unitOf = (/** @type {string} */ id, /** @type {string} */ type) => (type === 'cpu' || id.startsWith('43_') ? 'ms' : type === 'memory' ? 'MB' : 'kB')

/**
 * @param {{ framework: string, benchmark: string, values: Record<string, number[]> }[]} raw  webdriver-ts/results.json
 * @param {{ id: string, label: string, type: number }[]} benchmarks  from webdriver-ts-results/src/results.ts
 * @param {{ name: string, version: string, dir: string, full: string }[]} frameworks
 */
export function table(raw, benchmarks, frameworks) {
  const rows = []
  for (const b of benchmarks) {
    const type = /** @type {any} */ (TYPES)[b.type]
    if (!type) continue
    const key = type === 'cpu' ? 'total' : 'DEFAULT' // the default CPU duration mode is "total"
    /** @type {Record<string, any>} */ const values = {}
    for (const f of frameworks) {
      // (the results app reads the values rounded to 2 decimals, as createResultJS writes results.ts)
      const v = raw.find((r) => r.framework === f.full && r.benchmark === b.id)?.values[key]?.filter((x) => x != null).map((x) => round(x))
      if (!v?.length) continue
      values[f.name] = { mean: round(mean(v)), median: round(median(v)), ci: round((1.959964 * stdev(v)) / Math.sqrt(v.length)), n: v.length }
    }
    // factor: relative to the fastest, on the median (the results app's default display mode)
    const min = Math.min(...Object.values(values).map((x) => x.median))
    for (const x of Object.values(values)) x.factor = round(x.median / min)
    rows.push({ id: b.id, label: b.label, type, unit: unitOf(b.id, type), values })
  }
  /** @type {Record<string, Record<string, number|null>>} */ const geo = { cpu: {}, memory: {}, size: {} }
  for (const type of ['cpu', 'memory', 'size']) {
    const rs = rows.filter((r) => r.type === type)
    for (const f of frameworks) {
      let sum = 0
      let has = false
      rs.forEach((r, i) => {
        const x = r.values[f.name]
        if (x && Number.isFinite(x.factor)) (has = true), (sum += (type === 'cpu' ? CPU_WEIGHTS[i] : 1) * Math.log(x.factor))
      })
      // (the official sum of weights runs over every row of the type, present or not)
      const w = type === 'cpu' ? CPU_WEIGHTS.slice(0, rs.length).reduce((a, b) => a + b, 0) : rs.length
      geo[type][f.name] = has ? round(Math.exp(sum / w)) : null
    }
  }
  return { rows, geometricMean: geo.cpu, geometricMeanByType: geo }
}

export function markdown(/** @type {any} */ data) {
  const fs = [...data.frameworks].sort((a, b) => (data.geometricMean[a.name] ?? Infinity) - (data.geometricMean[b.name] ?? Infinity))
  const head = `| | ${fs.map((f) => `${f.name} ${f.version}`).join(' | ')} |\n|---|${fs.map(() => '---').join('|')}|`
  const cell = (/** @type {any} */ x, /** @type {string} */ type) => (x ? `${x.median}${type === 'cpu' ? ` ± ${x.ci}` : ''} (${x.factor.toFixed(2)})` : '—')
  const section = (/** @type {string} */ type, /** @type {string} */ title) => {
    const rs = data.rows.filter((/** @type {any} */ r) => r.type === type)
    if (!rs.length) return ''
    const lines = rs.map((/** @type {any} */ r) => `| ${r.id} ${r.label} (${r.unit}) | ${fs.map((f) => cell(r.values[f.name], type)).join(' | ')} |`)
    const g = data.geometricMeanByType[type]
    lines.push(`| **geometric mean${type === 'cpu' ? ' (weighted)' : ''}** | ${fs.map((f) => (g[f.name] == null ? '—' : `**${g[f.name].toFixed(2)}**`)).join(' | ')} |`)
    return `### ${title}\n\n${head}\n${lines.join('\n')}\n`
  }
  const h = data.harness
  return `# js-framework-benchmark (official harness)${data.smoke ? ' — SMOKE RUN, not results' : ''}\n\n` +
    `- harness: [${h.repo}](https://github.com/${h.repo}) @ \`${h.commit}\`\n- date: ${h.date}\n- machine: ${h.machine}\n- ${h.notes}\n\n` +
    `Cells: median${' ± 95% CI (CPU)'} (factor vs. the fastest). Frameworks sorted by the weighted CPU geometric mean.\n\n` +
    section('cpu', 'Duration (ms)') + '\n' + section('memory', 'Memory (MB)') + '\n' + section('size', 'Size and first paint') +
    `\n| framework | dir | version | build |\n|---|---|---|---|\n${data.frameworks.map((/** @type {any} */ f) => `| ${f.name} | ${f.dir} | ${f.version} | ${f.build ?? ''} |`).join('\n')}\n`
}

async function computeTable(/** @type {{ started: Date, minutes?: number, load: number[], failed: string[] }} */ info) {
  const wd = join(harness, 'webdriver-ts')
  log('results: createResultJS (results.json + the results app data)')
  run('node', ['dist/createResultJS.js'], wd)
  // the official results app (best effort): http://localhost:<port>/webdriver-ts-results/dist/index.html
  run('npm', ['run', 'build'], join(harness, 'webdriver-ts-results'), { allowFail: true })
  const raw = JSON.parse(readFileSync(join(wd, 'results.json'), 'utf8'))
  const resultsTs = readFileSync(join(harness, 'webdriver-ts-results/src/results.ts'), 'utf8')
  const benchmarks = JSON.parse(/export const benchmarks = (.*);/.exec(resultsTs)?.[1] ?? '[]')
  const known = await ls()
  const frameworks = dirs.map((d) => {
    const l = known.find((x) => x.type === 'keyed' && x.directory === d)
    return { name: /** @type {any} */ (FRAMEWORKS)[d] ?? d, version: Object.values(l?.versions ?? {}).join(' + ') || l?.version || '?', dir: `keyed/${d}`, full: l?.frameworkVersionString ?? d, ...(/** @type {any} */ (BUILDS)[d] ? { build: /** @type {any} */ (BUILDS)[d] } : {}) }
  })
  const t = table(raw, benchmarks, frameworks)
  const iterations = count ? `--count ${count} (every CPU and memory benchmark)` : 'the harness defaults (CPU 15 runs, select row 25, memory 1, size 1)'
  const data = {
    harness: {
      repo: 'krausest/js-framework-benchmark',
      commit: HARNESS_COMMIT,
      date: info.started.toISOString(),
      machine: machine(),
      notes: [
        smoke ? 'SMOKE RUN (1 iteration, machine not idle): proves the pipeline, NOT results.' : 'Measured run.',
        `Runner: webdriver-ts benchmarkRunner (puppeteer), ${flag('--headed') ? 'headed' : 'headless'} Chrome, CPU throttling as the harness sets it; iterations: ${iterations}.`,
        `Benchmarks: the harness defaults (CPU 01–09, memory 21/22/25, size 41–43; startup/lighthouse is not in its default set).`,
        'Values as the official results app computes them: CPU "total" duration; mean, median, 95% CI = 1.96·sd/√n; factor = median / the fastest median (the app\'s default display mode); geometricMean = the weighted geometric mean of the CPU factors (official weights); geometricMeanByType adds memory and size (unweighted).',
        `Load average at start: ${info.load.map((x) => x.toFixed(2)).join(' ')}.` + (info.minutes ? ` Bench duration: ${info.minutes.toFixed(1)} min.` : ''),
        'Qat: the .qx app of benchmarks/js-framework-benchmark/src/qat-qx, built by `qatjs compress` from locally packed tarballs (Qat is not on npm).',
        ...(info.failed.length ? [`Failures: ${info.failed.join('; ')}`] : []),
      ].join(' '),
    },
    ...(smoke ? { smoke: true } : {}),
    frameworks: frameworks.map(({ name, version, dir, build }) => ({ name, version, dir, ...(build ? { build } : {}) })),
    rows: t.rows,
    geometricMean: t.geometricMean,
    geometricMeanByType: t.geometricMeanByType,
  }
  const day = info.started.toISOString().slice(0, 10)
  const resultsDir = join(here, 'results')
  mkdirSync(resultsDir, { recursive: true })
  const md = markdown(data)
  if (smoke) {
    writeFileSync(join(resultsDir, `smoke-${day}.md`), md)
    writeFileSync(join(resultsDir, `smoke-${day}.json`), JSON.stringify(data, null, 2) + '\n')
    log(`wrote benchmarks/official/results/smoke-${day}.{md,json} (smoke: examples/docs/data is not touched)`)
  } else {
    const json = join(repo, 'examples/docs/data/benchmark.json')
    mkdirSync(dirname(json), { recursive: true })
    writeFileSync(json, JSON.stringify(data, null, 2) + '\n')
    writeFileSync(join(resultsDir, `${day}.md`), md)
    writeFileSync(join(resultsDir, `${day}.json`), JSON.stringify(data, null, 2) + '\n')
    log(`wrote examples/docs/data/benchmark.json and benchmarks/official/results/${day}.{md,json}`)
  }
  console.log('\n' + md)
}

async function main() {
  checkNode()
  const started = new Date()
  const load = os.loadavg()
  /** @type {string[]} */ const failed = []
  cloneHarness()
  let minutes
  if (!flag('--table-only')) {
    installHarness()
    for (const d of dirs) d === 'qat' ? buildQat() : buildReference(d)
  }
  const stop = await startServer()
  try {
    if (!flag('--table-only')) {
      const wd = join(harness, 'webdriver-ts')
      const fwArgs = ['--framework', ...dirs.map((d) => `keyed/${d}`)]
      const chrome = opt('--chrome') ? ['--chromeBinary', /** @type {string} */ (opt('--chrome'))] : []
      const headless = flag('--headed') ? [] : ['--headless']
      log('isKeyed: the harness checks each implementation is keyed and its HTML matches vanillajs')
      if (run('node', ['dist/isKeyed.js', ...headless, ...chrome, ...fwArgs], wd, { allowFail: true }) !== 0) failed.push('isKeyed reported an error')
      // fresh results for these frameworks (others' files, if any, stay)
      const prefixes = (await ls()).filter((l) => l.type === 'keyed' && dirs.includes(l.directory)).map((l) => `${l.frameworkVersionString}_`)
      for (const sub of ['results', 'traces']) {
        const p = join(wd, sub)
        if (existsSync(p)) for (const f of readdirSync(p)) if (prefixes.some((x) => f.startsWith(x))) rmSync(join(p, f), { force: true })
      }
      log(`bench: ${dirs.length} frameworks, ${count ? `--count ${count}` : 'default iterations'} (the long part)`)
      const t0 = Date.now()
      const bench = ['dist/benchmarkRunner.js', ...headless, ...chrome, ...(count ? ['--count', count] : []), ...(opt('--benchmark') ? ['--benchmark', ...(/** @type {string} */ (opt('--benchmark'))).split(',')] : []), ...fwArgs]
      if (run('node', bench, wd, { allowFail: true }) !== 0) failed.push('benchmarkRunner reported failed benchmarks (see its log)')
      minutes = (Date.now() - t0) / 60000
      log(`bench: ${minutes.toFixed(1)} min`)
    }
    await computeTable({ started, minutes, load, failed })
  } finally {
    stop()
  }
  if (failed.length) {
    console.error(`\n[official] completed with failures: ${failed.join('; ')}`)
    process.exitCode = 1
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) main().catch((e) => {
  console.error(`\n[official] ${e instanceof Error ? e.message : e}`)
  process.exit(1)
})
