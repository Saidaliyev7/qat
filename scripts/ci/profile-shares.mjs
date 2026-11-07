// A CPU profile's time by share (D235: Windows' dev cold start): self time per category of the code
// that spent it — the file system watcher, path resolution, module loading, child processes,
// parsing and compiling, the rest of Qat, the rest of Node — and the top functions, as a Markdown
// table. Relative shares only: what one runner's profile can say without a quiet machine.
//
//   node scripts/ci/profile-shares.mjs <file.cpuprofile> [label]
import { readFileSync } from 'node:fs'

const prof = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const label = process.argv[3] ?? process.argv[2]
/** node id → its self time (µs), from the samples and their deltas */
const self = new Map()
prof.samples.forEach((id, i) => self.set(id, (self.get(id) ?? 0) + (prof.timeDeltas[i] ?? 0)))
const CATEGORIES = [
  ['fs watcher', (f, u) => /watch|FSWatcher|FSEvent/i.test(f + u)],
  ['path resolution', (f, u) => /resolve|realpath|normalize|relative|toNamespacedPath/i.test(f) || /node:path|paths\.js|modules\.js/.test(u)],
  ['child processes', (f, u) => /spawn|ChildProcess|exec/i.test(f) || /child_process/.test(u)],
  ['module loading', (f, u) => /node:internal\/(modules|bootstrap|deps\/cjs-module-lexer)|esm\/|loader/i.test(u) || /compileFunction|compileSourceTextModule|compileForInternalLoader|wrapSafe|^dlopen$/.test(f)],
  ['file system', (f, u) => /node:fs|internal\/fs/.test(u) || /readFileSync|statSync|readdirSync|existsSync|openSync|^(read|readFileUtf8|readdir|stat|lstat|open|close|access|realpath)$/.test(f)],
  ['parse/compile (oxc, compiler)', (f, u) => /oxc|@qatjs\/compiler|compiler\/dist|parseSync/.test(u + f)],
  ['qat toolchain (other)', (f, u) => /packages\/toolchain|@qatjs\//.test(u)],
  ['GC and idle', (f) => /\(garbage collector\)|\(idle\)|\(program\)/.test(f)],
]
const shares = new Map()
const fns = new Map()
let total = 0
for (const n of prof.nodes) {
  const us = self.get(n.id) ?? 0
  // (the profiler's own calls — the inspector session that stops it — are not the start's time)
  if (!us || /^node:inspector/.test(n.callFrame.url)) continue
  total += us
  const f = n.callFrame.functionName || '(anonymous)'
  const u = n.callFrame.url || ''
  const cat = CATEGORIES.find(([, test]) => test(f, u))?.[0] ?? 'node (other)'
  shares.set(cat, (shares.get(cat) ?? 0) + us)
  const k = `${f} ${u.replace(/^.*\/(node_modules|packages)\//, '$1/')}:${n.callFrame.lineNumber + 1}`
  fns.set(k, (fns.get(k) ?? 0) + us)
}
const pct = (us) => ((100 * us) / total).toFixed(1) + ' %'
console.log(`### ${label} — ${(total / 1000).toFixed(1)} ms sampled\n\n| share | ms | % |\n|---|---|---|`)
for (const [c, us] of [...shares].sort((a, b) => b[1] - a[1])) console.log(`| ${c} | ${(us / 1000).toFixed(1)} | ${pct(us)} |`)
console.log(`\n| top functions (self) | ms | % |\n|---|---|---|`)
for (const [k, us] of [...fns].sort((a, b) => b[1] - a[1]).slice(0, 15)) console.log(`| \`${k}\` | ${(us / 1000).toFixed(1)} | ${pct(us)} |`)
