// Delta navigation in Chrome (Phase 7b): a client-side navigation between server-rendered routes
// asks the server once for what changed (`Accept: application/qat-delta`) and claims it — the DOM
// already on the page for another user, the server's HTML for a new layout — inside the router's
// own view transition. No delta (a failed load on the server): the browser renders as usual.
import { expect, test } from '@playwright/test'

/** every request after the page loaded, with what came back (recorded once its body is read: poll) */
function record(page) {
  const out = []
  page.on('requestfinished', async (req) => {
    const res = await req.response()
    const body = res && res.status() !== 204 ? await res.body().catch(() => Buffer.alloc(0)) : Buffer.alloc(0)
    const sizes = await req.sizes().catch(() => null)
    if (/\/assets\//.test(req.url())) return // (modules preloaded for links in view)
    out.push({ url: req.url(), sizes, accept: req.headers().accept ?? '', status: res?.status(), type: res?.headers()['content-type'] ?? '', cache: res?.headers()['cache-control'] ?? '', bytes: body.length, wire: sizes ? sizes.responseBodySize + sizes.responseHeadersSize : null, body })
  })
  return out
}

/** resumed (the first pass is over), and view transitions counted */
async function open(page, path) {
  await page.addInitScript(() => {
    const vt = Document.prototype.startViewTransition
    globalThis.__vt = 0
    if (vt)
      Document.prototype.startViewTransition = function (fn) {
        globalThis.__vt++
        return vt.call(this, fn)
      }
  })
  await page.goto(path)
  await page.waitForFunction(() => !!globalThis.__qatr)
  await page.evaluate(() => (globalThis.__calls = []))
}

/** watch the app's DOM: what is mutated from now on */
const observe = (page) =>
  page.evaluate(() => {
    const recs = (globalThis.__recs = [])
    globalThis.__mo?.disconnect()
    globalThis.__mo = new MutationObserver((r) => recs.push(...r))
    globalThis.__mo.observe(document.getElementById('app'), { subtree: true, childList: true, characterData: true, attributes: true })
    globalThis.__kept = [...document.getElementById('app').querySelectorAll('*')]
  })
const mutations = (page) =>
  page.evaluate(() => {
    const recs = [...globalThis.__recs, ...globalThis.__mo.takeRecords()]
    const app = document.getElementById('app')
    return {
      childList: recs.filter((r) => r.type === 'childList' && (r.addedNodes.length || r.removedNodes.length)).length,
      // (the router moves focus to the new page's h1: its tabindex)
      // (the router's own: the tabindex of its focus move, and aria-current on the links to the page being shown, D352)
      attributes: recs.filter((r) => r.type === 'attributes' && r.attributeName !== 'tabindex' && r.attributeName !== 'aria-current').map((r) => r.attributeName),
      texts: [...new Set(recs.filter((r) => r.type === 'characterData').map((r) => r.target.data))].sort(),
      elementsKept: [...app.querySelectorAll('*')].every((e) => globalThis.__kept.includes(e)),
    }
  })

test('/users/1 → /users/2: one request of < 1 kB, only the changed nodes are touched, in a view transition', async ({ page }) => {
  await open(page, '/users/1')
  const sent = record(page)
  await expect(page.locator('.notes li').first()).toHaveText('Note 1 by Grace Hopper')
  await observe(page)
  await page.locator('nav a', { hasText: 'Edsger Dijkstra' }).click()
  await expect(page.locator('h1')).toHaveText('Edsger Dijkstra')
  await expect(page.locator('.notes li').first()).toHaveText('Note 1 by Edsger Dijkstra')
  await expect(page).toHaveURL(/\/users\/2$/)
  const m = await mutations(page)
  await expect.poll(() => sent.length).toBeGreaterThan(0)
  const deltas = sent.filter((s) => s.accept.includes('application/qat-delta'))
  console.log('delta /users/1 → /users/2:', JSON.stringify({ bytes: deltas[0]?.bytes, sizes: deltas[0]?.sizes, requests: sent.map((s) => s.url), mutations: m }))
  // one request (made on hover, adopted by the click; a hover over the link of the page shown is a
  // delta too), and the browser loaded nothing itself
  expect(sent.every((s) => s.accept.includes('application/qat-delta'))).toBe(true)
  expect(deltas[0].type).toContain('application/qat-delta')
  expect(deltas[0].cache).toBe('private, no-store')
  expect(deltas[0].bytes).toBeLessThan(1024)
  // on the wire: the response, headers included (the request's own headers are Chrome's, ~600 B)
  expect(deltas[0].wire).toBeLessThan(1024)
  expect(await page.evaluate(() => globalThis.__calls)).toEqual([])
  const d = JSON.parse(deltas[0].body.toString())
  expect(Object.values(d.d)).toEqual([[{ id: 2, name: 'Edsger Dijkstra', email: 'edsger@example.org', joined: 1964 }]]) // the user's data only: the layout's list is not sent again
  expect(d.r).toBe(1)
  // only the texts bound to changed values: no node added or removed, no attribute but focus
  expect(m.childList).toBe(0)
  expect(m.attributes).toEqual([])
  // (the link to the page being shown says so, and the one to the page left no longer does: D352)
  expect(await page.evaluate(() => [...document.querySelectorAll('a[aria-current="page"]')].map((a) => a.getAttribute('href')))).toEqual(['/users/2'])
  expect(m.texts).toEqual(['1964', 'Edsger Dijkstra', 'Note 1 by Edsger Dijkstra', 'Note 2 by Edsger Dijkstra', 'Note 3 by Edsger Dijkstra', 'edsger@example.org'])
  expect(m.elementsKept).toBe(true)
  // the view transition ran (Chrome has them)
  expect(await page.evaluate(() => globalThis.__vt)).toBe(1)
  // the page is the new instance: its own state, working handlers
  await page.locator('.like').click()
  await expect(page.locator('.like')).toHaveText('likes 1')
  await page.locator('.wide').click()
  await expect(page.locator('.outlet')).toHaveClass(/wide/)
  // back: the browser's own history, a delta again
  await page.goBack()
  await expect(page.locator('h1')).toHaveText('Grace Hopper')
  await expect(page.locator('.notes li').first()).toHaveText('Note 1 by Grace Hopper')
  await expect(page.locator('.like')).toHaveText('likes 0')
  await expect.poll(() => sent.filter((s) => s.accept.includes('application/qat-delta')).length).toBeGreaterThanOrEqual(2)
  expect(sent.every((s) => s.accept.includes('application/qat-delta'))).toBe(true)
  expect(await page.evaluate(() => globalThis.__calls)).toEqual([])
})

test('a layout change: the delta carries the new subtree’s HTML, claimed as on a first resume', async ({ page }) => {
  await open(page, '/users/1')
  const sent = record(page)
  await expect(page.locator('.notes li').first()).toHaveText('Note 1 by Grace Hopper')
  await page.locator('nav a', { hasText: 'Team 7' }).click()
  await expect(page.locator('.team h1')).toHaveText('Team 7')
  await expect(page.locator('.size')).toHaveText('6 people')
  await expect.poll(() => sent.length).toBeGreaterThan(0)
  const d = JSON.parse(sent.find((s) => s.accept.includes('application/qat-delta')).body.toString())
  expect(d.k).toBe(0)
  expect(d.h).toContain('<div class="teams">')
  expect(sent.every((s) => s.accept.includes('application/qat-delta'))).toBe(true)
  expect(await page.evaluate(() => globalThis.__calls)).toEqual([])
  await expect(page.locator('.users')).toHaveCount(0)
  await expect(page.locator('.teams')).toHaveCount(1)
  await page.locator('.cheer').click()
  await expect(page.locator('.cheer')).toHaveText('cheers 1')
  expect(await page.evaluate(() => globalThis.__vt)).toBe(1)
  // and back into the users layout (new HTML again), then between users (the DOM claimed again)
  await page.locator('a', { hasText: 'Back to Donald' }).click()
  await expect(page.locator('h1')).toHaveText('Donald Knuth')
  await expect(page.locator('.notes li')).toHaveCount(3)
  await page.locator('nav a', { hasText: 'Ada Lovelace' }).click()
  await expect(page.locator('h1')).toHaveText('Ada Lovelace')
  await expect(page.locator('.notes li').first()).toHaveText('Note 1 by Ada Lovelace')
  await expect(page.locator('.users')).toHaveCount(1)
  await expect(page.locator('nav.people a')).toHaveCount(7)
  expect(await page.evaluate(() => globalThis.__calls)).toEqual([])
})

test('fallback: no delta (the load fails on the server: 204), the browser renders as it always does', async ({ page }) => {
  await open(page, '/users/1')
  const sent = record(page)
  await expect(page.locator('.notes li').first()).toHaveText('Note 1 by Grace Hopper')
  await page.locator('a.broken').click()
  await expect(page.locator('.oops')).toHaveText('Could not load: the server is down')
  await expect.poll(() => sent.filter((s) => s.accept.includes('application/qat-delta')).map((s) => s.status)).toEqual([204])
  // the layout's load ran in the browser (no delta to answer it)
  expect(await page.evaluate(() => globalThis.__calls)).toContain('users')
  // and from there, deltas again (a catch page leaves its layouts without data: the router's rule)
  await page.evaluate(() => (globalThis.__calls = []))
  await page.locator('nav a', { hasText: 'Team 7' }).click()
  await expect(page.locator('.team h1')).toHaveText('Team 7')
  await expect.poll(() => sent.filter((s) => s.accept.includes('application/qat-delta')).map((s) => s.status)).toEqual([204, 200])
  expect(await page.evaluate(() => globalThis.__calls)).toEqual([])
})
