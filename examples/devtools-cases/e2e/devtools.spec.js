// The devtools fixtures (Phase 8 B5) in `qat dev --devtools`: QX-RESOURCE-GROWTH on a page that
// leaks, none on one that cleans up, and the element-first explain of a disabled submit button
// down to the failing field's validationMessage.
import { expect, test } from '@playwright/test'

const panel = (page) => page.locator('qat-devtools [data-qat-devtools]')
async function tab(page, name) {
  await panel(page).locator(`[data-tab="${name}"]`).click()
  await expect(panel(page).locator(`main[data-ready="${name}"]`)).toBeVisible()
  return panel(page).locator('main')
}
const call = (page, method, ...args) => page.evaluate(([m, a]) => globalThis.__qat_devtools_agent.call(m, ...a), [method, args])
/** visit `href` from home and come back: one mount, one unmount */
async function visit(page, href, ready) {
  await page.locator(`nav a[href="${href}"]`).click()
  await expect(page.locator(ready)).toBeVisible()
  await page.locator('main a[href="/"]').click()
  await expect(page.locator('nav')).toBeVisible()
}

test('QX-RESOURCE-GROWTH: an owner whose count rises across three disposals', async ({ page }) => {
  const warnings = []
  page.on('console', (m) => m.type() === 'warning' && warnings.push(m.text()))
  await page.goto('/')
  const left = async () => (await call(page, 'resources')).owners.find((o) => o.owner === 'src/pages/leak.qx#Leak (unmounted)')?.count ?? 0
  for (let i = 1; i <= 3; i++) {
    expect(warnings.filter((w) => w.includes('QX-RESOURCE-GROWTH'))).toEqual([])
    await visit(page, '/leak', '.ticks')
    // an interval and a window listener per visit, never released (the page unmounts when the
    // navigation's view transition ends)
    await expect.poll(left).toBe(2 * i)
  }
  await expect.poll(() => warnings.filter((w) => w.includes('QX-RESOURCE-GROWTH'))).toHaveLength(1)
  const [w] = warnings.filter((x) => x.includes('QX-RESOURCE-GROWTH'))
  expect(w).toContain('/src/pages/leak.qx:')
  expect(w).toContain('interval 1000 ms')
  expect(w).toContain('window resize')
  // the panel shows it, with the owner's open resources
  const main = await tab(page, 'resources')
  await expect(main.locator('[data-warning="QX-RESOURCE-GROWTH"]')).toContainText('Leak leaves 6 resources open')
  await expect(main.locator('[data-owner="src/pages/leak.qx#Leak (unmounted)"] [data-table="resources"] tbody tr')).toHaveCount(6)
  // once only
  await visit(page, '/leak', '.ticks')
  expect(warnings.filter((x) => x.includes('QX-RESOURCE-GROWTH'))).toHaveLength(1)
})

test('no warning for a page that releases what it opens', async ({ page }) => {
  const warnings = []
  page.on('console', (m) => m.type() === 'warning' && warnings.push(m.text()))
  await page.goto('/')
  const totals = []
  for (let i = 0; i < 5; i++) {
    await page.locator('nav a[href="/clean"]').click()
    await expect(page.locator('.ticks')).toBeVisible()
    // (while it is mounted: its interval, its listener, its observer)
    const r = await call(page, 'resources')
    expect(r.owners.find((o) => o.owner === 'src/pages/clean.qx#Clean')?.resources.map((x) => x.kind).sort()).toEqual(['interval', 'listener', 'observer'])
    await page.locator('main a[href="/"]').click()
    await expect(page.locator('nav')).toBeVisible()
    totals.push((await call(page, 'resources')).total)
  }
  expect(new Set(totals).size).toBe(1)
  expect(warnings.filter((w) => w.includes('QX-RESOURCE-GROWTH'))).toEqual([])
})

test('Explain, element-first: why is the submit button disabled — the failing constraint and its validationMessage', async ({ page }) => {
  await page.goto('/signup')
  await page.locator('input[name=email]').fill('ada@example.com')
  await page.locator('input[name=zip]').fill('12')
  const expected = await page.locator('input[name=zip]').evaluate((el) => el.validationMessage)
  expect(expected).not.toBe('')
  await expect(page.locator('.send')).toBeDisabled()
  const main = await tab(page, 'explain')
  // pick the button on the page (disabled: it takes no click itself; the picker's shield does)
  await main.locator('[data-action="pick"]').click()
  const box = await page.locator('.send').boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  await expect(main.locator('h3').first()).toContainText('<button.send>')
  await expect(main.locator('h3').first()).toContainText('disabled')
  // the binding → the form's per-field messages it reads (named from the graph: Signup.f) → the constraint
  const binding = main.locator('[data-binding="attr:disabled"]')
  await expect(binding).toBeVisible()
  await expect(binding.locator('[data-node="src/pages/signup.qx#Signup.f.errors.zip"]')).toContainText('patternMismatch')
  await expect(binding.locator('[data-constraint="zip"]')).toContainText(expected)
  await expect(main.locator('[data-why]')).toContainText('disabled because <input name=zip> fails patternMismatch')
  await expect(main.locator('[data-validation-message]')).toHaveText(expected)
  // the email field is valid: not the reason
  await expect(binding.locator('[data-constraint="email"]')).toHaveClass(/ok/)
  // fixed: the button is enabled and the reason is gone
  await page.locator('input[name=zip]').fill('12345')
  await expect(page.locator('.send')).toBeEnabled()
  await expect(main.locator('[data-why]')).toHaveCount(0)
})
