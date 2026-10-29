// Vue and Angular remotes that qat builds (Phase 10 B3), in the Qat shell: each expose brings its
// component only; the framework's runtime is declared shared (a singleton) in the remote's qat.json,
// so the page loads one Vue for two Vue remotes and one Angular for the Angular one.
import { expect, test } from '@playwright/test'
import { origin } from '../ports.js'

const map = (page) => page.evaluate(() => JSON.parse([...document.querySelectorAll('script[type=importmap]')].at(-1).textContent))
const loaded = (page) => page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name))

test('one runtime per framework: two Vue remotes, one Vue; the Angular remote’s Angular from its shared folder', async ({ page }) => {
  await page.goto('/bridged')
  await expect(page.locator('vuewidgets-stars button')).toHaveCount(5)
  await expect(page.locator('vuedates-picker input')).toBeVisible()
  await expect(page.locator('ngorders-table tr')).toHaveCount(3)
  const m = await map(page)
  // (one URL for vue, from whichever Vue remote has the highest version: here both have 3.5.44)
  expect(m.imports.vue).toMatch(new RegExp(`^(${origin('vue-widgets')}|${origin('vue-dates')})/assets/shared/vue-[\\w-]+\\.js$`))
  expect(m.imports['@angular/core']).toMatch(new RegExp(`^${origin('ng-orders')}/assets/shared/angular-core-[\\w-]+\\.js$`))
  const files = await loaded(page)
  expect(files.filter((f) => /\/assets\/shared\/vue-runtime-core-/.test(f))).toHaveLength(1)
  expect(files.filter((f) => /\/assets\/shared\/angular-core-(?!primitives)[\w-]+\.js$/.test(f))).toHaveLength(1)
  // each expose's own module carries no framework
  for (const f of files.filter((f) => /\/assets\/(Stars|Table)-[\w-]+\.js$/.test(f))) expect((await (await page.request.get(f)).text()).length).toBeLessThan(6000)
})

test('Vue: props in, events out; a shell signal re-passed at the bridge', async ({ page }) => {
  await page.goto('/bridged')
  const stars = page.locator('vuewidgets-stars')
  await expect(stars.locator('button.on')).toHaveCount(2)
  await stars.locator('button').nth(3).click()
  await expect(page.locator('.vue-stars')).toHaveText('Vue: 4 of 5')
  await expect(stars.locator('button.on')).toHaveCount(4) // (the new value flows back in)
  await expect(stars.locator('[role=radiogroup]')).toHaveAttribute('aria-label', 'Ada')
  await page.locator('.switch').click()
  await expect(stars.locator('[role=radiogroup]')).toHaveAttribute('aria-label', 'Grace')
  await expect(stars.locator('button.on')).toHaveCount(4) // (the same instance, updated)
})

test('a third-party Vue component (v-model as modelValue and update:modelValue) and its own stylesheet', async ({ page }) => {
  await page.goto('/bridged')
  const picker = page.locator('vuedates-picker')
  await picker.locator('input').click()
  await page.locator('.dp__menu, [role="dialog"]').first().waitFor()
  await page.locator('[data-test-id^="dp-"][data-test-id$="-15"]').first().click()
  await expect(page.locator('.vue-day')).toHaveText(/ 15 \d{4}$/)
  expect(await page.evaluate(() => [...document.querySelectorAll('style')].some((s) => s.textContent.includes('.dp--main')))).toBe(true)
})

test('Angular (Material): inputs set, an output as a CustomEvent, the picked row back in', async ({ page }) => {
  await page.goto('/bridged')
  const table = page.locator('ngorders-table')
  await expect(table.locator('td').first()).toHaveText('A-1')
  await table.locator('tr').nth(2).click()
  await expect(page.locator('.ng-picked')).toHaveText('Picked: A-2')
  await expect(table.locator('tr.picked')).toHaveCount(1)
})

test('a framework of another major in a second remote stops the boot, naming both (a singleton, like qat)', async ({ page }) => {
  await page.route(`${origin('vue-dates')}/qat.json`, async (route) => {
    const m = await (await route.fetch()).json()
    m.shared.vue.version = '4.0.0'
    await route.fulfill({ json: m })
  })
  await page.goto('/bridged')
  await expect(page.locator('[data-qat-federation-error]')).toContainText('vue must have one major version, found vuewidgets vue@3.5.44, vuedates vue@4.0.0')
})
