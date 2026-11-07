// The build under its own strict Content-Security-Policy (D132): dist/csp.json's policy sent as
// the header, the shop used end to end, no violation; and SRI: a tampered chunk does not run.
// Runs against `qatjs compress` + `qatjs preview` (QAT_SERVER=preview).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { BASE, expect, test } from './test.js'

// (QAT_MODE: the server-rendered build, under the same policy)
test.skip(process.env.QAT_SERVER !== 'preview' && !process.env.QAT_MODE, 'the CSP and SRI are what qatjs compress writes')

const dist = join(import.meta.dirname, '../dist')
const csp = () => JSON.parse(readFileSync(join(dist, 'csp.json'), 'utf8'))

async function strict(page) {
  const { policy } = csp()
  await page.route(
    // (documents: not a live hub's stream, /__qat/live, which a fetch here would wait on forever)
    (url) => url.pathname === '/' || (!/\.\w+$/.test(url.pathname) && !url.pathname.startsWith('/__qat/')),
    async (route) => {
      const res = await route.fetch()
      await route.fulfill({ response: res, headers: { ...res.headers(), 'content-security-policy': policy } })
    },
  )
  const violations = []
  const errors = []
  await page.exposeFunction('__violation', (v) => violations.push(v))
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', (e) => globalThis.__violation(`${e.violatedDirective} ${e.blockedURI} ${e.sample ?? ''}`)))
  page.on('pageerror', (e) => errors.push(e.message))
  return { violations, errors }
}

test('csp.json: the shop works under its strict policy, with no violation', async ({ page }) => {
  expect(csp().policy).toMatch(/^default-src 'self'; script-src 'self'( 'sha256-[\w+/=]+')*; style-src 'self'/)
  expect(csp().policy).not.toContain('unsafe-inline')
  expect(csp().policy).not.toContain('unsafe-eval')
  const { violations, errors } = await strict(page)
  await page.goto('/')
  await expect(page.locator('header')).toBeVisible()
  // style="…" and style={…} go through the CSSOM: applied, and no inline style for the policy to block
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('.featured .price')).fontWeight)).toMatch(/^(400|700)$/)
  expect(await page.evaluate(() => [...document.querySelectorAll('.featured .price')].map((e) => getComputedStyle(e).fontWeight))).toContain('700')
  await page.getByRole('tab', { name: 'About us' }).click()
  await expect(page.locator('p', { hasText: 'A small shop' })).toHaveCSS('letter-spacing', /px/)
  await page.locator('header a', { hasText: 'Products' }).click()
  await page.locator('.products .product a').first().click()
  await expect(page.locator('.detail h1')).toBeVisible()
  // a purchase: the cart, the form's validation messages, the order
  await page.goto('/products/5')
  await page.locator('.add').click()
  await page.locator('.cart-link').click()
  await page.getByText('Checkout').click()
  await page.getByText('Place order').click()
  await expect(page.locator('.ui-field:has(input[name=email]) .ui-field-error')).toHaveText('Enter your email')
  await page.locator('input[name=email]').fill('ann@example.com')
  await page.locator('input[name=name]').fill('Ann')
  await page.locator('input[name=zip]').fill('12345')
  await page.getByText('Place order').click()
  await expect(page).toHaveURL(/\/done$/)
  expect(violations).toEqual([])
  expect(errors).toEqual([])
})

test('SRI: every script and stylesheet the page loads carries its hash; a changed chunk is refused', async ({ page }) => {
  const html = readFileSync(join(dist, 'index.html'), 'utf8')
  for (const tag of html.match(new RegExp(`<(script|link)\\b[^>]*(src|href)="${BASE}assets/[^"]+"[^>]*>`, 'g')) ?? []) if (!/rel="(icon|manifest)"/.test(tag)) expect(tag).toMatch(/integrity="sha384-[\w+/=]+"/)
  // a lazy route chunk, changed on the way: the import map's integrity refuses it
  const map = JSON.parse(/<script type="importmap"[^>]*>(.*?)<\/script>/.exec(html)[1]).integrity
  const products = Object.keys(map).find((u) => /\/assets\/list-/.test(u))
  expect(products).toBeTruthy()
  await page.route('**' + products, async (route) => {
    const res = await route.fetch()
    await route.fulfill({ response: res, body: (await res.text()) + '\n;globalThis.__tampered = true' })
  })
  const errors = []
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await page.goto('/')
  await page.locator('header a', { hasText: 'Products' }).click()
  await page.waitForTimeout(500)
  expect(await page.evaluate(() => globalThis.__tampered)).toBeUndefined()
  expect(errors.join('\n')).toMatch(/integrity/i)
})
