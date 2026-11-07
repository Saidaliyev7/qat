// Speculative navigation (additions §6.2, `@qatjs/router/speculate`): `/fast/:id` is speculated, `/slow/:id`
// is the same page without it. The page logs its setup, mount, effect and cleanup in __trace; the
// route load logs its calls in __loads.
import { expect, test } from '@playwright/test'

const trace = (page) => page.evaluate(() => globalThis.__trace ?? [])
const loads = (page) => page.evaluate(() => globalThis.__loads ?? [])
const count = (xs, s) => xs.filter((x) => x === s).length

test.beforeEach(async ({ page }) => {
  // when the click reaches the page (before the router's listener, on the window too)
  await page.addInitScript(() => addEventListener('click', () => (globalThis.__clicked = performance.now()), true))
  if (process.env.NO_VT) await page.addInitScript(() => delete Document.prototype.startViewTransition)
})

/**
 * click `name` and wait for the page to paint: [click → commit (the page's mount), click → paint (the
 * frame its mount asked for)], in ms
 */
async function clickToPaint(page, name, h1) {
  await page.evaluate(() => delete globalThis.__painted)
  await page.getByRole('link', { name, exact: true }).click()
  await expect(page.locator('h1')).toHaveText(h1)
  await expect.poll(() => page.evaluate(() => globalThis.__painted ?? null)).not.toBeNull()
  return page.evaluate(() => [globalThis.__mounted - globalThis.__clicked, globalThis.__painted - globalThis.__clicked])
}

const median = (xs) => [...xs].sort((a, b) => a - b)[xs.length >> 1]
const ms = (xs) => `${median(xs).toFixed(1)} ms [${xs.map((x) => x.toFixed(0)).join(', ')}]`

test('click-to-paint: a speculated route vs a normal navigation (both prefetched); one load each, no effect before the commit', async ({ page }) => {
  const fast = []
  const slow = []
  for (let i = 0; i < 7; i++) {
    // normal: hover prefetches module and data; the click builds the page
    await page.goto('/hub')
    await page.getByRole('link', { name: 'Normal' }).hover()
    await expect.poll(() => loads(page)).toContain('slow 1')
    await page.waitForTimeout(150) // (the 50 ms load has settled)
    slow.push(await clickToPaint(page, 'Normal', 'Heavy slow 1'))
    expect(count(await loads(page), 'slow 1')).toBe(1)

    // speculated: in view, then hovered, the page is built detached; the click commits it
    await page.goto('/hub')
    await page.getByRole('link', { name: 'Speculated', exact: true }).hover()
    await expect.poll(() => trace(page)).toContain('setup fast 1')
    const before = await trace(page)
    expect(before.filter((x) => /^(mount|effect) fast/.test(x))).toEqual([]) // built, never mounted, no effect
    fast.push(await clickToPaint(page, 'Speculated', 'Heavy fast 1'))
    const after = await trace(page)
    expect(count(after, 'setup fast 1')).toBe(1) // the held tree was used, not rebuilt
    expect(after.slice(after.indexOf('mount fast 1'))).toEqual(['mount fast 1', 'effect fast 1 -1'])
    expect(count(await loads(page), 'fast 1')).toBe(1) // the navigation adopted the prefetch's load
  }
  const col = (xs, i) => xs.map((x) => x[i])
  const report = [
    `medians of 7 (3,000 rows, ${process.env.QAT_SERVER ?? 'dev'} server${process.env.NO_VT ? ', no view transitions' : ''}):`,
    `click → commit: speculated ${ms(col(fast, 0))}, normal ${ms(col(slow, 0))}`,
    `click → paint:  speculated ${ms(col(fast, 1))}, normal ${ms(col(slow, 1))}`,
  ].join('\n')
  console.log(report)
  test.info().annotations.push({ type: 'click-to-paint', description: report })
  expect(median(col(fast, 0))).toBeLessThan(median(col(slow, 0)))
  expect(median(col(fast, 1))).toBeLessThan(median(col(slow, 1)))
})

test('a committed speculated page is live: events, effects, the announcement and focus', async ({ page }) => {
  await page.goto('/hub')
  await expect.poll(() => trace(page)).toContain('setup fast 1')
  await page.getByRole('link', { name: 'Speculated', exact: true }).click()
  await expect(page.locator('h1')).toHaveText('Heavy fast 1')
  await expect(page.locator('[aria-live="polite"]')).toHaveText('Heavy fast 1 — router cases')
  await expect(page).toHaveTitle('Heavy fast 1 — router cases')
  await expect(page.locator('h1')).toBeFocused()
  await page.getByRole('button', { name: 'pick' }).nth(2).click()
  await expect(page.locator('li.picked')).toHaveCount(1)
  expect((await trace(page)).at(-1)).toBe('effect fast 1 2')
  // back to the hub: the page is disposed with its navigation, as any page
  await page.getByRole('link', { name: 'Hub' }).click()
  await expect(page.locator('h1')).toHaveText('Hub')
  expect(await trace(page)).toContain('cleanup fast 1')
  expect(await page.evaluate(() => globalThis.__errors)).toEqual([])
})

/** a fake navigator.connection (NetworkInformation), set before the app starts */
const connection = (page, saveData) =>
  page.addInitScript((saveData) => {
    const c = Object.assign(new EventTarget(), { saveData, effectiveType: '4g' })
    Object.defineProperty(navigator, 'connection', { value: c, configurable: true })
    globalThis.__conn = c
  }, saveData)

test('saveData: nothing is built', async ({ page }) => {
  await connection(page, true)
  await page.goto('/hub')
  await page.getByRole('link', { name: 'Speculated', exact: true }).hover()
  await page.waitForTimeout(800)
  expect((await trace(page)).filter((x) => x.startsWith('setup'))).toEqual([])
  await page.getByRole('link', { name: 'Speculated', exact: true }).click()
  await expect(page.locator('h1')).toHaveText('Heavy fast 1')
  expect(await trace(page)).toEqual(['setup fast 1', 'mount fast 1', 'effect fast 1 -1']) // built at the click
})

test('turning saveData on discards what is held', async ({ page }) => {
  await connection(page, false)
  await page.goto('/hub')
  await expect.poll(() => trace(page)).toContain('setup fast 1')
  await page.evaluate(() => ((globalThis.__conn.saveData = true), globalThis.__conn.dispatchEvent(new Event('change'))))
  expect(await trace(page)).toContain('cleanup fast 1')
  await page.getByRole('link', { name: 'Speculated', exact: true }).click()
  await expect(page.locator('h1')).toHaveText('Heavy fast 1')
  expect(count(await trace(page), 'setup fast 1')).toBe(2) // discarded: built again at the click
})

test('a held tree is discarded after 30 s (page.clock)', async ({ page }) => {
  await page.clock.install()
  await page.goto('/hub')
  await expect(page.locator('h1')).toHaveText('Hub')
  await expect
    .poll(async () => {
      await page.clock.runFor(200)
      return trace(page)
    })
    .toContain('setup fast 1')
  expect(await trace(page)).not.toContain('cleanup fast 1')
  await page.clock.runFor(30_000)
  expect(await trace(page)).toContain('cleanup fast 1')
  // the click builds it again (the prefetch has expired too: one more load)
  await page.getByRole('link', { name: 'Speculated', exact: true }).click()
  await expect
    .poll(async () => {
      await page.clock.runFor(100)
      return page.locator('h1').textContent()
    })
    .toBe('Heavy fast 1')
  expect(count(await trace(page), 'setup fast 1')).toBe(2)
  expect(count(await loads(page), 'fast 1')).toBe(2)
})
