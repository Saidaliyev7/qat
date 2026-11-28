// What each implementation is made of: the code that was written for it (lines that are neither
// empty nor a comment, and characters without white space — a count no formatter moves), its
// files, its configuration, and what it installs.
//   node measure/code.mjs   →   results/code.json
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { here, names } from './lib.mjs'

const CONFIG = /^(vite\.config\.[jt]s|tsconfig\.json|angular\.json|svelte\.config\.js|adapters\/.*|src\/entry\.ssr\.tsx|src\/routes\/\+layout\.js)$/
const walk = (dir, out = []) => {
  for (const n of readdirSync(dir)) {
    if (['node_modules', 'dist', 'server', 'tmp', '.svelte-kit', '.angular', '.qat'].includes(n)) continue
    const f = join(dir, n)
    statSync(f).isDirectory() ? walk(f, out) : out.push(f)
  }
  return out
}
const lines = (text) => text.split('\n').filter((l) => l.trim() && !/^\s*(\/\/|\/\*|\*|<!--)/.test(l)).length
const chars = (text) => text.replace(/\s+/g, '').length
const mb = (dir) => Math.round(Number(execFileSync('du', ['-sk', dir], { encoding: 'utf8' }).split('\t')[0]) / 1024)
// (the app's packages and the toolchain's own: every @qatjs/* an install of them asks for)
const QAT_PACKAGES = ['qat', 'compiler', 'language', 'toolchain', 'server', 'resume', 'load', 'router', 'devtools-panel', 'graph', 'sync-server', 'schemas', 'ui', 'form', 'store']
const out = {}
for (const name of names) {
  const root = join(here, 'apps', name)
  const files = walk(root).map((f) => relative(root, f)).filter((f) => !/package(-lock)?\.json$|app\.css$|\.d\.ts$/.test(f))
  const part = (list) => ({ files: list.length, lines: list.reduce((n, f) => n + lines(readFileSync(join(root, f), 'utf8')), 0), chars: list.reduce((n, f) => n + chars(readFileSync(join(root, f), 'utf8')), 0) })
  const config = files.filter((f) => CONFIG.test(f))
  const app = files.filter((f) => !CONFIG.test(f))
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const direct = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })
  const lock = join(root, 'package-lock.json')
  let installed = existsSync(lock) ? Object.keys(JSON.parse(readFileSync(lock, 'utf8')).packages).filter(Boolean).length : null
  let megabytes = existsSync(lock) ? mb(join(root, 'node_modules')) : null
  let installNote
  // (Qat's own packages are this workspace's, not a registry's: they are packed as they would be
  // published and installed from the tarballs beside nothing else — what the others' lockfiles and
  // node_modules say, said the same way. The first count read the workspace (`pnpm ls`), which
  // follows its packages into what only their tests use: 273, of which 124 are an install's, D360)
  if (installed === null) {
    const repo = join(here, '../..')
    const tmp = mkdtempSync(join(tmpdir(), 'qat-compare-deps-'))
    mkdirSync(join(tmp, 'vendor'))
    for (const p of QAT_PACKAGES) execFileSync('pnpm', ['pack', '--pack-destination', join(tmp, 'vendor')], { cwd: join(repo, 'packages', p), stdio: 'ignore' })
    const tarballs = Object.fromEntries(readdirSync(join(tmp, 'vendor')).map((f) => ['@qatjs/' + f.replace(/^qatjs-/, '').replace(/-\d.*$/, ''), 'file:./vendor/' + f]))
    const pick = (deps = {}) => Object.fromEntries(Object.keys(deps).map((d) => [d, tarballs[d]]))
    writeFileSync(join(tmp, 'package.json'), JSON.stringify({ name: 'compare-qat-deps', private: true, dependencies: pick(pkg.dependencies), devDependencies: pick(pkg.devDependencies), overrides: tarballs }))
    // (third-party code: nothing younger than two weeks, and none of it run)
    const before = new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10)
    execFileSync('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--before', before], { cwd: tmp, stdio: 'ignore' })
    installed = Object.keys(JSON.parse(readFileSync(join(tmp, 'package-lock.json'), 'utf8')).packages).filter(Boolean).length
    megabytes = mb(join(tmp, 'node_modules'))
    installNote = `packed from this workspace and installed from the tarballs (npm install --ignore-scripts --before ${before}): Qat is not on a registry`
    rmSync(tmp, { recursive: true, force: true })
  }
  out[name] = { app: part(app), config: { ...part(config), names: config }, dependencies: { direct: direct.length, names: direct, installed, megabytes, ...(installNote ? { note: installNote } : {}) } }
  console.log(name.padEnd(8), `app ${out[name].app.lines} lines / ${out[name].app.chars} chars in ${out[name].app.files} files; config ${out[name].config.lines} lines in ${config.length} files (${config.join(', ') || 'none'}); deps ${direct.length} direct, ${installed} installed, ${megabytes ?? '?'} MB`)
}
writeFileSync(join(here, 'results/code.json'), JSON.stringify(out, null, 2) + '\n')
