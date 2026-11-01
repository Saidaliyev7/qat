// run-memory, split (Phase 14 A): the JS heap a row costs after "create 1,000 rows" — the snapshot
// after the run less the snapshot before it, per 1,000 rows — by type, and by the shares the gate
// asks for: Proxy, signals, owner (owners, computations, list rows), selector map, residue
// (closures, arrays, contexts, the rest). Build with identifiers kept first, so the runtime's
// classes have their names:
//   QAT_BENCH_NAMES=1 node build.js && node heap-split.mjs [qat-qx solid] [--json out.json]
// (heap bytes do not depend on load; the timed rows are bench.js's, never on this build)
import { readFileSync, writeFileSync } from 'node:fs'
import { serve } from './serve.js'
import { chromium } from 'playwright-core'

const args = process.argv.slice(2)
const jsonAt = args.indexOf('--json')
const out = jsonAt >= 0 ? args.splice(jsonAt, 2)[1] : null
const fws = args.length ? args : ['qat-qx', 'solid']
const SHARE = [
  ['Proxy', /Proxy/],
  ['signals', /^object:(Sig|Signal)$/],
  ['owner', /^object:(Computation|Row|Owner|Root)$/],
  ['selector map', /^object:(Map|Set)$|^(map|set) /],
]
const share = (k) => SHARE.find(([, re]) => re.test(k))?.[0] ?? 'residue'

const { server, base } = serve()
const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }), headless: true })
/** a bundle's classes: their name in the snapshot → the name keepNames registers (`Zt` → `Computation`) */
const classes = (fw) => Object.fromEntries([...readFileSync(`build/${fw}/main.js`, 'utf8').matchAll(/(\w+)=class(?: extends [\w$]+)?\{static\{[\w$]+\(this,"(\w+)"\)\}/g)].map((m) => [m[1], m[2]]))
async function snap(fw, run) {
  const named = classes(fw)
  const page = await browser.newPage()
  await page.goto(`${base}/${fw}/`)
  if (run) await page.click('#run')
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('HeapProfiler.enable')
  for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage')
  let chunks = ''
  cdp.on('HeapProfiler.addHeapSnapshotChunk', (e) => (chunks += e.chunk))
  await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false })
  const s = JSON.parse(chunks)
  const f = s.snapshot.meta.node_fields
  const types = s.snapshot.meta.node_types[0]
  const by = new Map()
  for (let i = 0; i < s.nodes.length; i += f.length) {
    const type = types[s.nodes[i + f.indexOf('type')]]
    // (native: the DOM's own C++ objects, the same for every framework, and not in getHeapUsage)
    if (type === 'native') continue
    let name = s.strings[s.nodes[i + f.indexOf('name')]]
    if (name.startsWith('system / Context')) name = 'Context'
    name = named[name] ?? name
    const key = type === 'object' || type === 'closure' ? `${type}:${name}` : type
    by.set(key, (by.get(key) ?? 0) + s.nodes[i + f.indexOf('self_size')])
  }
  await page.close()
  return by
}
const result = { schema: 1, rows: 1000, frameworks: {} }
for (const fw of fws) {
  const [before, after] = [await snap(fw, false), await snap(fw, true)]
  const types = {}
  for (const [k, v] of after) {
    const d = (v - (before.get(k) ?? 0)) / 1000
    if (Math.abs(d) >= 1) types[k] = Math.round(d * 10) / 10
  }
  const shares = {}
  for (const [k, v] of Object.entries(types)) shares[share(k)] = Math.round(((shares[share(k)] ?? 0) + v) * 10) / 10
  const total = Math.round(Object.values(types).reduce((a, b) => a + b, 0))
  result.frameworks[fw] = { bytesPerRow: total, shares, types }
  console.log(`\n== ${fw}: ${total} B per row`)
  for (const [k, v] of Object.entries(shares).sort((a, b) => b[1] - a[1])) console.log(String(v).padStart(8), k)
}
if (out) writeFileSync(out, JSON.stringify(result, null, 2) + '\n')
await browser.close()
server.close()
