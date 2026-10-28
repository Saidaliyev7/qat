// `ssr: 'fragment'` on the edge targets, in workerd (D207): the worker asks the remote's own
// server for the HTML (fetch only: no AsyncLocalStorage, no code loaded from a string), so both
// `edge` and `edge-cloudflare` render it; late, the marker stays and the browser renders the
// remote. `ssr: 'import'` cannot run on Workers (they refuse a module from a string): the edge build
// mounts it as a remote without `ssr`, which the browser renders.
import { expect, test } from '@playwright/test'
import { origin } from '../ports.js'

const TARGETS = [
  ['edge', origin('edge')],
  ['edge-cloudflare', origin('edge-cloudflare')],
]
/** the markup the worker wrote into the app's container */
const serverHTML = async (request, url) => {
  const res = await request.get(url)
  expect(res.status()).toBe(200)
  return /<div id="app">([\s\S]*?)<\/div>\s*(?:<script type="qat\/state"|<\/body>)/.exec(await res.text())[1]
}

for (const [target, origin] of TARGETS) {
  test.describe(target, () => {
    test('a fragment in time: the worker fills the marker with the remote’s HTML; the browser resumes it, nothing rebuilt or refetched', async ({ page, request }) => {
      const html = await serverHTML(request, origin + '/account')
      expect(html).not.toContain('<!--qat:remote:account-->')
      expect(html).toContain('<h1>Account</h1>')
      expect(html).toContain('Plan: <!--[--><!--,-->Gold')
      await page.addInitScript(() => {
        document.addEventListener('DOMContentLoaded', () => (globalThis.__h1 = document.querySelector('.profile h1')))
      })
      await page.goto(origin + '/account')
      await page.waitForFunction(() => !!globalThis.__qatr)
      await expect(page.locator('.plan')).toHaveText('Plan: Gold')
      // the server's node, claimed; the remote's load not run again in the browser
      expect(await page.evaluate(() => globalThis.__h1 === document.querySelector('.profile h1'))).toBe(true)
      expect(await page.evaluate(() => globalThis.__planRuns)).toBeUndefined()
      // and live: the shell around it resumed too
      await page.locator('.count').click()
      await expect(page.locator('.count')).toHaveText('Clicked 1')
    })

    test('a late fragment: the marker stays within the timeout, the browser renders the remote', async ({ page, request }) => {
      const t0 = Date.now()
      const html = await serverHTML(request, origin + '/account/slow')
      expect(Date.now() - t0).toBeLessThan(2500) // (the remote takes 3 s; the shell waits 1 s)
      expect(html).toContain('<!--qat:remote:account-->')
      expect(html).not.toContain('Statements')
      await page.goto(origin + '/account/slow')
      await expect(page.locator('.slow .note')).toHaveText('Statements are ready')
    })

    test('ssr: import is mounted without ssr: the worker sends the shell, the browser renders the remote (QX-EDGE-NO-EVAL)', async ({ page, request }) => {
      // (again after a fragment: the route table the worker keeps is intact)
      expect(await serverHTML(request, origin + '/imported')).toBe('')
      expect(await serverHTML(request, origin + '/account')).toContain('Plan: <!--[--><!--,-->Gold')
      expect(await serverHTML(request, origin + '/imported')).toBe('')
      await page.goto(origin + '/imported')
      await expect(page.locator('.plan')).toHaveText('Plan: Gold')
    })
  })
}
