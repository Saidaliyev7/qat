// What each implementation is made of: the code that was written for it (lines that are neither
// empty nor a comment, and characters without white space — a count no formatter moves), its
// files, its configuration, and what it installs.
//   node measure/code.mjs   →   results/code.json
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { here, names } from './lib.mjs'

const CONFIG = /^(vite\.config\.[jt]s|tsconfig\.json|angular\.json|svelte\.config\.js|adapters\/.*|src\/entry\.ssr\.tsx|src\/routes\/\+layout\.js)$/
const walk = (dir, out = []) => {
  for (const n of readdirSync(dir)) {
    if (['node_modules', 'dist', 'server', 'tmp', '.svelte-kit', '.angular'].includes(n)) continue
    const f = join(dir, n)
    statSync(f).isDirectory() ? walk(f, out) : out.push(f)
  }
  return out
}
const lines = (text) => text.split('\n').filter((l) => l.trim() && !/^\s*(\/\/|\/\*|\*|<!--)/.test(l)).length
const chars = (text) => text.replace(/\s+/g, '').length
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
  // (Qat's own packages are this workspace's, not a registry's: what they would install is read from the workspace)
  let installed = existsSync(lock) ? Object.keys(JSON.parse(readFileSync(lock, 'utf8')).packages).filter(Boolean).length : null
  let installNote
  if (installed === null) {
    const repo = join(here, '../..')
    const all = new Set()
    for (const d of direct) {
      const dir = d.replace('@qatjs/', '').replace(/^core$/, 'qat')
      try {
        for (const l of execFileSync('pnpm', ['ls', '--prod', '--depth', 'Infinity', '--parseable'], { cwd: join(repo, 'packages', dir), encoding: 'utf8', maxBuffer: 1 << 28 }).split('\n')) if (l.includes('node_modules')) all.add(l.split('node_modules/').pop())
      } catch {}
    }
    for (const d of direct) all.add(d)
    installed = all.size
    installNote = 'counted in the workspace (pnpm ls --prod of each package): Qat is not installed from a registry here'
  }
  let megabytes = null
  if (existsSync(lock)) megabytes = Math.round(Number(execFileSync('du', ['-sk', join(root, 'node_modules')], { encoding: 'utf8' }).split('\t')[0]) / 1024)
  out[name] = { app: part(app), config: { ...part(config), names: config }, dependencies: { direct: direct.length, names: direct, installed, megabytes, ...(installNote ? { note: installNote } : {}) } }
  console.log(name.padEnd(8), `app ${out[name].app.lines} lines / ${out[name].app.chars} chars in ${out[name].app.files} files; config ${out[name].config.lines} lines in ${config.length} files (${config.join(', ') || 'none'}); deps ${direct.length} direct, ${installed} installed, ${megabytes ?? '?'} MB`)
}
writeFileSync(join(here, 'results/code.json'), JSON.stringify(out, null, 2) + '\n')
