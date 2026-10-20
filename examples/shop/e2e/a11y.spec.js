// Route changes for assistive technology (Phase 6c, D156): after each client-side navigation the new
// page's <Head> title is announced (a polite live region), focus moves to the page, and axe finds
// no violations.
import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

const axe = async (page) => (await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(' ')}`)

test('three routes reached by navigation: announced, focused, and axe-clean', async ({ page }) => {
  await page.goto('/')
  const live = page.locator('[aria-live="polite"]')
  await page.getByRole('link', { name: 'Products', exact: true }).first().waitFor() // (the router has started)
  await expect(live).toHaveText('') // nothing announced on the first render
  const steps = [
    [() => page.getByRole('link', { name: 'Products', exact: true }).first().click(), /\/products$/],
    [() => page.locator('.products li a').first().click(), /\/products\/\d+$/],
    [() => page.getByRole('link', { name: /cart/i }).first().click(), /\/cart$/],
  ]
  let before = await page.title()
  for (const [go, url] of steps) {
    await go()
    await expect(page).toHaveURL(url)
    // the announcement is the new page's title (once <Head> has set it; not the previous page's)
    await expect.poll(async () => { const t = await page.title(); return t != before && t == (await live.textContent()) }).toBe(true)
    const title = await page.title()
    // what a screen reader reads: the announcement is in the accessibility tree
    expect(await page.locator('body').ariaSnapshot()).toContain(title)
    // focus left the link for the new page (its heading or main)
    expect(await page.evaluate(() => document.activeElement?.closest('a') == null)).toBe(true)
    before = title
    expect(await axe(page)).toEqual([])
  }
})
