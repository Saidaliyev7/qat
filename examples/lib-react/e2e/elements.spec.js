// A Qat library in a React app, through Custom Elements (Phase 7b, `qatjs compress --lib`): React's
// props reach the components as properties, the components' events reach React's handlers.
import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'

test.beforeEach(async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await page.goto('/')
  await expect(page.locator('h1')).toHaveText('Qat elements in React')
  test.info().annotations.push({ type: 'errors', description: JSON.stringify(errors) })
  page.errors = errors
})
test.afterEach(async ({ page }) => expect(page.errors).toEqual([]))

test('props in: React state reaches the element as properties (numbers, strings, arrays)', async ({ page }) => {
  await expect(page.locator('qat-counter .value')).toHaveText('3')
  await expect(page.locator('qat-counter .label')).toHaveText('Items')
  expect(await page.locator('qat-counter').evaluate((el) => [typeof el.count, el.step])).toEqual(['number', 2])
  await expect(page.locator('qat-rating .star.on')).toHaveCount(2)
  await expect(page.locator('qat-tag-list .tag')).toHaveText(['react×', 'qat×', 'elements×'])
})

test('events out: a CustomEvent from the element reaches React, which re-renders', async ({ page }) => {
  await page.locator('qat-counter .plus').click()
  await expect(page.locator('#react-count')).toHaveText('React has 5')
  await expect(page.locator('qat-counter .value')).toHaveText('5')
  await page.locator('qat-rating .star').nth(3).click()
  await expect(page.locator('#react-stars')).toHaveText('4 stars')
  await expect(page.locator('qat-rating .star.on')).toHaveCount(4)
  await page.locator('qat-tag-list .remove').nth(1).click()
  await expect(page.locator('#react-tags')).toHaveText('react, elements')
  await expect(page.locator('qat-tag-list .tag')).toHaveText(['react×', 'elements×'])
})

test('the round trip: a change made in React goes back into the element', async ({ page }) => {
  await page.locator('qat-counter .plus').click()
  await page.locator('#reset').click()
  await expect(page.locator('qat-counter .value')).toHaveText('0')
  await page.locator('#add').click()
  await expect(page.locator('qat-tag-list .tag')).toHaveCount(4)
  await expect(page.locator('qat-tag-list .tag').last()).toHaveText('new×')
})

test('the library’s scoped styles come with it (no stylesheet to link)', async ({ page }) => {
  expect(await page.locator('qat-counter .counter').evaluate((el) => getComputedStyle(el).display)).toBe('inline-flex')
  expect(await page.locator('qat-rating .star.on').first().evaluate((el) => getComputedStyle(el).color)).toBe('rgb(204, 136, 0)')
})

test('custom-elements.json describes what the app used', () => {
  const manifest = JSON.parse(readFileSync(new URL('../../lib-elements/dist/custom-elements.json', import.meta.url), 'utf8'))
  const tags = manifest.modules.flatMap((m) => m.declarations.map((d) => d.tagName)).sort()
  // (the library's every element; the app uses these three)
  expect(tags).toEqual(expect.arrayContaining(['qat-counter', 'qat-rating', 'qat-tag-list']))
})
