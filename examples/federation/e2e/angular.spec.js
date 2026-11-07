// An Angular remote (built by the Angular CLI, @angular/elements, @qatjs/bridge-angular) in the Qat
// shell: the same four checks as for the other remotes, from the Angular side.
import { expect, test } from '@playwright/test'
import { origin } from '../ports.js'

const map = (page) => page.evaluate(() => JSON.parse([...document.querySelectorAll('script[type=importmap]')].at(-1).textContent))

test('isolation: the Angular remote the Angular CLI built brings its own Angular; the shell has none', async ({ page }) => {
  await page.goto('/')
  const rating = page.locator('ngwidgets-rating')
  await expect(rating.locator('.rating')).toHaveAttribute('data-angular', '22.2.3')
  const m = await map(page)
  // (Angular in the import map is ngorders' only: the remote qat builds shares it, B3; the CLI's
  // remote declares nothing and carries its own)
  expect(Object.entries(m.imports).filter(([k]) => /angular|rxjs|zone/.test(k) && !k.startsWith('@qatjs/')).every(([, v]) => v.startsWith(origin('ng-orders') + '/'))).toBe(true)
  expect(m.imports['ngwidgets/Rating']).toMatch(new RegExp(`^${origin('angular-widgets')}/angular/browser/main-\\w+\\.js$`))
  expect(await (await page.request.get(`${origin('angular-widgets')}/qat.json`)).json()).toMatchObject({ framework: 'angular', shared: {} })
  expect(await page.evaluate(() => typeof globalThis.ng === 'undefined' || !globalThis.ng.getComponent)).toBe(true)
  const shellFiles = await page.evaluate((shell) => performance.getEntriesByType('resource').map((e) => e.name).filter((n) => n.startsWith(shell)), `${origin('shell')}/`)
  // (the shell loads the bridge, which has no Angular in it, and nothing else of Angular's)
  expect(shellFiles.filter((f) => /angular/i.test(f)).map((f) => f.replace(/-[\w-]{8}\.js$/, ''))).toEqual([`${origin('shell')}/assets/shared/qat-bridge-angular`])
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

test('a framework remote shares what its qat.json declares: the CLI-built one nothing, so its Angular stays its own (B3)', async ({ page }) => {
  // a remote qat builds declares its framework's runtime (a singleton); one built by its own tooling
  // declares none, whatever qat it was given: the boot maps nothing of it
  const m = await (await page.request.get(`${origin('angular-widgets')}/qat.json`)).json()
  expect(m.shared).toEqual({})
  await page.goto('/')
  await expect(page.locator('ngwidgets-rating button')).toHaveCount(5)
  expect(Object.keys((await map(page)).imports).filter((k) => k.startsWith('ngwidgets/'))).toEqual(['ngwidgets/Rating'])
})
