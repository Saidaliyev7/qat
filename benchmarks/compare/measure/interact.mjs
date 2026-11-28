// What a user does in the catalog, on a slow phone's CPU (4× slowdown, no network limit): from the
// event to the frame in which the page shows its result, laid out. Each a real key press or click.
//   filter   a letter typed into the search box: 500 rows become those that match
//   clear    the letter deleted: 500 rows again
//   sort     the order changed to price: 500 rows moved
//   favorite one row's star pressed: one button and the count above change
// The first of each kind in a page is given apart ("first"): a framework that loads its code when
// it is first needed pays for it there.
//   node measure/interact.mjs [repeats]   →   results/interact.json
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chrome, here, names, serve, stats } from './lib.mjs'

const REPEATS = Number(process.argv[2] ?? 15)
const browser = await chrome()
const out = {}
/** in the page: the next event of `type`, timed to the frame in which `done()` is true (layout included) */
const armed = (page, type, done) =>
  page.evaluate(
    ([type, done]) => {
      window.__t = new Promise((resolve) => {
        addEventListener(
          type,
          (e) => {
            const t0 = e.timeStamp
            const check = new Function('return ' + done)
            const frame = () => {
              if (performance.now() - t0 > 15000) return resolve(NaN)
              if (!check()) return requestAnimationFrame(frame)
              void document.body.offsetHeight
              resolve(performance.now() - t0)
            }
            requestAnimationFrame(frame)
          },
          { capture: true, once: true },
        )
      })
    },
    [type, done],
  )
const taken = (page) => page.evaluate(() => window.__t)
for (const name of names) {
  const server = await serve(name)
  const context = await browser.newContext()
  const page = await context.newPage()
  const cdp = await context.newCDPSession(page)
  await page.goto(server.url + '/')
  await page.waitForFunction(() => document.querySelectorAll('.row').length === 500)
  await page.waitForTimeout(1500)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
  const rows = "document.querySelectorAll('.row').length"
  const s = { filter: [], clear: [], sort: [], favorite: [] }
  const first = {}
  for (let i = 0; i <= REPEATS; i++) {
    const once = async (kind, type, done, act) => {
      await armed(page, type, done)
      await act()
      const ms = await taken(page)
      i === 0 ? (first[kind] = +ms.toFixed(1)) : s[kind].push(ms)
      await page.waitForTimeout(60)
    }
    await page.locator('#search').focus()
    await once('filter', 'input', `${rows} < 500`, () => page.keyboard.press('a'))
    await once('clear', 'input', `${rows} === 500`, () => page.keyboard.press('Backspace'))
    const to = i % 2 ? 'name' : 'price'
    // (the first row's value in the other order: seen at the top, the list has moved)
    const top = await page.evaluate((by) => {
      const r = [...document.querySelectorAll('.row')].map((x) => (by === 'price' ? x.querySelector('.price').textContent.trim() : x.querySelector('.name').textContent.trim()))
      return by === 'price' ? r.sort((a, b) => a - b)[0] : r.sort((a, b) => a.localeCompare(b))[0]
    }, to)
    const cell = to === 'price' ? '.price' : '.name'
    await once('sort', 'change', `document.querySelector('.row ${cell}').textContent.trim() === ${JSON.stringify(top)}`, () => page.locator('#sort').selectOption(to))
    // (a row that is no favorite yet — the order has changed since the last one was pressed)
    const want = String(Number(await page.locator('#favs').textContent()) + 1)
    await once('favorite', 'click', `document.getElementById('favs').textContent === '${want}'`, () => page.locator('.row button.fav[aria-pressed="false"]').first().click())
  }
  out[name] = { first, ...Object.fromEntries(Object.entries(s).map(([k, xs]) => [k, stats(xs)])) }
  console.log(name.padEnd(8), Object.entries(s).map(([k, xs]) => `${k} ${stats(xs).median} (first ${first[k]})`).join('  '))
  await context.close()
  await server.close()
}
await browser.close()
writeFileSync(join(here, 'results/interact.json'), JSON.stringify({ repeats: REPEATS, cpu: '4x slowdown', unit: 'ms, event to the frame that shows its result', apps: out }, null, 2) + '\n')
