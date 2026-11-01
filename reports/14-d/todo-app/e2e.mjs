// Drives the todo app in Chromium: node e2e.mjs http://localhost:5191
import { chromium } from 'playwright'

const base = process.argv[2] ?? 'http://localhost:5191'
const browser = await chromium.launch({ executablePath: process.env.CHROME ?? '/Users/saidaliyev/Library/Caches/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-mac-arm64/chrome-headless-shell' })
const page = await browser.newPage()
page.setDefaultTimeout(5000)
const logs = []
page.on('console', (m) => logs.push(`[console.${m.type()}] ${m.text()}`))
page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`))
page.on('requestfailed', (r) => logs.push(`[requestfailed] ${r.url()} ${r.failure()?.errorText}`))
const step = async (name, fn) => {
  try {
    const out = await fn()
    console.log(`ok   ${name}${out !== undefined ? ': ' + JSON.stringify(out) : ''}`)
  } catch (e) {
    console.log(`FAIL ${name}: ${e.message.split('\n')[0]}`)
  }
}

await page.goto(base + '/')
await step('heading', () => page.locator('h1').textContent({ timeout: 5000 }))
await step('loaded todos', async () => {
  await page.locator('ul.todos li').first().waitFor({ timeout: 5000 })
  return page.locator('ul.todos li .title').allTextContents()
})
await step('items left', () => page.locator('.left').textContent())
await step('empty submit shows error', async () => {
  await page.locator('form.add button').click()
  return page.locator('form.add .error').textContent({ timeout: 2000 })
})
await step('short title shows error', async () => {
  await page.locator('form.add input').fill('ab')
  await page.locator('form.add button').click()
  return page.locator('form.add .error').textContent({ timeout: 2000 })
})
await step('valid title adds a todo', async () => {
  await page.locator('form.add input').fill('Write the report')
  await page.locator('form.add button').click()
  await page.locator('ul.todos li', { hasText: 'Write the report' }).waitFor({ timeout: 3000 })
  return { items: await page.locator('ul.todos li').count(), input: await page.locator('form.add input').inputValue(), left: await page.locator('.left').textContent() }
})
await step('toggle first', async () => {
  await page.locator('ul.todos li input[type=checkbox]').nth(1).check()
  await page.waitForTimeout(600)
  return page.locator('.left').textContent()
})
await step('remove last', async () => {
  await page.locator('ul.todos li .remove').last().click()
  await page.waitForTimeout(600)
  return page.locator('ul.todos li').count()
})
await step('switch to German', async () => {
  await page.locator('select').selectOption('de')
  await page.waitForTimeout(500)
  return { h1: await page.locator('h1').textContent(), nav: await page.locator('nav a').allTextContents(), left: await page.locator('.left').textContent() }
})
await step('validation message after switching to German', async () => {
  await page.locator('form.add input').fill('')
  await page.locator('form.add button').click()
  return page.locator('form.add .error').textContent({ timeout: 2000 })
})
await step('client route to /about (route load)', async () => {
  await page.locator('nav a[href="/about"]').click()
  await page.locator('p.stats').waitFor({ timeout: 3000 })
  return { url: page.url(), h1: await page.locator('h1').textContent(), stats: await page.locator('p.stats').textContent() }
})
await step('back to / keeps locale', async () => {
  await page.goBack()
  await page.locator('ul.todos').waitFor({ timeout: 3000 })
  return page.locator('h1').textContent()
})
await step('404', async () => {
  await page.goto(base + '/nope')
  return page.locator('h1').textContent({ timeout: 3000 })
})
await step('direct load /about', async () => {
  await page.goto(base + '/about')
  return page.locator('p.stats').textContent({ timeout: 3000 })
})
console.log(logs.join('\n'))
await browser.close()
