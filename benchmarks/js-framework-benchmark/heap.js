// Heap snapshot after "create 1,000 rows": self size grouped by constructor/type, per framework.
//   node heap.js [qat|solid ...]
import { serve } from './serve.js'
import { chromium } from 'playwright-core'

const { server, base } = serve()
const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }), headless: true })
for (const fw of process.argv.slice(2).length ? process.argv.slice(2) : ['qat', 'solid']) {
  const page = await browser.newPage()
  await page.goto(`${base}/${fw}/`)
  await page.click('#run')
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('HeapProfiler.enable')
  await cdp.send('HeapProfiler.collectGarbage')
  let chunks = ''
  cdp.on('HeapProfiler.addHeapSnapshotChunk', (e) => (chunks += e.chunk))
  await cdp.send('HeapProfiler.takeHeapSnapshot', { reportProgress: false })
  const snap = JSON.parse(chunks)
  const f = snap.snapshot.meta.node_fields
  const nt = snap.snapshot.meta.node_types[0]
  const N = f.length
  const by = new Map()
  for (let i = 0; i < snap.nodes.length; i += N) {
    const type = nt[snap.nodes[i + f.indexOf('type')]]
    const name = snap.strings[snap.nodes[i + f.indexOf('name')]]
    const size = snap.nodes[i + f.indexOf('self_size')]
    const key = type === 'object' || type === 'closure' ? `${type}:${name}` : type
    const e = by.get(key) || [0, 0]
    e[0] += size
    e[1]++
    by.set(key, e)
  }
  const top = [...by].sort((a, b) => b[1][0] - a[1][0]).slice(0, 25)
  console.log(`\n== ${fw}: total ${(snap.nodes.length / N) | 0} nodes`)
  for (const [k, [size, count]] of top) console.log(String(size).padStart(9), String(count).padStart(7), k)
  await page.close()
}
await browser.close()
server.close()
