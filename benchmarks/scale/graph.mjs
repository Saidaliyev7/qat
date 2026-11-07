// The program graph's cost gate (Phase 8 B1, additions §6.3), on the scale app:
//   compress — this toolchain against another (`--base`: a checkout without the graph, built), the
//              builds interleaved: clean, no change, one file (a leaf component, the shared header,
//              the store), the median of `--runs`; the gate is ≤ 5 % on each;
//   dev      — one file's transform, in process: the compile with and without its program graph, and
//              the graph's update (the file's segment replaced), per file, the median of 50; the
//              gate is ≤ 1 ms; and the debounced write of .qat/graph.json that follows (off the
//              transform's path);
//   size     — graph.json's nodes and edges, and the route slices' sizes (gzip).
//   slices   — (--only slices) the files each build writes for the graph and its time, in process (D207)
//   stages   — (--only stages) the graph's work by stage (QAT_GRAPH_TIMES=1), per toolchain: --bins name=bin/qatjs.js,…
//   node graph.mjs --base <bin/qatjs.js of the checkout to compare with> [--runs 5] [--label phase-8-b1] [--only compress|dev|size|slices]
import { execFileSync, spawnSync } from 'node:child_process'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'

const here = import.meta.dirname
const app = join(here, 'app')
const arg = (n, d) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : d)
const qat = join(here, '../../packages/toolchain/bin/qatjs.js')
const base = arg('--base', null)
const RUNS = Number(arg('--runs', 5))
const label = arg('--label', null)
const only = arg('--only', null)
const median = (a) => [...a].sort((x, y) => x - y)[a.length >> 1]
const out = { runs: RUNS }

execFileSync(process.execPath, [join(here, 'generate.js')], { stdio: 'ignore' })

if (!only || only === 'compress') {
  if (!base) throw new Error('graph.mjs: --base <bin/qatjs.js> (a checkout without the program graph, built) to compare with')
  /** one build: the time compress reports, in ms (to the ms: `result.ms` through --json is not printed, so the line's two decimals and the process's wall time) */
  const build = (bin, flags = []) => {
    const t0 = performance.now()
    const text = execFileSync(process.execPath, [bin, 'compress', app, ...flags], { encoding: 'utf8', maxBuffer: 64 << 20 })
    return { ms: Math.round(Number(/in ([\d.]+) s/.exec(text)?.[1]) * 1000), wall: Math.round(performance.now() - t0) }
  }
  const edit = (file, from, to) => {
    const f = join(app, file)
    const text = readFileSync(f, 'utf8')
    if (!text.includes(from)) throw new Error(`${file} has no ${from}`)
    writeFileSync(f, text.replace(from, to))
    return () => writeFileSync(f, text)
  }
  const EDITS = [
    ['leaf', 'src/components/c299.qx', '>Add<', '>Add one<'],
    ['shared', 'src/components/c0.qx', '>Add<', '>Add one<'],
    ['store', 'src/stores/session.js', "user: 'Ada'", "user: 'Grace'"],
  ]
  /** @type {Record<string, Record<string, { ms: number, wall: number }[]>>} */ const r = { base: {}, graph: {} }
  const push = (k, n, v) => (r[k][n] ??= []).push(v)
  for (let i = 0; i < RUNS; i++)
    for (const [k, bin] of [['base', base], ['graph', qat]]) {
      push(k, 'clean', build(bin, ['--no-cache']))
      push(k, 'noChange', build(bin))
      for (const [name, file, from, to] of EDITS) {
        const undo = edit(file, from, to.replace(/one|Grace/, (w) => `${w} ${i}`))
        try {
          push(k, name, build(bin))
        } finally {
          undo()
        }
        build(bin)
      }
    }
  out.compress = {}
  for (const n of Object.keys(r.base)) {
    const b = median(r.base[n].map((x) => x.ms))
    const g = median(r.graph[n].map((x) => x.ms))
    out.compress[n] = { base: b, graph: g, added: g - b, percent: +((100 * (g - b)) / b).toFixed(1), runs: { base: r.base[n].map((x) => x.ms), graph: r.graph[n].map((x) => x.ms) } }
    console.log(`compress ${n.padEnd(9)} ${String(b).padStart(5)} → ${String(g).padStart(5)} ms  ${g - b >= 0 ? '+' : ''}${g - b} ms (${out.compress[n].percent} %)`)
  }
}

if (!only || only === 'dev') {
  const { compile, compileRoutes, moduleGraph } = await import('@qatjs/compiler')
  const { devGraph } = await import('@qatjs/toolchain/src/program-graph.js').catch(() => import(join(here, '../../packages/toolchain/src/program-graph.js')))
  const FILES = ['src/components/c0.qx', 'src/components/c150.qx', 'src/components/c299.qx', 'src/pages/p1.qx', 'src/pages/p500.qx', 'src/layouts/main.qx', 'src/stores/session.js', 'src/routes.js']
  // the whole app's graph first (dev's after the first page and a navigation or two)
  const g = devGraph(app, { wait: 1e9 })
  const all = []
  const walk = (d) => readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(join(d, e.name)) : /\.(qx|js)$/.test(e.name) && all.push(join(d, e.name))))
  walk(join(app, 'src'))
  const graphOf = (file, code) => (file.endsWith('routes.js') ? compileRoutes(code, { filename: file, program: true }).program : file.endsWith('.qx') ? compile(code, { filename: file, dev: true, hmr: true, program: true }).meta.program : moduleGraph(file, code))
  for (const f of all) g.update(f, graphOf(f, readFileSync(f, 'utf8')))
  g.builder.text()
  out.dev = {}
  for (const rel of FILES) {
    const file = join(app, rel)
    const code = readFileSync(file, 'utf8')
    const plain = []
    const withGraph = []
    const update = []
    for (let i = 0; i < 60; i++) {
      // (the transform's compile as dev runs it, without and with the graph; then the graph's update)
      let t = performance.now()
      if (rel.endsWith('.qx')) compile(code, { filename: file, dev: true, hmr: true })
      else if (rel.endsWith('routes.js')) compileRoutes(code, { filename: file, dev: true })
      const a = performance.now() - t
      t = performance.now()
      let frag
      if (rel.endsWith('.qx')) frag = compile(code, { filename: file, dev: true, hmr: true, program: true }).meta.program
      else if (rel.endsWith('routes.js')) frag = compileRoutes(code, { filename: file, dev: true, program: true }).program
      else frag = moduleGraph(file, code)
      const b = performance.now() - t
      t = performance.now()
      g.update(file, frag)
      const c = performance.now() - t
      if (i >= 10) plain.push(a), withGraph.push(b), update.push(c)
    }
    const added = median(withGraph) - median(plain) + median(update)
    out.dev[rel] = { compile: +median(plain).toFixed(3), compileWithGraph: +median(withGraph).toFixed(3), update: +median(update).toFixed(3), added: +added.toFixed(3) }
    console.log(`dev ${rel.padEnd(26)} compile ${median(plain).toFixed(2)} → ${median(withGraph).toFixed(2)} ms, update ${median(update).toFixed(3)} ms: +${added.toFixed(3)} ms per transform`)
  }
  // the write that follows (debounced: off the transform's path)
  const writes = []
  for (let i = 0; i < 10; i++) {
    g.update(join(app, 'src/components/c299.qx'), graphOf(join(app, 'src/components/c299.qx'), readFileSync(join(app, 'src/components/c299.qx'), 'utf8')))
    const t = performance.now()
    g.flush()
    writes.push(performance.now() - t)
  }
  out.devWrite = { ms: +median(writes).toFixed(1), bytes: readFileSync(g.file).length }
  console.log(`dev .qat/graph.json after one change: ${out.devWrite.ms} ms (${(out.devWrite.bytes / 1e6).toFixed(1)} MB), debounced`)
}

if (!only || only === 'size') {
  execFileSync(process.execPath, [qat, 'compress', app], { stdio: 'ignore' })
  const dist = join(app, 'dist')
  const g = JSON.parse(readFileSync(join(dist, 'graph.json'), 'utf8'))
  const kinds = {}
  for (const n of g.nodes) kinds[n.kind] = (kinds[n.kind] ?? 0) + 1
  const edges = {}
  for (const e of g.edges) edges[e[1]] = (edges[e[1]] ?? 0) + 1
  const files = []
  const walk = (d) => readdirSync(d, { withFileTypes: true }).forEach((e) => (e.isDirectory() ? walk(join(d, e.name)) : files.push(join(d, e.name))))
  walk(join(dist, 'graph/routes'))
  const gz = files.map((f) => gzipSync(readFileSync(f)).length).sort((a, b) => a - b)
  const parts = readdirSync(join(dist, 'graph/chunks')).map((f) => gzipSync(readFileSync(join(dist, 'graph/chunks', f))).length).sort((a, b) => a - b)
  out.size = { nodes: g.nodes.length, edges: g.edges.length, kinds, edgeKinds: edges, bytes: readFileSync(join(dist, 'graph.json')).length, routeSlices: { count: gz.length, min: gz[0], median: gz[gz.length >> 1], max: gz[gz.length - 1] }, chunkParts: { count: parts.length, median: parts[parts.length >> 1], max: parts[parts.length - 1], total: parts.reduce((a, b) => a + b, 0) } }
  console.log(`graph.json ${g.nodes.length} nodes, ${g.edges.length} edges, ${(out.size.bytes / 1e6).toFixed(1)} MB; route slices (gzip) median ${out.size.routeSlices.median} B, largest ${out.size.routeSlices.max} B; chunk parts ${parts.length}, median ${out.size.chunkParts.median} B`)
}
if (only === 'slices') {
  // (D207: slices name chunks; the index maps chunk → part) what each build writes under dist/graph/
  // and graph.json, in process: clean, no change, one file (leaf text, shared text, and the
  // structural edit D200 measured: a new `state` in the shared header c0), the median of RUNS
  const { compress } = await import(join(here, '../../packages/toolchain/src/compress.js'))
  const one = async (flags = {}) => {
    const r = await compress({ root: app, log: null, ...flags })
    return { ms: Math.round(r.ms), worker: Math.round(r.graph.worker), written: r.graph.written }
  }
  const edit = (file, from, to) => {
    const f = join(app, file)
    const text = readFileSync(f, 'utf8')
    if (!text.includes(from)) throw new Error(`${file} has no ${from}`)
    writeFileSync(f, text.replace(from, to))
    return () => writeFileSync(f, text)
  }
  const EDITS = [
    ['leaf', 'src/components/c299.qx', '>Add<', (i) => `>Add one ${i}<`],
    ['shared', 'src/components/c0.qx', '>Add<', (i) => `>Add one ${i}<`],
    ['structural', 'src/components/c0.qx', '  let count = state(0)\n', (i) => `  let count = state(0)\n  let extra${i} = state(${i})\n`],
  ]
  const r = {}
  const push = (n, v) => (r[n] ??= []).push(v)
  await one()
  for (let i = 0; i < RUNS; i++) {
    push('clean', await one({ cache: false }))
    push('noChange', await one())
    for (const [name, file, from, to] of EDITS) {
      const undo = edit(file, from, to(i))
      try {
        push(name, await one())
      } finally {
        undo()
      }
      await one()
    }
  }
  out.slices = {}
  for (const [n, runs] of Object.entries(r)) {
    out.slices[n] = { ms: median(runs.map((x) => x.ms)), worker: median(runs.map((x) => x.worker)), written: median(runs.map((x) => x.written)), runs }
    console.log(`compress ${n.padEnd(10)} ${String(out.slices[n].ms).padStart(5)} ms (graph worker ${out.slices[n].worker} ms), graph files written ${out.slices[n].written}`)
  }
}

if (only === 'stages') {
  // (Phase 8 close-out) the graph's work by stage, per toolchain (`--bins name=bin/qatjs.js,…`; default:
  // this one), interleaved: compress with QAT_GRAPH_TIMES=1 prints the main thread's part, its wait for
  // the worker and the worker's stages (bundle/program.js); clean, no change, one file (a store edit
  // that keeps its interface, one that adds a field, the shared header), the median of RUNS per stage
  const bins = (arg('--bins', null) ?? `head=${qat}`).split(',').map((s) => /** @type {[string, string]} */ (s.split('=')))
  const one = (/** @type {string} */ bin, flags = /** @type {string[]} */ ([])) => {
    const t0 = performance.now()
    const p = spawnSync(process.execPath, [bin, 'compress', app, ...flags], { encoding: 'utf8', maxBuffer: 64 << 20, env: { ...process.env, QAT_GRAPH_TIMES: '1' } })
    if (p.status) throw new Error(p.stderr)
    const line = /qatjs compress: graph times (\{.*\})/.exec(p.stderr)?.[1]
    return { total: Math.round(Number(/in ([\d.]+) s/.exec(p.stdout)?.[1]) * 1000), wall: Math.round(performance.now() - t0), ...(line ? JSON.parse(line) : {}) }
  }
  const edit = (file, from, to) => {
    const f = join(app, file)
    const text = readFileSync(f, 'utf8')
    if (!text.includes(from)) throw new Error(`${file} has no ${from}`)
    writeFileSync(f, text.replace(from, to))
    return () => writeFileSync(f, text)
  }
  const EDITS = [
    ['store', 'src/stores/session.js', "user: 'Ada'", (i) => `user: 'Grace ${i}'`],
    ['storeField', 'src/stores/session.js', "user: 'Ada'", (i) => `user: 'Ada', extra${i}: ${i}`],
    ['shared', 'src/components/c0.qx', '>Add<', (i) => `>Add one ${i}<`],
  ]
  /** @type {Record<string, Record<string, any[]>>} */ const r = {}
  const push = (b, n, v) => ((r[b] ??= {})[n] ??= []).push(v)
  for (let i = 0; i < RUNS; i++)
    for (const [name, bin] of bins) {
      push(name, 'clean', one(bin, ['--no-cache']))
      push(name, 'noChange', one(bin))
      for (const [e, file, from, to] of EDITS) {
        const undo = edit(file, from, to(i))
        try {
          push(name, e, one(bin))
        } finally {
          undo()
        }
        one(bin)
      }
    }
  out.stages = {}
  for (const [name, builds] of Object.entries(r)) {
    out.stages[name] = {}
    for (const [n, runs] of Object.entries(builds)) {
      const keys = [...new Set(runs.flatMap((x) => Object.keys(x)))]
      out.stages[name][n] = Object.fromEntries(keys.map((k) => [k, +median(runs.map((x) => x[k] ?? 0)).toFixed(1)]))
      out.stages[name][n].runs = runs.map((x) => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, +(+v).toFixed(1)])))
      const m = out.stages[name][n]
      console.log(`${name.padEnd(6)} ${n.padEnd(10)} total ${m.total} ms, main ${m.main}, wait ${m.wait}, worker ${m.worker} (${keys.filter((k) => !['total', 'wall', 'main', 'wait', 'worker', 'written'].includes(k)).map((k) => `${k} ${m[k]}`).join(', ')}), written ${m.written}`)
    }
  }
}

if (label) writeFileSync(join(here, 'results', label + '.json'), JSON.stringify(out, null, 2) + '\n')
