// The launch recording (Phase 6, owner's item 12; shot list in recording.md). Nothing is typed in:
//
//   1. runs the story for real in a temp dir — `npm create qatjs` → `qatjs compress`; the sample React
//      checkout (examples/migrate/react-checkout) built with Vite and measured with Lighthouse;
//      `qatjs migrate` in place → `qatjs compress` → Lighthouse again; `git commit` + `git push` to a
//      bare repository in the same temp dir — capturing every command, its output and its time;
//   2. writes the numbers to out/numbers.json and the session to out/session.json;
//   3. renders the session as a terminal-styled page (out/replay.html) that replays it at a fixed
//      pace (waits sped up, durations shown as measured);
//   4. records that replay with Playwright (Chrome, 1280×720) to out/qat-demo.webm, and with
//      ffmpeg, if there is one, trims the lead-in and writes out/qat-demo.mp4 too.
//
//   node launch/record.mjs              all of it
//   node launch/record.mjs --no-video   steps 1–2 only
//   node launch/record.mjs --replay     steps 3–4 from the last out/session.json
//   node launch/record.mjs --keep       keep the temp dir (its path is printed)
//
// Local only (D116): the remote is a bare repository in the temp dir, npm runs with --offline,
// and the packages come from this workspace (launch/node_modules), linked into the temp dir.
import { spawn, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync, chmodSync } from 'node:fs'
import { createServer } from 'node:net'
import { arch, cpus, platform, release, tmpdir } from 'node:os'
import { basename, dirname, extname, join, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { gzipSync } from 'node:zlib'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = join(HERE, '..')
const OUT = join(HERE, 'out')
const MODULES = join(HERE, 'node_modules')
const args = new Set(process.argv.slice(2))
const VIDEO = { width: 1280, height: 720 }

mkdirSync(OUT, { recursive: true })

// ─── 1. the story, for real ─────────────────────────────────────────────────────────────────────

const stripAnsi = (/** @type {string} */ s) => s.replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, '').replace(/\r(?!\n)/g, '\n')
const freePort = () => new Promise((ok) => { const s = createServer(); s.listen(0, () => { const p = /** @type {any} */ (s.address()).port; s.close(() => ok(p)) }) })
const gz = (/** @type {Buffer} */ b) => gzipSync(b, { level: 9 }).length

/** every file a browser can load from dist/ (JS, CSS, HTML), each gzipped on its own */
function measureDist(/** @type {string} */ dist) {
  const files = []
  const walk = (/** @type {string} */ d) => {
    for (const n of readdirSync(d).sort()) {
      const p = join(d, n)
      if (statSync(p).isDirectory()) walk(p)
      else if (['.js', '.css', '.html'].includes(extname(n))) {
        const b = readFileSync(p)
        files.push({ file: relative(dist, p), bytes: b.length, gzip: gz(b) })
      }
    }
  }
  walk(dist)
  const sum = (/** @type {string[]} */ exts) => files.filter((f) => exts.includes(extname(f.file))).reduce((n, f) => n + f.gzip, 0)
  return { gzip: sum(['.js', '.css', '.html']), jsGzip: sum(['.js']), cssGzip: sum(['.css']), htmlGzip: sum(['.html']), bytes: files.reduce((n, f) => n + f.bytes, 0), files }
}

const kB = (/** @type {number} */ b) => (b / 1000).toFixed(1) + ' kB'
const secs = (/** @type {number} */ ms) => (ms < 10_000 ? (ms / 1000).toFixed(2) : (ms / 1000).toFixed(1)) + ' s'

/**
 * Sets up the temp dir: node_modules linked from launch/ (with absolute bin shims, since pnpm's are
 * relative to where they live), a git config of its own, the React app from the migrate sample
 * plus the launch/react overlay, committed and pushed to a bare repository next to it.
 */
function setup() {
  const T = mkdtempSync(join(realpathSync(tmpdir()), 'qat-demo-'))
  const nm = join(T, 'node_modules')
  mkdirSync(join(nm, '.bin'), { recursive: true })
  for (const n of readdirSync(MODULES)) if (n !== '.bin' && !n.startsWith('.')) symlinkSync(join(MODULES, n), join(nm, n), 'dir')
  const bins = {
    'create-qatjs': join(REPO, 'packages/create-qatjs/bin/create-qatjs.js'),
    qat: join(REPO, 'packages/toolchain/bin/qatjs.js'),
    vite: join(realpathSync(join(MODULES, 'vite')), 'bin/vite.js'),
    lighthouse: join(realpathSync(join(MODULES, 'lighthouse')), 'cli/index.js'),
  }
  for (const [name, file] of Object.entries(bins)) {
    writeFileSync(join(nm, '.bin', name), `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(file)} "$@"\n`)
    chmodSync(join(nm, '.bin', name), 0o755)
  }
  writeFileSync(join(T, '.gitconfig'), '[user]\n\tname = Qat Demo\n\temail = demo@localhost\n[init]\n\tdefaultBranch = main\n[commit]\n\tgpgsign = false\n[advice]\n\tdetachedHead = false\n')
  const env = {
    ...process.env,
    PATH: `${join(nm, '.bin')}:${process.env.PATH}`,
    NO_COLOR: '1', FORCE_COLOR: '0', CI: '',
    GIT_CONFIG_GLOBAL: join(T, '.gitconfig'), GIT_CONFIG_NOSYSTEM: '1',
    npm_config_offline: 'true', npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false',
  }
  const app = join(T, 'react-checkout')
  cpSync(join(REPO, 'examples/migrate/react-checkout'), app, { recursive: true })
  cpSync(join(HERE, 'react'), app, { recursive: true })
  writeFileSync(join(app, '.gitignore'), 'node_modules\ndist\n')
  const git = (/** @type {string[]} */ a, cwd = app) => {
    const r = spawnSync('git', a, { cwd, env, encoding: 'utf8' })
    if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr}`)
    return r.stdout.trim()
  }
  git(['init', '--bare', '--quiet', join(T, 'origin.git')], T)
  git(['init', '--quiet'])
  git(['add', '-A'])
  git(['commit', '--quiet', '-m', 'feat: the checkout, in React'])
  git(['remote', 'add', 'origin', join(T, 'origin.git')])
  git(['push', '--quiet', '-u', 'origin', 'main'])
  return { T, env, app, git }
}

/** @typedef {{ id: string, cwd: string, cmd: string, out: string, ms: number, exit: number | null, background?: boolean, notes?: string[] }} Step */

/** runs one command through /bin/sh exactly as it is shown; stdout and stderr in arrival order */
function run(/** @type {string} */ id, /** @type {string} */ cmd, /** @type {string} */ cwd, /** @type {any} */ env) {
  return new Promise((ok, fail) => {
    const t0 = performance.now()
    const p = spawn('/bin/sh', ['-c', cmd], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    p.stdout.on('data', (d) => (out += d))
    p.stderr.on('data', (d) => (out += d))
    p.on('error', fail)
    p.on('close', (exit) => {
      const ms = performance.now() - t0
      /** @type {Step} */
      const step = { id, cwd, cmd, out: stripAnsi(out).replace(/\n+$/, ''), ms, exit }
      log(step)
      if (exit !== 0) fail(Object.assign(new Error(`${cmd} → exit ${exit}\n${step.out}`), { step }))
      else ok(step)
    })
  })
}

/** starts a server in the background (its own process group) and waits until it prints its URL */
function serve(/** @type {string} */ id, /** @type {string} */ cmd, /** @type {string} */ cwd, /** @type {any} */ env) {
  return new Promise((ok, fail) => {
    const t0 = performance.now()
    const p = spawn('/bin/sh', ['-c', `exec ${cmd}`], { cwd, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true })
    let out = ''
    let done = false
    const stop = () => { try { process.kill(-(/** @type {number} */ (p.pid)), 'SIGTERM') } catch {} }
    servers.add(stop)
    const timer = setTimeout(() => { if (!done) (stop(), fail(new Error(`${cmd}: no URL after 30 s\n${out}`))) }, 30_000)
    const onData = async (/** @type {Buffer} */ d) => {
      out += d
      const url = stripAnsi(out).match(/https?:\/\/localhost:\d+/)?.[0]
      if (!url || done) return
      done = true
      clearTimeout(timer)
      for (let i = 0; i < 100; i++) {
        try { if ((await fetch(url)).ok) break } catch {}
        await new Promise((r) => setTimeout(r, 100))
      }
      /** @type {Step} */
      const step = { id, cwd, cmd, out: stripAnsi(out).replace(/\n+$/, ''), ms: performance.now() - t0, exit: null, background: true }
      log(step)
      ok({ step, url, stop })
    }
    p.stdout.on('data', onData)
    p.stderr.on('data', onData)
    p.on('exit', (code) => { if (!done) (clearTimeout(timer), fail(new Error(`${cmd} exited ${code}\n${out}`))) })
  })
}
const servers = new Set()
const stopServers = () => { for (const s of servers) s(); servers.clear() }
process.on('exit', stopServers)
process.on('SIGINT', () => (stopServers(), process.exit(130)))

function log(/** @type {Step} */ s) {
  console.log(`\n$ ${s.cmd}    (${relative(dirname(s.cwd), s.cwd) || '.'}; ${secs(s.ms)}${s.background ? ', background' : ''})`)
  if (s.out) console.log(s.out.replace(/^/gm, '  '))
}

/** the performance numbers from a Lighthouse JSON report */
function lighthouseNumbers(/** @type {string} */ file) {
  const r = JSON.parse(readFileSync(file, 'utf8'))
  if (r.runtimeError) throw new Error(`Lighthouse: ${r.runtimeError.code} ${r.runtimeError.message}`)
  const score = r.categories.performance.score
  if (score == null) throw new Error(`Lighthouse: no performance score in ${file}`)
  const a = (/** @type {string} */ id) => r.audits[id]?.numericValue
  return {
    score: Math.round(score * 100),
    fcpMs: Math.round(a('first-contentful-paint')), lcpMs: Math.round(a('largest-contentful-paint')),
    tbtMs: Math.round(a('total-blocking-time')), speedIndexMs: Math.round(a('speed-index')),
    cls: Number(a('cumulative-layout-shift').toFixed(3)), transferBytes: Math.round(a('total-byte-weight')),
    formFactor: r.configSettings.formFactor, throttlingMethod: r.configSettings.throttlingMethod,
    throttling: r.configSettings.throttling, lighthouseVersion: r.lighthouseVersion, userAgent: r.environment.hostUserAgent,
  }
}
const lhNote = (/** @type {any} */ l, /** @type {string} */ file) =>
  `▸ performance ${l.score} · FCP ${(l.fcpMs / 1000).toFixed(1)} s · LCP ${(l.lcpMs / 1000).toFixed(1)} s · TBT ${l.tbtMs} ms   (from ${file})`
const sizeNote = (/** @type {any} */ m) => `▸ dist/: ${kB(m.gzip)} gzip — ${m.files.length} files (JS ${kB(m.jsGzip)}, CSS ${kB(m.cssGzip)}, HTML ${kB(m.htmlGzip)}), measured by record.mjs`

async function story() {
  const { T, env, app, git } = setup()
  console.log(`temp dir: ${T}`)
  const myApp = join(T, 'my-app')
  /** @type {Step[]} */
  const steps = []
  const lighthouse = (/** @type {number} */ port, /** @type {string} */ name) =>
    `lighthouse http://localhost:${port}/checkout --form-factor=mobile --throttling-method=simulate --only-categories=performance --output=json --output-path=../${name}.lighthouse.json --quiet --chrome-flags=--headless=new`
  try {
    // 1. a new app
    steps.push(await run('create', 'npm create qatjs my-app', T, env))
    const compressNew = await run('compress-new', 'qatjs compress', myApp, env)
    const newApp = measureDist(join(myApp, 'dist'))
    compressNew.notes = [sizeNote(newApp)]
    steps.push(compressNew)

    // 2. the React page, with Vite
    const viteBuild = await run('vite-build', 'vite build', app, env)
    const react = measureDist(join(app, 'dist'))
    viteBuild.notes = [sizeNote(react)]
    steps.push(viteBuild)
    const reactPort = await freePort()
    const vitePreview = await serve('vite-preview', `vite preview --port ${reactPort} --strictPort`, app, env)
    steps.push(vitePreview.step)
    const lhReact = await run('lighthouse-react', lighthouse(reactPort, 'react'), app, env)
    vitePreview.stop()
    const reactLH = lighthouseNumbers(join(T, 'react.lighthouse.json'))
    lhReact.notes = [lhNote(reactLH, '../react.lighthouse.json')]
    steps.push(lhReact)
    cpSync(join(T, 'react.lighthouse.json'), join(OUT, 'react.lighthouse.json'))

    // 3. qatjs migrate, in place
    const migrate = await run('migrate', 'qatjs migrate . --write-package', app, env)
    steps.push(migrate)
    rmSync(join(app, 'dist'), { recursive: true, force: true }) // (so the Qat build is measured alone; qatjs compress would replace it anyway)
    const compressQat = await run('compress-qat', 'qatjs compress', app, env)
    const qat = measureDist(join(app, 'dist'))
    compressQat.notes = [sizeNote(qat)]
    steps.push(compressQat)
    const qatPort = await freePort()
    const qatPreview = await serve('qat-preview', `qatjs preview --port ${qatPort}`, app, env)
    steps.push(qatPreview.step)
    const lhQat = await run('lighthouse-qat', lighthouse(qatPort, 'qat'), app, env)
    qatPreview.stop()
    const qatLH = lighthouseNumbers(join(T, 'qat.lighthouse.json'))
    lhQat.notes = [lhNote(qatLH, '../qat.lighthouse.json')]
    steps.push(lhQat)
    cpSync(join(T, 'qat.lighthouse.json'), join(OUT, 'qat.lighthouse.json'))

    // 4. commit and push (to the bare repository in the temp dir)
    steps.push(await run('commit', 'git add -A && git commit -m "refactor: the checkout, migrated to Qat"', app, env))
    steps.push(await run('push', 'git push origin main', app, env))
    const pushed = git(['--git-dir', join(T, 'origin.git'), 'log', '--oneline', '-1', 'main'], T)

    const summary = migrate.out.match(/(\d+) of (\d+) React constructs converted automatically \((\d+)%\)/)
    const todo = Number(spawnSync('grep', ['-rc', 'TODO:qat', 'src'], { cwd: app, encoding: 'utf8' }).stdout.split('\n').reduce((n, l) => n + Number(l.split(':').pop() || 0), 0))
    const ms = (/** @type {string} */ id) => Math.round(/** @type {Step} */ (steps.find((s) => s.id === id)).ms)
    const versions = Object.fromEntries(['lighthouse', 'vite', 'react', 'react-dom', 'react-router-dom', '@tanstack/react-query', 'zustand', 'styled-components', 'playwright'].map((n) => [n, JSON.parse(readFileSync(join(MODULES, n, 'package.json'), 'utf8')).version]))
    const numbers = {
      recordedAt: new Date().toISOString(),
      machine: { platform: platform(), release: release(), arch: arch(), cpu: cpus()[0]?.model, cores: cpus().length, node: process.version, chrome: reactLH.userAgent },
      versions,
      sizeMethod: 'every .js, .css and .html file in dist/, each gzipped (zlib level 9), summed; 1 kB = 1000 B',
      lighthouseMethod: `one run each, performance only, formFactor ${reactLH.formFactor}, throttling ${reactLH.throttlingMethod} (${JSON.stringify(reactLH.throttling)}); React served by vite preview (gzip on), Qat by qatjs preview (no compression)`,
      newApp: { createMs: ms('create'), compressMs: ms('compress-new'), gzipBytes: newApp.gzip, jsGzipBytes: newApp.jsGzip, files: newApp.files },
      react: { buildMs: ms('vite-build'), gzipBytes: react.gzip, jsGzipBytes: react.jsGzip, files: react.files, lighthouseMs: ms('lighthouse-react'), lighthouse: { ...reactLH, userAgent: undefined } },
      qat: {
        migrateMs: ms('migrate'), migrate: summary ? { converted: Number(summary[1]), constructs: Number(summary[2]), percent: Number(summary[3]), todoLines: todo } : null,
        compressMs: ms('compress-qat'), gzipBytes: qat.gzip, jsGzipBytes: qat.jsGzip, files: qat.files, lighthouseMs: ms('lighthouse-qat'), lighthouse: { ...qatLH, userAgent: undefined },
      },
      git: { commitMs: ms('commit'), pushMs: ms('push'), pushed, remote: 'a bare repository in the temp dir (origin.git)' },
      reduction: { gzip: Number((1 - qat.gzip / react.gzip).toFixed(3)), factor: Number((react.gzip / qat.gzip).toFixed(1)) },
      steps: steps.map((s) => ({ id: s.id, cmd: s.cmd, cwd: relative(T, s.cwd) || '.', ms: Math.round(s.ms), exit: s.exit, background: s.background ?? false })),
    }
    const tempName = basename(T)
    const session = { numbers, tempName, steps: steps.map((s) => ({ ...s, cwd: join(tempName, relative(T, s.cwd)).replace(/\/$/, '') })) }
    writeFileSync(join(OUT, 'numbers.json'), JSON.stringify(numbers, null, 2) + '\n')
    writeFileSync(join(OUT, 'session.json'), JSON.stringify(session, null, 2) + '\n')
    return session
  } finally {
    stopServers()
    if (args.has('--keep')) console.log(`\nkept: ${T}`)
    else rmSync(T, { recursive: true, force: true })
  }
}

// ─── 2. the replay page ─────────────────────────────────────────────────────────────────────────

// The pace of each command in the replay, in ms: typing, running (the spinner; the real time is
// shown next to it, and "sped up ×n" when it was longer), the output appearing, then a pause.
// A callout shows a measured number large. recording.md's shot list follows these timings.
/** @type {Record<string, { type: number, run: number, out: number, hold: number }>} */
const PACE = {
  create: { type: 700, run: 500, out: 400, hold: 500 },
  'compress-new': { type: 400, run: 400, out: 300, hold: 300 },
  'vite-build': { type: 400, run: 600, out: 500, hold: 300 },
  'vite-preview': { type: 600, run: 300, out: 200, hold: 200 },
  'lighthouse-react': { type: 1000, run: 1500, out: 300, hold: 300 },
  migrate: { type: 600, run: 500, out: 1000, hold: 1300 },
  'compress-qat': { type: 400, run: 400, out: 300, hold: 300 },
  'qat-preview': { type: 500, run: 300, out: 200, hold: 200 },
  'lighthouse-qat': { type: 1000, run: 1500, out: 300, hold: 300 },
  commit: { type: 800, run: 300, out: 600, hold: 700 },
  push: { type: 400, run: 400, out: 300, hold: 1000 },
}

/** the replay's timeline: shots, commands and callouts, all numbers from the session */
function timeline(/** @type {any} */ session) {
  const n = session.numbers
  const s = (/** @type {string} */ id) => ({ kind: 'cmd', ...session.steps.find((x) => x.id === id), pace: PACE[id] })
  return [
    { kind: 'title', ms: 2500 },
    { kind: 'shot', n: 1, caption: 'A new app: npm create qatjs', ms: 300 },
    s('create'), s('compress-new'),
    { kind: 'callout', big: kB(n.newApp.gzipBytes), label: 'a new Qat app, whole build, gzip', ms: 2000 },
    { kind: 'shot', n: 2, caption: 'A React checkout page, built with Vite', ms: 300 },
    s('vite-build'),
    { kind: 'callout', big: kB(n.react.gzipBytes), label: 'React + router + query + zustand + styled-components, gzip', ms: 2000 },
    s('vite-preview'), s('lighthouse-react'),
    { kind: 'callout', big: String(n.react.lighthouse.score), label: `Lighthouse performance, mobile, throttled · LCP ${(n.react.lighthouse.lcpMs / 1000).toFixed(1)} s`, ms: 1900, tone: n.react.lighthouse.score >= 90 ? 'good' : n.react.lighthouse.score >= 50 ? 'mid' : 'bad' },
    { kind: 'shot', n: 3, caption: 'qatjs migrate, in place', ms: 300 },
    s('migrate'), s('compress-qat'),
    { kind: 'callout', big: kB(n.qat.gzipBytes), label: `the same page in Qat, gzip (was ${kB(n.react.gzipBytes)})`, ms: 2000 },
    s('qat-preview'), s('lighthouse-qat'),
    { kind: 'callout', big: String(n.qat.lighthouse.score), label: `Lighthouse performance, mobile, throttled · LCP ${(n.qat.lighthouse.lcpMs / 1000).toFixed(1)} s (was ${n.react.lighthouse.score} · ${(n.react.lighthouse.lcpMs / 1000).toFixed(1)} s)`, ms: 1900, tone: n.qat.lighthouse.score >= 90 ? 'good' : n.qat.lighthouse.score >= 50 ? 'mid' : 'bad' },
    { kind: 'shot', n: 4, caption: 'Commit and push (to a bare repo in the temp dir)', ms: 300 },
    s('commit'), s('push'),
    { kind: 'end', ms: 5000 },
  ]
}

function replayHTML(/** @type {any} */ session) {
  const data = JSON.stringify({ items: timeline(session), numbers: session.numbers, date: session.numbers.recordedAt.slice(0, 10) }).replace(/</g, '\\u003c')
  return `<!doctype html>
<html lang="en" style="background:#0b0e14">
<head>
<meta charset="utf-8" />
<title>Qat demo replay</title>
<style>
:root { --bg: #0b0e14; --term: #11151c; --bar: #1a1f29; --fg: #d7dce5; --dim: #7d8696; --green: #7ee2a8; --blue: #82aaff; --accent: #ffcb6b; --red: #ff6b6b; --mid: #ffa94d; --mono: ui-monospace, 'SF Mono', Menlo, Consolas, monospace; --sans: -apple-system, 'SF Pro Display', 'Helvetica Neue', Arial, sans-serif; }
* { box-sizing: border-box; }
html, body { margin: 0; width: ${VIDEO.width}px; height: ${VIDEO.height}px; overflow: hidden; background: var(--bg); color: var(--fg); }
#stage { position: relative; width: 100%; height: 100%; padding: 56px 40px 40px; }
#caption { position: absolute; top: 14px; left: 40px; right: 40px; height: 32px; display: flex; align-items: center; gap: 12px; font: 600 20px/1 var(--sans); letter-spacing: .01em; opacity: 0; transition: opacity .25s; }
#caption b { display: inline-grid; place-items: center; width: 28px; height: 28px; border-radius: 50%; background: var(--accent); color: #1a1300; font-size: 15px; }
.term { height: 100%; border-radius: 10px; background: var(--term); box-shadow: 0 20px 60px rgba(0,0,0,.5), 0 0 0 1px #232a36; display: flex; flex-direction: column; overflow: hidden; }
.bar { height: 30px; flex: none; background: var(--bar); display: flex; align-items: center; gap: 8px; padding: 0 12px; font: 12px var(--sans); color: var(--dim); }
.bar i { width: 12px; height: 12px; border-radius: 50%; background: #3a4150; } .bar i:nth-child(1) { background: #ff5f57 } .bar i:nth-child(2) { background: #febc2e } .bar i:nth-child(3) { background: #28c840 }
.bar span { margin-left: auto; margin-right: auto; padding-right: 60px; }
#screen { flex: 1; padding: 14px 18px; font: 14.5px/1.5 var(--mono); display: flex; flex-direction: column; justify-content: flex-end; overflow: hidden; }
.line { white-space: pre-wrap; word-break: break-all; min-height: 1.5em; }
.prompt { display: flex; gap: 0; } .prompt .dir { color: var(--blue); } .prompt .sign { color: var(--green); margin: 0 .6ch; } .prompt .cmd { flex: 1; white-space: pre-wrap; word-break: break-all; }
.prompt .badge { flex: none; margin-left: 2ch; color: var(--dim); } .badge.ok { color: var(--green); } .badge.bg { color: var(--blue); }
.caret { display: inline-block; width: .6em; height: 1.1em; background: var(--fg); vertical-align: -.2em; animation: blink 1s steps(1) infinite; } @keyframes blink { 50% { opacity: 0 } }
.out { color: #b9c0cc; } .note { color: var(--accent); }
#callout { position: absolute; right: 64px; top: 104px; min-width: 360px; max-width: 560px; padding: 22px 28px; border-radius: 14px; background: rgba(20,24,32,.96); box-shadow: 0 0 0 1px #2c3443, 0 24px 60px rgba(0,0,0,.6); transform: translateY(20px); opacity: 0; transition: opacity .3s, transform .3s; }
#callout.on { opacity: 1; transform: none; }
#callout .big { font: 700 64px/1 var(--sans); color: var(--accent); letter-spacing: -.02em; } #callout .big.good { color: #0cce6b } #callout .big.mid { color: var(--mid) } #callout .big.bad { color: var(--red) }
#callout .label { margin-top: 8px; font: 18px/1.35 var(--sans); color: var(--fg); }
#card { position: absolute; inset: 0; background: var(--bg); display: grid; place-items: center; opacity: 0; transition: opacity .4s; pointer-events: none; }
#card.on { opacity: 1; }
#card h1 { margin: 0; font: 800 120px/1 var(--sans); letter-spacing: -.04em; text-align: center; } #card h1 em { font-style: normal; color: var(--accent); }
#card p { margin: 16px 0 0; text-align: center; font: 30px var(--sans); color: var(--dim); }
#card table { margin: 30px auto 0; border-collapse: collapse; font: 26px/1.3 var(--sans); } #card td, #card th { padding: 10px 26px; text-align: left; } #card th { font-weight: 500; color: var(--dim); font-size: 18px; text-transform: uppercase; letter-spacing: .08em; }
#card td.num { text-align: right; font-variant-numeric: tabular-nums; font-weight: 700; } #card tr.qat td { color: var(--accent); } #card tr + tr td { border-top: 1px solid #222a36; }
#card .cta { margin-top: 34px; font: 600 30px var(--mono); color: var(--green); text-align: center; }
#footer { position: absolute; left: 40px; right: 40px; bottom: 12px; font: 12.5px var(--sans); color: var(--dim); text-align: center; }
</style>
</head>
<body>
<div id="stage">
  <div id="caption"></div>
  <div class="term"><div class="bar"><i></i><i></i><i></i><span>zsh — qat demo</span></div><div id="screen"></div></div>
  <div id="callout"><div class="big"></div><div class="label"></div></div>
  <div id="card"></div>
  <div id="footer"></div>
</div>
<script>
const D = ${data}
const $ = (s) => document.querySelector(s)
const screen = $('#screen'), caption = $('#caption'), callout = $('#callout'), card = $('#card')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e }
const kB = (b) => (b / 1000).toFixed(1) + ' kB'
const secs = (ms) => (ms < 10000 ? (ms / 1000).toFixed(2) : (ms / 1000).toFixed(1)) + ' s'
const SPIN = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏'
$('#footer').textContent = 'Recorded by launch/record.mjs on ' + D.date + ' · every number measured in this run, on this machine · waits sped up, durations as measured'
function add(node) { screen.append(node); while (screen.children.length > 60) screen.firstChild.remove() }

async function cmd(it) {
  const p = it.pace
  const row = el('div', 'line prompt')
  row.append(el('span', 'dir', '~/' + it.cwd), el('span', 'sign', '$'))
  const text = el('span', 'cmd'); const typed = document.createTextNode(''); const caret = el('span', 'caret'); text.append(typed, caret)
  const badge = el('span', 'badge')
  row.append(text, badge); add(row)
  // type at a steady pace, several characters per frame for a long command
  const chars = [...it.cmd]
  const frames = Math.max(1, Math.round(p.type / 33))
  for (let f = 1; f <= frames; f++) {
    typed.data = chars.slice(0, Math.round((chars.length * f) / frames)).join('')
    await sleep(p.type / frames)
  }
  caret.remove()
  const speed = it.ms / p.run
  const t0 = performance.now()
  let k = 0
  while (performance.now() - t0 < p.run) {
    badge.textContent = SPIN[k++ % SPIN.length] + (speed > 1.5 ? ' running · sped up ×' + Math.round(speed) : ' running')
    await sleep(80)
  }
  badge.textContent = it.background ? '◆ ' + secs(it.ms) + ' · in the background' : '✓ ' + secs(it.ms)
  badge.className = 'badge ' + (it.background ? 'bg' : 'ok')
  const lines = it.out ? it.out.split('\\n') : []
  const notes = it.notes || []
  const all = [...lines.map((l) => ['out', l]), ...notes.map((l) => ['note', l])]
  const gap = all.length ? p.out / all.length : 0
  for (const [cls, l] of all) { add(el('div', 'line ' + cls, l)); if (gap >= 4) await sleep(gap) }
  if (gap < 4) await sleep(p.out)
  await sleep(p.hold)
}

async function play() {
  for (const it of D.items) {
    if (it.kind === 'title') {
      card.innerHTML = '<div><h1><em>Qat</em></h1><p>React, finished. One page, measured live.</p></div>'
      card.classList.add('on'); await sleep(it.ms - 400); card.classList.remove('on'); await sleep(400)
    } else if (it.kind === 'shot') {
      callout.classList.remove('on'); screen.textContent = ''
      caption.innerHTML = ''; caption.append(el('b', '', String(it.n)), el('span', '', it.caption)); caption.style.opacity = 1
      await sleep(it.ms)
    } else if (it.kind === 'cmd') await cmd(it)
    else if (it.kind === 'callout') {
      callout.querySelector('.big').textContent = it.big
      callout.querySelector('.big').className = 'big ' + (it.tone || '')
      callout.querySelector('.label').textContent = it.label
      callout.classList.add('on'); await sleep(it.ms); callout.classList.remove('on'); await sleep(250)
    } else if (it.kind === 'end') {
      const n = D.numbers
      caption.style.opacity = 0
      card.innerHTML = '<div><h1><em>Qat</em></h1><table>' +
        '<tr><th></th><th>gzip</th><th>Lighthouse</th></tr>' +
        '<tr><td>Checkout, React + Vite</td><td class="num">' + kB(n.react.gzipBytes) + '</td><td class="num">' + n.react.lighthouse.score + '</td></tr>' +
        '<tr class="qat"><td>Same page after <code>qatjs migrate</code></td><td class="num">' + kB(n.qat.gzipBytes) + '</td><td class="num">' + n.qat.lighthouse.score + '</td></tr>' +
        '<tr><td>A new app, <code>npm create qatjs</code></td><td class="num">' + kB(n.newApp.gzipBytes) + '</td><td class="num"></td></tr>' +
        '</table><div class="cta">npm create qatjs my-app</div></div>'
      card.classList.add('on'); await sleep(it.ms)
    }
  }
  window.__done = true
}
window.__ready = true
window.play = play
if (!navigator.webdriver) play()
</script>
</body>
</html>
`
}

// ─── 3. the video ───────────────────────────────────────────────────────────────────────────────

async function record(/** @type {any} */ session) {
  const html = join(OUT, 'replay.html')
  writeFileSync(html, replayHTML(session))
  const { chromium } = await import('playwright')
  const raw = join(OUT, '.video')
  rmSync(raw, { recursive: true, force: true })
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  const context = await browser.newContext({ viewport: VIDEO, deviceScaleFactor: 1, recordVideo: { dir: raw, size: VIDEO } })
  const t0 = Date.now()
  const page = await context.newPage()
  await page.goto(pathToFileURL(html).href)
  await page.waitForFunction(() => /** @type {any} */ (window).__ready)
  await page.waitForTimeout(300)
  const lead = (Date.now() - t0) / 1000
  const tPlay = Date.now()
  await page.evaluate(() => /** @type {any} */ (window).play())
  const playSeconds = (Date.now() - tPlay) / 1000
  const video = /** @type {import('playwright').Video} */ (page.video())
  await context.close()
  await browser.close()
  const webm = join(OUT, 'qat-demo.webm')
  const mp4 = join(OUT, 'qat-demo.mp4')
  const recorded = await video.path()
  const ffmpeg = spawnSync('ffmpeg', ['-version']).status === 0
  /** @type {any} */
  const result = { replaySeconds: Number(playSeconds.toFixed(2)), ffmpeg }
  if (ffmpeg) {
    // trim the lead-in (page load) and re-encode: VP9 for the webm, H.264 for the mp4
    const ff = (/** @type {string[]} */ a) => { const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', lead.toFixed(2), '-i', recorded, '-t', playSeconds.toFixed(2), ...a], { encoding: 'utf8' }); if (r.status !== 0) throw new Error('ffmpeg: ' + r.stderr) }
    ff(['-c:v', 'libvpx-vp9', '-crf', '34', '-b:v', '0', '-row-mt', '1', '-an', webm])
    ff(['-c:v', 'libx264', '-crf', '20', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-an', mp4])
    result.mp4 = { file: 'launch/out/qat-demo.mp4', bytes: statSync(mp4).size, seconds: probe(mp4) }
  } else {
    renameSync(recorded, webm)
    console.log('\nffmpeg not found: the webm is Playwright\'s own (with ~' + lead.toFixed(1) + ' s of page load at the start), and there is no mp4')
  }
  rmSync(raw, { recursive: true, force: true })
  result.webm = { file: 'launch/out/qat-demo.webm', bytes: statSync(webm).size, seconds: ffmpeg ? probe(webm) : Number((lead + playSeconds).toFixed(2)), size: `${VIDEO.width}x${VIDEO.height}` }
  return result
}

function probe(/** @type {string} */ file) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' })
  return r.status === 0 ? Number(Number(r.stdout.trim()).toFixed(2)) : null
}

// ─── main ───────────────────────────────────────────────────────────────────────────────────────

const session = args.has('--replay') ? JSON.parse(readFileSync(join(OUT, 'session.json'), 'utf8')) : await story()
const n = session.numbers
console.log(`
new app          ${kB(n.newApp.gzipBytes)} gzip   (create ${secs(n.newApp.createMs)}, compress ${secs(n.newApp.compressMs)})
React + Vite     ${kB(n.react.gzipBytes)} gzip   Lighthouse ${n.react.lighthouse.score}   (build ${secs(n.react.buildMs)}, Lighthouse ${secs(n.react.lighthouseMs)})
after migrate    ${kB(n.qat.gzipBytes)} gzip   Lighthouse ${n.qat.lighthouse.score}   (migrate ${secs(n.qat.migrateMs)}, compress ${secs(n.qat.compressMs)}, Lighthouse ${secs(n.qat.lighthouseMs)})
git              commit ${secs(n.git.commitMs)}, push ${secs(n.git.pushMs)} → ${n.git.pushed}`)

// recording.md's narration with this run's numbers: out/recording.filled.md
const get = (/** @type {string} */ path) => path.split('.').reduce((o, k) => o?.[k], /** @type {any} */ ({ ...n, kB: { newApp: kB(n.newApp.gzipBytes), react: kB(n.react.gzipBytes), qat: kB(n.qat.gzipBytes) } }))
writeFileSync(join(OUT, 'recording.filled.md'), readFileSync(join(HERE, 'recording.md'), 'utf8').replace(/\{\{([\w.]+)\}\}/g, (m, p) => String(get(p) ?? m)))

if (!args.has('--no-video')) {
  n.video = await record(session)
  writeFileSync(join(OUT, 'numbers.json'), JSON.stringify(n, null, 2) + '\n')
  console.log(`video            ${n.video.webm.file}: ${n.video.webm.seconds} s, ${kB(n.video.webm.bytes)}${n.video.mp4 ? `; ${n.video.mp4.file}: ${kB(n.video.mp4.bytes)}` : ''}`)
}
