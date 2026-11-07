// The node adapter in its own process, for measure-ssr.js: serves the built app and samples its own
// heap (IPC 'start' → baseline after a GC, sampling every 2 ms; 'stop' → the peak).
import { pathToFileURL } from 'node:url'
import { listen } from '@qatjs/server/node'

const [entry, port] = process.argv.slice(2)
const { handler } = await import(pathToFileURL(entry).href)
await listen(handler, Number(port))
let timer
let s = {}
process.on('message', (m) => {
  if (m === 'start') {
    globalThis.gc()
    const u = process.memoryUsage()
    s = { baseHeap: u.heapUsed, peakHeap: u.heapUsed, peakRss: u.rss }
    timer = setInterval(() => {
      const x = process.memoryUsage()
      s.peakHeap = Math.max(s.peakHeap, x.heapUsed)
      s.peakRss = Math.max(s.peakRss, x.rss)
    }, 2)
    process.send('started')
  } else if (m === 'stop') {
    clearInterval(timer)
    process.send(s)
  }
})
process.send('ready')
