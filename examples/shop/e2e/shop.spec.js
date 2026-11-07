// examples/shop end to end (Phase 3 DoD), in Chrome.
import { expect, test } from './test.js'

test.beforeEach(async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => (localStorage.clear(), sessionStorage.clear()))
})

// (the rows shown: a virtual list keeps its recycled rows, hidden, when the list shrinks)
const products = (page) => page.locator('.products .product:visible a')

test('nested layouts: the catalog layout survives navigations between its pages', async ({ page }) => {
  await page.goto('/products')
  await expect(products(page)).toHaveCount(5)
  await expect(page.locator('.categories li')).toHaveText(['Kitchen', 'Home', 'Office'])
  await products(page).first().click()
  await expect(page.locator('.detail h1')).toHaveText('Kettle')
  await page.goBack()
  await expect(products(page)).toHaveCount(5)
  expect(await page.evaluate(() => globalThis.__catalogMounts)).toBe(1)
})

test('route load with a parallel chain: the page joins the layout’s data with parent()', async ({ page }) => {
  const t0 = Date.now()
  await page.goto('/products/3')
  await expect(page.locator('.detail .category')).toHaveText('Home')
  // layout 150 ms and page 150 ms in parallel, not 300 ms in sequence (plus page load)
  expect(Date.now() - t0).toBeLessThan(2000)
  const calls = await page.evaluate(() => globalThis.__api?.calls ?? [])
  // server-rendered (QAT_MODE): the chain ran on the server, and the browser resumed it without loading again
  if (process.env.QAT_MODE) expect(calls).toEqual([])
  else expect(calls.slice(0, 2).sort()).toEqual(['categories', 'product 3'])
})

test('navigation abort: a superseded navigation is aborted and never rendered', async ({ page }) => {
  await page.goto('/products')
  await page.getByText('A slow product').click()
  await expect(page.getByTestId('pending')).toBeVisible()
  await page.locator('.products .product a', { hasText: 'Lamp' }).click()
  await expect(page.locator('.detail h1')).toHaveText('Lamp')
  await expect(page.getByTestId('pending')).toHaveCount(0)
  expect(await page.evaluate(() => globalThis.__api.aborted)).toContain('product slow')
  await page.waitForTimeout(1600) // past the slow load: it must not show up
  await expect(page.locator('.detail h1')).toHaveText('Lamp')
  expect(page.url()).toMatch(/\/products\/3$/)
})

test('pending state: shown while a navigation is in progress', async ({ page }) => {
  await page.goto('/products')
  await page.getByText('A slow product').click()
  await expect(page.getByTestId('pending')).toBeVisible()
  await expect(page.locator('.detail h1')).toHaveText('Slow product', { timeout: 5000 })
  await expect(page.getByTestId('pending')).toHaveCount(0)
})

test('redirect() and notFound()', async ({ page }) => {
  await page.goto('/sale')
  await expect(page).toHaveURL(/\/products$/)
  await expect(products(page)).toHaveCount(5)
  await page.goto('/products/999')
  await expect(page.locator('.not-found h1')).toHaveText('Page not found')
  await expect(page).toHaveURL(/\/products\/999$/)
  await page.goto('/no/such/page')
  await expect(page.locator('.not-found h1')).toHaveText('Page not found')
})

test('a route-level catch with retry', async ({ page }) => {
  await page.goto('/products')
  await page.getByText('A broken one').click()
  await expect(page.locator('.product-error .error')).toHaveText('The product service failed')
  await expect(page.locator('.catalog')).toBeVisible() // the layout around it still renders
})

test('a guard redirects an empty cart away from checkout', async ({ page }) => {
  await page.goto('/checkout')
  await expect(page).toHaveURL(/\/cart$/)
  await expect(page.locator('.empty')).toBeVisible()
})

test('keep with max: instances come back with their state; the least recent is evicted', async ({ page }) => {
  await page.goto('/products/1')
  await page.locator('.qty').fill('3')
  await page.goto('/products') // (a full load resets everything: navigate within the app instead)
  const go = async (name) => {
    await page.locator('header a', { hasText: 'Products' }).click()
    await page.locator('.products .product a', { hasText: name }).click()
    await expect(page.locator('.detail h1')).toHaveText(name)
  }
  await go('Kettle')
  await page.locator('.qty').fill('3')
  await go('Teapot')
  await page.locator('.qty').fill('5')
  await go('Kettle')
  await expect(page.locator('.qty')).toHaveValue('3') // kept
  await go('Lamp') // third: Teapot is the least recent of the two kept
  await go('Teapot')
  await expect(page.locator('.qty')).toHaveValue('1') // evicted: a new instance
})

test('query(): the search box is bound to ?q=', async ({ page }) => {
  await page.goto('/products')
  await page.locator('.search').fill('tea')
  await expect(page).toHaveURL(/\?q=tea$/)
  await expect(products(page)).toHaveText(['Teapot'])
  await page.goto('/products?q=lam')
  await expect(page.locator('.search')).toHaveValue('lam')
  await expect(products(page)).toHaveText(['Lamp'])
})

test('a scoped store lives with its layout', async ({ page }) => {
  await page.goto('/products')
  await page.locator('.toggle').click()
  await expect(page.locator('.toggle')).toHaveText('list')
  await page.locator('header a', { hasText: 'Cart' }).click()
  await page.locator('header a', { hasText: 'Products' }).click()
  await expect(page.locator('.toggle')).toHaveText('grid') // a new catalog instance, a new store
})

test('a global store persisted in localStorage; the .tsx cart page', async ({ page }) => {
  await page.goto('/products/2')
  await page.locator('.qty').fill('2')
  await page.locator('.add').click()
  await expect(page.locator('.cart-link')).toHaveText('Cart (2)')
  await page.reload()
  await expect(page.locator('.cart-link')).toHaveText('Cart (2)')
  await page.locator('.cart-link').click()
  await expect(page.locator('.lines li')).toHaveText([/Teapot × 2/])
  await expect(page.locator('.total')).toHaveText('Total: $50')
  await page.locator('.remove').click()
  await expect(page.locator('.empty')).toBeVisible()
})

test('load with a shared key: the list’s badge and the page’s reviews; optimistic mutate with rollback', async ({ page }) => {
  await page.goto('/products/3')
  await page.getByRole('tab', { name: 'Reviews' }).click()
  await expect(page.locator('.reviews li')).toHaveCount(2)
  await page.locator('.review-text').fill('Great')
  await page.locator('.review button').click()
  await expect(page.locator('.reviews li')).toHaveCount(3) // at once, before the server answers
  await page.locator('.review-text').fill('please fail')
  await page.locator('.review button').click()
  await expect(page.locator('.reviews li')).toHaveCount(4)
  await expect(page.locator('.reviews li')).toHaveCount(3) // rolled back
  await expect(page.locator('.detail .error')).toHaveText('Your review was not saved.')
  await page.locator('header a', { hasText: 'Products' }).click()
  await expect(page.locator('.products .product', { hasText: 'Lamp' }).locator('.badge')).toHaveText('3 reviews') // the same cache entry
})

test('form(schema): native validation with the shop’s messages', async ({ page }) => {
  await page.goto('/products/5')
  await page.locator('.add').click()
  await page.locator('.cart-link').click()
  await page.getByText('Checkout').click()
  await page.getByText('Place order').click()
  await expect(page.locator('.ui-field:has(input[name=email]) .ui-field-error')).toHaveText('Enter your email')
  await expect(page.locator('.ui-field:has(input[name=name]) .ui-field-error')).toHaveText('Enter your name')
  await expect(page.locator('.ui-field:has(input[name=zip]) .ui-field-error')).toHaveText('Enter a ZIP code')
  await expect(page.locator('input[name=email]')).toBeFocused()
  await page.locator('input[name=email]').fill('nope')
  await expect(page.locator('.ui-field:has(input[name=email]) .ui-field-error')).toHaveText('That is not an email address')
  await page.locator('input[name=zip]').fill('123')
  await expect(page.locator('.ui-field:has(input[name=zip]) .ui-field-error')).toHaveText('A ZIP code is 5 digits')
  await page.locator('input[name=email]').fill('ann@example.com')
  await page.locator('input[name=name]').fill('Ann')
  await page.locator('input[name=zip]').fill('12345')
  await expect(page.locator('.ui-form .ui-field-error')).toHaveCount(0)
  await page.getByText('Place order').click()
  await expect(page).toHaveURL(/\/done$/)
  await expect(page.locator('.order')).toContainText('ann@example.com')
  await expect(page.locator('.cart-link')).toHaveText('Cart (0)')
})

test('form(api.orders.create): the contract’s rules, and a 422 from the backend on its field', async ({ page }) => {
  await page.goto('/products/5')
  await page.locator('.add').click()
  await page.locator('.cart-link').click()
  await page.getByText('Checkout').click()
  // (from openapi.json's OrderRequest: required, an email, 2–80 and 5 digits)
  await expect(page.locator('input[name=email]')).toHaveAttribute('type', 'email')
  await expect(page.locator('input[name=email]')).toHaveAttribute('maxlength', '120')
  await expect(page.locator('input[name=name]')).toHaveAttribute('minlength', '2')
  await expect(page.locator('input[name=zip]')).toHaveAttribute('pattern', '\\d{5}')
  await page.locator('input[name=email]').fill('ann@example.com')
  await page.locator('input[name=name]').fill('Ann')
  await page.locator('input[name=zip]').fill('00000')
  await page.getByText('Place order').click()
  // (the backend's 422 problem details, mapped back to the ZIP field)
  await expect(page.locator('.ui-field:has(input[name=zip]) .ui-field-error')).toHaveText('We do not deliver to this ZIP code')
  await expect(page).toHaveURL(/\/checkout$/)
  await expect(page.locator('.cart-link')).toHaveText('Cart (1)')
  await page.locator('input[name=zip]').fill('12345')
  await expect(page.locator('.ui-field:has(input[name=zip]) .ui-field-error')).toHaveCount(0)
  await page.getByText('Place order').click()
  await expect(page).toHaveURL(/\/done$/)
})

test('@qatjs/policy: can() follows the role — a guard and a block (policy.json’s three roles)', async ({ page }) => {
  // customer (the default): no reports, no edit button
  await page.goto('/reports')
  await expect(page).toHaveURL(/\/$/)
  await page.goto('/products/1')
  await expect(page.locator('.detail h1')).toHaveText('Kettle')
  await expect(page.locator('[data-action=edit]')).toHaveCount(0)
  // staff: the edit button, still no reports
  await page.evaluate(() => sessionStorage.setItem('role', 'staff'))
  await page.reload()
  await expect(page.locator('[data-action=edit]')).toBeVisible()
  await page.goto('/reports')
  await expect(page).toHaveURL(/\/$/)
  // admin: everything
  await page.evaluate(() => sessionStorage.setItem('role', 'admin'))
  await page.goto('/reports')
  await expect(page.locator('h1')).toHaveText('Sales reports')
  await page.evaluate(() => sessionStorage.removeItem('role'))
})

test('<Head>: one title and one description per page, the deepest wins, restored on leave', async ({ page }) => {
  await page.goto('/products/1')
  await expect(page).toHaveTitle('Kettle · Qat Shop')
  const head = () => page.evaluate(() => ({ titles: document.querySelectorAll('title').length, descriptions: [...document.querySelectorAll('meta[name=description]')].map((m) => m.content) }))
  expect(await head()).toEqual({ titles: 1, descriptions: ['Boils water, beautifully.'] })
  await page.locator('.cart-link').click()
  await expect(page).toHaveTitle('Cart · Qat Shop')
  expect(await head()).toEqual({ titles: 1, descriptions: ['A small shop built with Qat'] }) // the shell's again
})

test('compound Tabs: keyboard selection, ARIA, controlled and uncontrolled', async ({ page }) => {
  // uncontrolled (home): default="featured"
  await page.goto('/')
  const featured = page.getByRole('tab', { name: 'Featured' })
  await expect(featured).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tabpanel')).toHaveCount(1) // the others are hidden
  await featured.focus()
  await page.keyboard.press('ArrowRight')
  const about = page.getByRole('tab', { name: 'About us' })
  await expect(about).toBeFocused()
  await expect(about).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tabpanel')).toHaveText('A small shop built with Qat.')
  await page.keyboard.press('End')
  await expect(page.getByRole('tab', { name: 'Shipping' })).toBeFocused()
  await page.keyboard.press('ArrowRight') // wraps around
  await expect(featured).toBeFocused()
  await page.keyboard.press('ArrowLeft')
  await expect(page.getByRole('tab', { name: 'Shipping' })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tab', { name: 'Shipping' })).toHaveAttribute('tabindex', '0')
  await expect(featured).toHaveAttribute('tabindex', '-1')
  // controlled (product page): bind:value reflects the selection outside the tabs
  await page.goto('/products/1')
  await expect(page.locator('.tab-state')).toHaveText('Showing about')
  await page.getByRole('tab', { name: 'About' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.locator('.tab-state')).toHaveText('Showing reviews')
  await expect(page.getByRole('tabpanel')).toContainText('Fast and quiet.')
  const panel = page.getByRole('tabpanel')
  await expect(panel).toHaveAttribute('aria-labelledby', await page.getByRole('tab', { name: 'Reviews' }).getAttribute('id'))
})

test('scoped component styles apply (the entry route’s inlined, a lazy route’s loaded with its chunk)', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.likes .count')).toHaveCSS('font-weight', '600')
  await page.locator('header a', { hasText: 'Products' }).click()
  await expect(page.locator('.catalog')).toHaveCSS('display', 'grid')
})

test('focus on route change: a link click lands on the new page’s h1, not on the first load', async ({ page }) => {
  await page.goto('/products')
  await expect(products(page)).toHaveCount(5)
  expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true)
  await products(page).first().click()
  await expect(page.locator('.detail h1')).toHaveText('Kettle')
  await expect(page.locator('.detail h1')).toBeFocused()
  expect(await page.evaluate(() => [document.activeElement.localName, document.activeElement.textContent, document.activeElement.getAttribute('tabindex')])).toEqual(['h1', 'Kettle', '-1'])
  // a link in the layout's header: the .tsx page's h1
  await page.locator('.cart-link').click()
  await expect(page.locator('h1')).toHaveText('Cart')
  await expect(page.locator('h1')).toBeFocused()
  // back: the product page's h1 again
  await page.goBack()
  await expect(page.locator('.detail h1')).toBeFocused()
})
