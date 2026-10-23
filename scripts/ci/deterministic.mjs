// Deterministic output (Phase 7b, additions §6.2.1): an app is copied into two fresh directories
// with different paths, each is built with `qat compress --no-cache`, and the two dist/ folders
// must be byte for byte the same. CI runs it on Linux and macOS and then diffs the two OSes'
// outputs (`--against <dir>`: a dist/ built elsewhere).
//   node scripts/ci/deterministic.mjs [app=examples/shop] [--out <dir>: keep the first dist/ there] [--against <dist>]
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve, sep } from 'node:path'

const repo = resolve(import.meta.dirname, '../..')
const qat = join(repo, 'packages/toolchain/bin/qat.js')

/** every file under dir, relative with `/` */
export function filesOf(/** @type {string} */ dir) {
  /** @type {string[]} */ const out = []
  const walk = (/** @type {string} */ d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name)
      e.isDirectory() ? walk(p) : out.push(relative(dir, p).split(sep).join('/'))
    }
  }
  walk(dir)
  return out.sort()
}

/** the differences between two folders: files only in one, and files whose bytes differ */
export function diffDirs(/** @type {string} */ a, /** @type {string} */ b) {
  const fa = filesOf(a)
  const fb = filesOf(b)
  const problems = []
  for (const f of fa) if (!fb.includes(f)) problems.push(`only in the first: ${f}`)
  for (const f of fb) if (!fa.includes(f)) problems.push(`only in the second: ${f}`)
  for (const f of fa) if (fb.includes(f) && !readFileSync(join(a, f)).equals(readFileSync(join(b, f)))) problems.push(`differs: ${f}`)
  return problems
}

/** a copy of `app` (no node_modules, dist or test output) at `to`, with the app's node_modules linked */
function copyApp(/** @type {string} */ app, /** @type {string} */ to) {
  mkdirSync(to, { recursive: true })
  for (const e of readdirSync(app)) {
    if (['node_modules', 'dist', 'test-results', '.out', 'playwright-report'].includes(e)) continue
    cpSync(join(app, e), join(to, e), { recursive: true })
  }
  symlinkSync(join(app, 'node_modules'), join(to, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir')
}

/**
 * Build `app` twice, in two fresh directories, and diff the outputs.
 * @param {string} app
 * @returns {{ problems: string[], files: number, dist: string, dirs: string[] }}
 */
export function buildTwice(app, { keep = false } = {}) {
  // (Windows: beside the app, on its drive — the temp directory is on C:, and a junction from there
  // to the app's node_modules on another drive left the server build's packages unresolved)
  const base = mkdtempSync(process.platform === 'win32' ? join(app, '..', '.qat-det-') : join(tmpdir(), 'qat-det-'))
  const dirs = [join(base, 'first'), join(base, 'second-copy', 'nested')]
  // (one snapshot of the app, copied twice: the app may change while the builds run)
  const source = join(base, 'source')
  copyApp(app, source)
  rmSync(join(source, 'node_modules'))
  for (const d of dirs) {
    copyApp(source, d)
    rmSync(join(d, 'node_modules'))
    symlinkSync(join(app, 'node_modules'), join(d, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir')
    execFileSync(process.execPath, [qat, 'compress', d, '--no-cache'], { stdio: 'pipe', env: { ...process.env, QAT_MODE: process.env.QAT_MODE ?? '' } })
  }
  const problems = diffDirs(join(dirs[0], 'dist'), join(dirs[1], 'dist'))
  const files = filesOf(join(dirs[0], 'dist')).length
  if (!keep) rmSync(base, { recursive: true, force: true })
  return { problems, files, dist: join(dirs[0], 'dist'), dirs }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(import.meta.filename)) {
  const args = process.argv.slice(2)
  const opt = (/** @type {string} */ n) => (args.includes(n) ? args[args.indexOf(n) + 1] : null)
  const app = resolve(repo, args.find((a, i) => !a.startsWith('--') && !['--out', '--against'].includes(args[i - 1] ?? '')) ?? 'examples/shop')
  const out = opt('--out')
  const against = opt('--against')
  const r = buildTwice(app, { keep: true })
  console.log(`${relative(repo, app)}: built twice in two fresh directories, ${r.files} files: ${r.problems.length ? r.problems.length + ' differences' : 'identical'}`)
  for (const p of r.problems) console.log('  ' + p)
  if (out) rmSync(out, { recursive: true, force: true }), cpSync(r.dist, out, { recursive: true })
  let failed = r.problems.length > 0
  if (against) {
    if (!existsSync(against) || !statSync(against).isDirectory()) throw new Error(`--against ${against}: not a folder`)
    const d = diffDirs(r.dist, against)
    console.log(`against ${against}: ${d.length ? d.length + ' differences' : 'identical'}`)
    for (const p of d) console.log('  ' + p)
    failed ||= d.length > 0
  }
  for (const d of r.dirs) rmSync(resolve(d, '..'), { recursive: true, force: true })
  process.exitCode = failed ? 1 : 0
}
