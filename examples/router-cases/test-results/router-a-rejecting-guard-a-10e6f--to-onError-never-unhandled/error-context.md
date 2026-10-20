# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: router.spec.js >> a rejecting guard and a rejecting load go to onError, never unhandled
- Location: e2e/router.spec.js:13:1

# Error details

```
Error: expect(received).toEqual(expected) // deep equality

- Expected  - 3
+ Received  + 1

- Array [
-   "guard failed",
- ]
+ Array []

Call Log:
- Timeout 5000ms exceeded while waiting on the predicate
```

# Page snapshot

```yaml
- main [ref=e3]:
  - heading "Home" [level=1] [ref=e4]
  - navigation [ref=e5]:
    - link "Long" [ref=e6] [cursor=pointer]:
      - /url: /long
    - link "Long, second section" [ref=e7] [cursor=pointer]:
      - /url: /long#second
    - link "Guarded" [active] [ref=e8] [cursor=pointer]:
      - /url: /guarded
    - link "Broken" [ref=e9] [cursor=pointer]:
      - /url: /broken
    - link "Moved" [ref=e10] [cursor=pointer]:
      - /url: /moved
```

# Test source

```ts
  1  | // The router's edge cases (Phase 6c, D156): no rejection is ever unhandled; same-document #hash
  2  | // links are the browser's; route changes are announced.
  3  | import { expect, test } from '@playwright/test'
  4  | 
  5  | /** every uncaught error and unhandled rejection the page sees */
  6  | async function watch(page) {
  7  |   const seen = []
  8  |   page.on('pageerror', (e) => seen.push('pageerror: ' + e.message))
  9  |   await page.addInitScript(() => addEventListener('unhandledrejection', (e) => ((globalThis.__unhandled ??= []).push(String(e.reason?.message ?? e.reason)))))
  10 |   return async () => [...seen, ...(await page.evaluate(() => globalThis.__unhandled ?? []))]
  11 | }
  12 | 
  13 | test('a rejecting guard and a rejecting load go to onError, never unhandled', async ({ page }) => {
  14 |   const unhandled = await watch(page)
  15 |   await page.goto('/')
  16 |   await page.getByRole('link', { name: 'Guarded' }).click()
> 17 |   await expect.poll(() => page.evaluate(() => globalThis.__errors)).toEqual(['guard failed'])
     |                                                                     ^ Error: expect(received).toEqual(expected) // deep equality
  18 |   await expect(page).toHaveURL(/\/$/) // (the navigation did not happen)
  19 |   await page.getByRole('link', { name: 'Broken' }).click()
  20 |   await expect.poll(() => page.evaluate(() => globalThis.__errors)).toEqual(['guard failed', 'load failed'])
  21 |   // and opened directly (the first render)
  22 |   await page.goto('/broken')
  23 |   await expect.poll(() => page.evaluate(() => globalThis.__errors)).toEqual(['load failed'])
  24 |   expect(await unhandled()).toEqual([])
  25 | })
  26 | 
  27 | test('a redirect from a load, and navigations that skip each other’s view transitions: nothing unhandled', async ({ page }) => {
  28 |   const unhandled = await watch(page)
  29 |   await page.goto('/')
  30 |   await page.getByRole('link', { name: 'Moved' }).click()
  31 |   await expect(page.locator('h1')).toHaveText('Long')
  32 |   await page.goBack()
  33 |   await expect(page.locator('h1')).toHaveText('Home') // (the redirect pushed /long: Home is still behind it)
  34 |   // three navigations in one task: each view transition is skipped by the next
  35 |   await page.evaluate(() => { const [a, b] = document.querySelectorAll('nav a'); a.click(); b.click(); a.click() })
  36 |   await expect(page.locator('h1')).toHaveText('Long')
  37 |   await expect(page).toHaveURL(/\/long$/)
  38 |   expect(await page.evaluate(() => globalThis.__errors)).toEqual([])
  39 |   expect(await unhandled()).toEqual([])
  40 | })
  41 | 
  42 | test('a same-document #hash link is the browser’s: no navigation, focus and scroll go to the target', async ({ page }) => {
  43 |   await page.goto('/long')
  44 |   await expect(page.locator('h1')).toHaveText('Long')
  45 |   expect(await page.evaluate(() => globalThis.__longMounts)).toBe(1)
  46 |   // keyboard only: the skip link is the first stop
  47 |   await page.keyboard.press('Tab')
  48 |   await expect(page.getByRole('link', { name: 'Skip to the second section' })).toBeFocused()
  49 |   await page.keyboard.press('Enter')
  50 |   await expect(page).toHaveURL(/\/long#second$/)
  51 |   await expect(page.locator('#second')).toBeFocused()
  52 |   expect(await page.evaluate(() => scrollY)).toBeGreaterThan(500)
  53 |   // back to the top of the same page: still the same instance, not re-rendered
  54 |   await page.goBack()
  55 |   await expect(page).toHaveURL(/\/long$/)
  56 |   expect(await page.evaluate(() => globalThis.__longMounts)).toBe(1)
  57 | })
  58 | 
  59 | test('/path#id to another route is routed, then scrolls to the id', async ({ page }) => {
  60 |   await page.goto('/')
  61 |   await page.getByRole('link', { name: 'Long, second section' }).click()
  62 |   await expect(page.locator('h1')).toHaveText('Long')
  63 |   await expect(page).toHaveURL(/\/long#second$/)
  64 |   await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(500)
  65 | })
  66 | 
  67 | test('each navigation announces the new page’s title (aria-live polite), and focus moves to the page', async ({ page }) => {
  68 |   await page.goto('/')
  69 |   const live = page.locator('[aria-live="polite"]')
  70 |   await expect(live).toHaveText('') // not on the first render
  71 |   await page.getByRole('link', { name: 'Long', exact: true }).click()
  72 |   await expect(live).toHaveText('Long — router cases')
  73 |   await expect(page.locator('h1')).toBeFocused()
  74 |   // visually hidden, but in the accessibility tree
  75 |   expect(await live.evaluate((el) => el.getBoundingClientRect().width * el.getBoundingClientRect().height === 0 || getComputedStyle(el).clip !== 'auto')).toBe(true)
  76 |   expect(await page.locator('body').ariaSnapshot()).toContain('Long — router cases')
  77 | })
  78 | 
```