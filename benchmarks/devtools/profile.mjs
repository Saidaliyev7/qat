// Where the per-event cost goes: a page's interaction loop (run.mjs's: the heavy page by default,
// or the shop's) under the CPU profiler, in one configuration, self time grouped by function and file.
//
//   node profile.mjs [package|closed|none] [--loop 400] [--page heavy|shop]
import { chromium } from 'playwright-core'
import { dev } from '@qatjs/toolchain/src/dev.js'
import { join } from 'node:path'

const config = process.argv[2] ?? 'package'
const LOOP = process.argv.includes('--loop') ? Number(process.argv[process.argv.indexOf('--loop') + 1]) : 400
const PAGE = process.argv.includes('--page') ? process.argv[process.argv.indexOf('--page') + 1] : 'heavy'
const P = {
  heavy: { root: join(import.meta.dirname, 'app'), url: '/p0', ready: "document.querySelectorAll('section[data-depth]').length >= 300", steps: "[['click', 'p.score button'], ['click', `section.c${(i * 7) % 300} > header > h3`], ['input', 'main.page > input', 'abcd'.slice(0, i % 5)]]" },
  shop: { root: join(import.meta.dirname, '../../examples/shop'), url: '/products/1', ready: "document.querySelector('.detail h1')?.textContent === 'Kettle'", steps: "[['input', 'input.qty', String((i % 9) + 1)], ['click', 'button.add']]" },
}[PAGE]
const server = await dev({ root: P.root, port: 0, devtools: config === 'closed', log: null })
const browser = await chromium.launch({ channel: 'chrome', headless: true })
try {
  const context = await browser.newContext()
  if (config === 'closed') await context.addInitScript(() => sessionStorage.setItem('qat:devtools', 'closed'))
  if (config === 'none') await context.route((u) => /@qatjs\/devtools|packages\/devtools\//.test(u.pathname) && !u.pathname.includes('/replay'), (r) => r.fulfill({ status: 200, contentType: 'text/javascript', body: 'export {}\n' }))
  const page = await context.newPage()
  await page.goto(new URL(P.url, server.url).href)
  await page.waitForFunction(P.ready)
  await page.waitForTimeout(1500)
  const cdp = await context.newCDPSession(page)
  await cdp.send('Profiler.enable')
  await cdp.send('Profiler.setSamplingInterval', { interval: 50 })
  await cdp.send('Profiler.start')
  const [ms, events] = await page.evaluate(async ([n, steps]) => {
    const round = new Function('i', `return ${steps}`)
    let total = 0
    let events = 0
    for (let i = 0; i < n; i++) {
      for (const [type, sel, value] of round(i)) {
        events++
        const el = document.querySelector(sel)
        const t0 = performance.now()
        if (type === 'input') (el.value = value), el.dispatchEvent(new Event('input', { bubbles: true }))
        else el.click()
        total += performance.now() - t0
      }
      await new Promise((r) => setTimeout(r, 0))
    }
    return [total, events]
  }, [LOOP, P.steps])
  const { profile } = await cdp.send('Profiler.stop')
  const dt = profile.timeDeltas
  const self = new Map()
  const byId = new Map(profile.nodes.map((n) => [n.id, n]))
  for (let i = 0; i < profile.samples.length; i++) self.set(profile.samples[i], (self.get(profile.samples[i]) ?? 0) + (dt[i] ?? 0))
  const group = new Map()
  let all = 0
  for (const [id, us] of self) {
    const f = byId.get(id).callFrame
    if (f.functionName === '(idle)' || f.functionName === '(program)') continue
    const key = `${f.functionName || '(anonymous)'} ${f.url.replace(/^https?:\/\/[^/]+/, '').replace(/\?.*$/, '')}:${f.lineNumber + 1}`
    group.set(key, (group.get(key) ?? 0) + us)
    all += us
  }
  console.log(`${PAGE} ${config}: ${events} events, ${ms.toFixed(1)} ms synchronous (${((ms / events) * 1000).toFixed(0)} µs/event); profiled ${(all / 1000).toFixed(1)} ms of JS`)
  for (const [k, us] of [...group].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`${(us / 1000).toFixed(1).padStart(8)} ms  ${((100 * us) / all).toFixed(1).padStart(5)} %  ${k}`)
} finally {
  await browser.close()
  await server.close()
}
