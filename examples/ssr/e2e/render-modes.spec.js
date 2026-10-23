// Render modes in Chrome (Phase 7a): server nodes kept after resume, prioritized resume on a
// throttled CPU, Declarative Shadow DOM claimed on upgrade, streamed data filling a resumed page.
import { expect, test } from '@playwright/test'
import { CI, limit, median, samples } from '../../../scripts/ci/perf.mjs'

/**
 * Hold the app's scripts back until the page is parsed, and record every node the server wrote
 * (shadow roots too) on DOMContentLoaded: after resume, the same objects must be there.
 */
async function recordServerNodes(page) {
  await page.route(/\/assets\/main-[\w-]+\.js$/, async (route) => (await new Promise((r) => setTimeout(r, 300)), route.continue()))
  await page.addInitScript(() => {
    const all = (root, out = []) => {
      for (let n = root.firstChild; n; n = n.nextSibling) {
        if (n.nodeType === 1 || (n.nodeType === 3 && n.data)) out.push(n)
        if (n.shadowRoot) all(n.shadowRoot, out)
        all(n, out)
      }
      return out
    }
    globalThis.__all = all
    document.addEventListener('DOMContentLoaded', () => (globalThis.__before = all(document.getElementById('app'))))
  })
}
const sameNodes = (page) =>
  page.evaluate(() => {
    const now = globalThis.__all(document.getElementById('app'))
    const before = globalThis.__before
    return { before: before.length, now: now.length, kept: now.filter((n) => before.includes(n)).length }
  })

test('resume, never rebuild: every element and text the server wrote is the same object after resume', async ({ page }) => {
  await recordServerNodes(page)
  await page.goto('/plain?n=50')
  await expect(page.locator('.card')).toHaveCount(50)
  await page.waitForFunction(() => performance.getEntriesByName('qat:feed').length > 0)
  const r = await sameNodes(page)
  expect(r.before).toBeGreaterThan(200)
  expect(r).toEqual({ before: r.before, now: r.before, kept: r.before })
  await page.locator('.like').nth(7).click()
  await expect(page.locator('.like').nth(7)).toHaveText('♥ 1')
})

/** time from the app's first script task to the search box resumed, on a 6× throttled CPU (ms) */
async function searchReady(page, path) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 })
  await page.goto(path)
  await page.waitForFunction(() => performance.getEntriesByName('qat:search').length > 0, null, { timeout: 60_000 })
  const t = await page.evaluate(() => performance.getEntriesByName('qat:search')[0].startTime - performance.getEntriesByName('qat:main')[0].startTime)
  // and it works at once: typing reaches its binding
  await page.locator('#search input').fill('kettle')
  await expect(page.locator('.echo')).toHaveText('kettle')
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
  return t
}

test('prioritized resume: time-to-interactive of a listed element does not depend on page size', async ({ page }) => {
  // (a perf gate: 3 samples here, 9 in CI against its calibrated limit — scripts/ci/perf.mjs, D232)
  if (CI) test.setTimeout(300_000)
  const runs = { small: [], large: [], plainLarge: [] }
  for (let i = 0, n = samples(3); i < n; i++) {
    runs.small.push(await searchReady(page, '/?n=50'))
    runs.large.push(await searchReady(page, '/?n=4000'))
    runs.plainLarge.push(await searchReady(page, '/plain?n=4000'))
  }
  const m = { small: median(runs.small), large: median(runs.large), plainLarge: median(runs.plainLarge) }
  console.log('search ready (ms after the first script task, 6× CPU):', JSON.stringify(m), JSON.stringify(runs))
  // 80× the page: the listed element resumes as soon (within noise); resumed in one pass, it waits for all of it
  expect(m.large).toBeLessThan(limit('ssr.prioritized-resume.large', m.large, m.small + 25))
  expect(m.plainLarge).toBeGreaterThan(m.large * 3)
  // the rest resumes after, in idle slices: every card works, none is left aria-busy
  await page.goto('/?n=300')
  await page.waitForFunction(() => document.querySelectorAll('[aria-busy]').length === 0)
  await page.locator('.like').last().click()
  await expect(page.locator('.like').last()).toHaveText('♥ 1')
})

test('prioritized resume: a click on a part not resumed yet is queued and replayed once it is', async ({ page }) => {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 6 })
  await page.goto('/?n=4000', { waitUntil: 'commit' })
  await page.locator('.like').nth(3999).waitFor({ state: 'attached' })
  // before the feed resumes: it is aria-busy, and the click waits
  await expect(page.locator('.like').nth(3999)).toHaveAttribute('aria-busy', 'true')
  await page.locator('.like').nth(3999).dispatchEvent('click')
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
  await expect(page.locator('.like').nth(3999)).toHaveText('♥ 1', { timeout: 30_000 })
  await expect(page.locator('.like').nth(3999)).not.toHaveAttribute('aria-busy')
})

test('Declarative Shadow DOM: the server writes the shadow root, the element claims it on upgrade', async ({ page }) => {
  const res = await page.request.get('/elements')
  expect(await res.text()).toContain('<x-counter label="apples"><template shadowrootmode="open">')
  await recordServerNodes(page)
  await page.goto('/elements')
  const button = page.locator('x-counter').first().locator('button')
  await expect(button).toHaveText('apples: 0')
  await page.waitForFunction(() => !!customElements.get('x-counter'))
  await button.click()
  await expect(button).toHaveText('apples: 1')
  const r = await sameNodes(page)
  expect(r.kept).toBe(r.before)
  expect(r.now).toBe(r.before)
})

test('streamed data: the page arrives with the skeleton, the chunk fills the resumed signal, no request of its own', async ({ page }) => {
  await page.goto('/stream', { waitUntil: 'commit' })
  await expect(page.locator('.skeleton')).toBeVisible()
  await expect(page.locator('blockquote')).toHaveText('Simplicity is prerequisite for reliability.')
  expect(await page.evaluate(() => globalThis.__runs ?? 0)).toBe(0)
})

test('a worker on a server-rendered route: the server writes the page, the resumed page starts the worker', async ({ page }) => {
  const html = await (await page.request.get('/worker')).text()
  expect(html).toContain('adding 1…100 in a worker')
  // the client chunk points at the worker's own hashed entry, listed in the manifest with its SRI hash
  const manifest = await (await page.request.get('/manifest.json')).json()
  const entry = manifest['src/workers/sum.ts']
  expect(entry).toMatchObject({ worker: 'esm', file: expect.stringMatching(/^assets\/sum-[\w-]{8}\.js$/), integrity: expect.stringMatching(/^sha384-/) })
  const workers = []
  page.on('worker', (w) => workers.push(new URL(w.url()).pathname))
  await page.goto('/worker')
  await expect(page.locator('#sum')).toHaveText('1 + … + 100 = 5050')
  expect(workers).toEqual(['/' + entry.file])
})
