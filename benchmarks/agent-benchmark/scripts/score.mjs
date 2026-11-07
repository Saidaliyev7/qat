// Score one run folder: start the API and the framework's dev server, run the task's hidden test,
// build for production, and classify the outcome:
//   pass | not-done (nothing changed) | build (no dev server, an error overlay, or the build fails)
//   | runtime (an uncaught error in the page) | behaviour (the page runs, the test's expectations fail)
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { createServer } from 'node:net'
import { join, relative } from 'node:path'
import { startAPI } from '../api/server.mjs'
import { BENCH } from './prepare.mjs'

const QAT = join(BENCH, '../../packages/toolchain/bin/qatjs.js')
/** a child process, awaited without blocking this one (the API answers from here meanwhile) */
const run = (/** @type {string[]} */ args, /** @type {any} */ opts) =>
  new Promise((ok) => {
    const p = spawn(process.execPath, args, { ...opts, stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    p.stdout.on('data', (d) => (stdout += d))
    p.stderr.on('data', (d) => (stderr += d))
    const timer = setTimeout(() => p.kill(), opts.timeout ?? 180_000)
    p.on('close', (status) => (clearTimeout(timer), ok({ status, stdout, stderr })))
  })
const freePort = () => new Promise((ok) => { const s = createServer(); s.listen(0, () => { const p = s.address().port; s.close(() => ok(p)) }) })

/** a hash of the folder's src/ (to tell "nothing done" from a wrong answer) */
export function srcHash(dir) {
  const h = createHash('sha1')
  const walk = (d) => { for (const n of readdirSync(d).sort()) { const p = join(d, n); statSync(p).isDirectory() ? walk(p) : h.update(relative(dir, p) + '\0' + readFileSync(p)) } }
  if (existsSync(join(dir, 'src'))) walk(join(dir, 'src'))
  return h.digest('hex')
}

async function waitFor(url, ms = 30_000) {
  const t = Date.now()
  while (Date.now() - t < ms) {
    try { if ((await fetch(url)).status < 500) return true } catch {}
    await new Promise((r) => setTimeout(r, 200))
  }
  return false
}

/**
 * @param {string} dir
 * @param {string} task
 * @param {'react' | 'qat'} fw
 */
export async function score(dir, task, fw) {
  const t0 = Date.now()
  const notDone = srcHash(dir) === srcHash(join(BENCH, 'templates', fw))
  const api = await startAPI(0)
  const port = await freePort()
  const env = { ...process.env, API_URL: `http://localhost:${api.port}`, BROWSER: 'none' }
  const server = fw === 'react'
    ? spawn(process.execPath, [join(BENCH, 'node_modules/vite/bin/vite.js'), '--port', String(port), '--strictPort'], { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'] })
    : spawn(process.execPath, [QAT, 'dev', dir, '--port', String(port), '--no-open', '--force', '--proxy', `/api=http://localhost:${api.port}`], { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'] })
  let serverLog = ''
  server.stdout.on('data', (d) => (serverLog += d))
  server.stderr.on('data', (d) => (serverLog += d))
  const result = { task, fw, pass: false, category: 'behaviour', detail: '', notDone, ms: 0 }
  try {
    if (!(await waitFor(`http://localhost:${port}/`))) return Object.assign(result, { category: 'build', detail: 'the dev server did not start: ' + serverLog.slice(-400) })
    const r = await run([join(BENCH, 'node_modules/@playwright/test/cli.js'), 'test', `${task}.spec.js`, '--config', join(BENCH, 'scripts/pw.config.mjs'), '--reporter=json'], { cwd: join(BENCH, 'scripts'), env: { ...env, BASE_URL: `http://localhost:${port}` } })
    let report
    try { report = JSON.parse(r.stdout) } catch { return Object.assign(result, { category: 'behaviour', detail: 'no test report: ' + (r.stderr || r.stdout).slice(-400) }) }
    const tests = report.suites.flatMap(function all(s) { return [...(s.specs ?? []).flatMap((sp) => sp.tests), ...(s.suites ?? []).flatMap(all)] })
    const runs = tests.flatMap((t) => t.results)
    const diag = runs.flatMap((x) => (x.attachments ?? []).filter((a) => a.name === 'diagnostics').map((a) => JSON.parse(Buffer.from(a.body, 'base64').toString())))
    const passed = tests.length > 0 && tests.every((t) => t.results.every((x) => x.status === 'passed'))
    const errors = runs.flatMap((x) => x.errors ?? []).map((e) => String(e.message ?? '').replace(/\x1b\[[0-9;]*m/g, '').split('\n')[0])
    if (!passed) {
      const overlay = diag.some((d) => d.overlay)
      const pageErrors = diag.flatMap((d) => d.pageErrors)
      const compileish = pageErrors.some((e) => /SyntaxError|Failed to fetch dynamically imported module|does not provide an export|Cannot use import/.test(e))
      result.category = notDone ? 'not-done' : overlay || compileish ? 'build' : pageErrors.length ? 'runtime' : 'behaviour'
      result.detail = [...new Set([...pageErrors.slice(0, 2), ...errors.slice(0, 2)])].join(' | ').slice(0, 500)
      return result
    }
    // the production build must succeed too
    const build = fw === 'react' ? await run([join(BENCH, 'node_modules/vite/bin/vite.js'), 'build', '--logLevel', 'error'], { cwd: dir, timeout: 120_000 }) : await run([QAT, 'compress', dir], { cwd: dir, timeout: 120_000 })
    if (build.status !== 0) return Object.assign(result, { category: 'build', detail: 'the production build failed: ' + (build.stderr || build.stdout).slice(-400) })
    return Object.assign(result, { pass: true, category: 'pass', detail: '' })
  } finally {
    server.kill()
    await api.close()
    result.ms = Date.now() - t0
  }
}
