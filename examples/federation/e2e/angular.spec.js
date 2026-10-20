// An Angular remote (built by the Angular CLI, @angular/elements, @qat/bridge-angular) in the Qat
// shell: the same four checks as for the other remotes, from the Angular side.
import { expect, test } from '@playwright/test'

const map = (page) => page.evaluate(() => JSON.parse([...document.querySelectorAll('script[type=importmap]')].at(-1).textContent))

test('isolation: the Angular remote brings its own Angular; the shell has none', async ({ page }) => {
  await page.goto('/')
  const rating = page.locator('ngwidgets-rating')
  await expect(rating.locator('.rating')).toHaveAttribute('data-angular', '21.2.25')
  const m = await map(page)
  expect(Object.keys(m.imports).filter((k) => /angular|rxjs|zone/.test(k) && !k.startsWith('@qat/'))).toEqual([])
  expect(m.imports['ngwidgets/Rating']).toMatch(/^http:\/\/localhost:4304\/angular\/browser\/main-\w+\.js$/)
  expect(await page.evaluate(() => typeof globalThis.ng === 'undefined' || !globalThis.ng.getComponent)).toBe(true)
  const shellFiles = await page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name).filter((n) => n.startsWith('http://localhost:4300/')))
  // (the shell loads the bridge, which has no Angular in it, and nothing else of Angular's)
  expect(shellFiles.filter((f) => /angular/i.test(f)).map((f) => f.replace(/-[\w-]{8}\.js$/, ''))).toEqual(['http://localhost:4300/assets/shared/qat-bridge-angular'])
})

test('props in, events out: value and max as properties, rate as a CustomEvent', async ({ page }) => {
  await page.goto('/')
  const rating = page.locator('ngwidgets-rating')
  await expect(rating.locator('button')).toHaveCount(5)
  await expect(rating.locator('button.on')).toHaveCount(3)
  await rating.locator('button').nth(1).click()
  await expect(page.locator('.ng-stars')).toHaveText('Angular: 2 of 5')
  await expect(rating.locator('button.on')).toHaveCount(2) // the new value flows back in
})

test('a shell signal is reactive inside the Angular remote (props re-passed at the bridge)', async ({ page }) => {
  await page.goto('/')
  const label = page.locator('ngwidgets-rating .label')
  await expect(label).toHaveText('Ada')
  await page.locator('.switch').click()
  await expect(label).toHaveText('Grace')
  await expect(page.locator('ngwidgets-rating button')).toHaveCount(5) // the same instance, updated
})

test('framework remotes share nothing: an Angular remote with a qat of another major does not stop the boot', async ({ page }) => {
  await page.route('http://localhost:4304/qat.json', async (route) => {
    const m = await (await route.fetch()).json()
    m.shared = { qat: { version: '9.0.0', imports: { qat: 'nope.js' } } }
    await route.fulfill({ json: m })
  })
  await page.goto('/')
  await expect(page.locator('[data-qat-federation-error]')).toHaveCount(0)
  await expect(page.locator('ngwidgets-rating button')).toHaveCount(5)
  expect((await map(page)).imports.qat).not.toContain('nope.js')
})
