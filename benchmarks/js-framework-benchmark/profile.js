// CPU profile of one operation (unminified builds), self time by function.
//   node profile.js '#runlots' [qat solid]
import { build } from 'esbuild'
import { transformAsync } from '@babel/core'
import { createRequire } from 'node:module'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { serve } from './serve.js'

const require = createRequire(import.meta.url)
const solid = { name: 'solid', setup: (b) => b.onLoad({ filter: /\.jsx$/ }, async (a) => ({ contents: (await transformAsync(readFileSync(a.path, 'utf8'), { filename: a.path, presets: [require.resolve('babel-preset-solid')] })).code, loader: 'js' })) }
const op = process.argv[2] || '#runlots'
const fws = process.argv.slice(3).length ? process.argv.slice(3) : ['qat', 'solid']
for (const fw of fws) {
  mkdirSync(`build/${fw}-prof`, { recursive: true })
  await build({ entryPoints: [fw === 'qat' ? 'src/qat/main.js' : 'src/solid/main.jsx'], bundle: true, format: 'esm', outfile: `build/${fw}-prof/main.js`, conditions: ['browser', 'production'], plugins: [solid], logLevel: 'error' })
  writeFileSync(`build/${fw}-prof/index.html`, readFileSync('src/shared/index.html', 'utf8'))
}
const { server, base } = serve()
const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }), headless: true })
for (const fw of fws) {
  const totals = new Map()
  for (let r = 0; r < 5; r++) {
    const page = await browser.newPage()
    await page.goto(`${base}/${fw}-prof/`)
    for (let i = 0; i < 3; i++) await page.evaluate(() => (document.querySelector('#run').click(), document.querySelector('#clear').click()))
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Profiler.enable')
    await cdp.send('Profiler.setSamplingInterval', { interval: 50 })
    await cdp.send('Profiler.start')
    await page.evaluate((s) => (document.querySelector(s).click(), document.body.offsetHeight), op)
    const { profile } = await cdp.send('Profiler.stop')
    const dt = new Map()
    profile.samples.forEach((id, i) => dt.set(id, (dt.get(id) || 0) + (profile.timeDeltas[i] || 0)))
    for (const n of profile.nodes) {
      const k = n.callFrame.functionName || '(anon)'
      totals.set(k, (totals.get(k) || 0) + (dt.get(n.id) || 0) / 1000 / 5)
    }
    await page.close()
  }
  console.log(`\n== ${fw} ${op}`)
  for (const [k, v] of [...totals].sort((a, b) => b[1] - a[1]).slice(0, 22)) console.log(v.toFixed(2).padStart(8), 'ms', k)
}
await browser.close()
server.close()
