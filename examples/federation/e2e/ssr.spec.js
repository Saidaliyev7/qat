// Federation in server rendering (additions §6.2.0), on the built apps: below /ssr the shell's
// server renders payments in its own pass (it imports the remote's server entry) and account as a
// fragment from account's own server, within 1 s; /ssr/me mounts account without `ssr` (the browser
// alone renders it), and the React widget on /ssr is client-only by nature. The page resumes: no
// server node is rebuilt, and no load the server ran runs again.
import { expect, test } from '@playwright/test'

/** every element and text the server wrote, recorded before the app's modules run */
async function recordServerNodes(page) {
  await page.addInitScript(() => {
    const all = (root, out = []) => {
      for (let n = root.firstChild; n; n = n.nextSibling) {
        if (n.nodeType === 1 || (n.nodeType === 3 && n.data)) out.push(n)
        all(n, out)
      }
      return out
    }
    globalThis.__all = all
    document.addEventListener('DOMContentLoaded', () => (globalThis.__before = all(document.getElementById('app'))))
  })
}
const kept = (page) =>
  page.evaluate(() => {
    const now = globalThis.__all(document.getElementById('app'))
    const before = globalThis.__before
    return { before: before.length, now: now.length, kept: now.filter((n) => before.includes(n)).length, gone: before.filter((n) => !now.includes(n)).map((n) => n.nodeType === 3 ? n.data : n.localName) }
  })
/** the first pass of resume is over */
const resumed = (page) => page.waitForFunction(() => !!globalThis.__qatr)
/** the markup the server wrote into the app's container ('' for the client shell) */
const serverHTML = async (request, path) => /<div id="app">([\s\S]*?)<\/div>\s*(?:<script type="qat\/state"|<\/body>)/.exec(await (await request.get(path)).text())[1]

test('ssr: import — the shell’s server renders the remote in its own pass; the browser resumes it, nothing rebuilt or refetched', async ({ page, request }) => {
  const html = await serverHTML(request, '/ssr/pay')
  expect(html).toMatch(/<h1 q-\w+>Checkout<\/h1>/) // (the scope attribute hashes the file's path: it differs per checkout)
  expect(html).toContain('Paying as <!--[--><!--,-->Ada') // the shell's context, in the remote, on the server
  expect(html).toContain('pk_test_payments_51') // the remote's own env
  expect(html).toContain('https://api.shop.example') // what the shell passes (ShellEnv)
  expect(html).toContain('Free delivery this week') // the shell's load after the remote's content
  await recordServerNodes(page)
  await page.goto('/ssr/pay')
  await resumed(page)
  const r = await kept(page)
  expect(r.before).toBeGreaterThan(20)
  expect(r).toEqual({ before: r.before, now: r.before, kept: r.before, gone: [] })
  // resumed, not rendered again: mount ran once, the shell's load was not run in the browser
  expect(await page.evaluate(() => [globalThis.__checkoutMounts, globalThis.__newsRuns])).toEqual([1, undefined])
  // and live: the remote's state, the shell's signal inside the remote
  await page.getByRole('button', { name: 'Add tip' }).click()
  await expect(page.locator('.tips')).toHaveText('1')
  await page.locator('.switch').click()
  await expect(page.locator('.payer')).toHaveText('Paying as Grace')
  await expect(page.locator('.payer')).toHaveCSS('font-weight', '700') // its CSS, from the remote's origin, in the server's <head>
  // the remote's route data comes with the page too
  await page.goto('/ssr/pay/7')
  await expect(page.locator('.receipt h1')).toHaveText('Receipt 7')
  expect(await serverHTML(request, '/ssr/pay/7')).toContain('Receipt <!--[--><!--,-->7')
})

test('ssr: fragment — the remote’s own server renders it (ESI-style marker filled in time); its state joins the page’s', async ({ page, request }) => {
  const html = await serverHTML(request, '/ssr/account')
  expect(html).not.toContain('<!--qat:remote:account-->')
  expect(html).toContain('Plan: <!--[--><!--,-->Gold')
  expect(html).toContain('Profile of <!--[--><!--,-->you') // no shell around a fragment on the remote's server
  await recordServerNodes(page)
  await page.goto('/ssr/account')
  await resumed(page)
  // the shell's user arrives in the browser: only that text changes (the same text node)
  await expect(page.locator('.profile .name')).toHaveText('Profile of Ada')
  const r = await kept(page)
  expect(r.before).toBeGreaterThan(20)
  expect(r).toEqual({ before: r.before, now: r.before, kept: r.before, gone: [] })
  // neither the remote's load nor the shell's after it ran again (their positions were shifted to the browser's count)
  expect(await page.evaluate(() => [globalThis.__planRuns, globalThis.__newsRuns])).toEqual([undefined, undefined])
  await expect(page.locator('.plan')).toHaveText('Plan: Gold')
  await expect(page.locator('footer.news')).toHaveText('Free delivery this week')
})

test('ssr: fragment timeout — the marker stays, the browser renders the remote (the client path)', async ({ page, request }) => {
  const t0 = Date.now()
  const html = await serverHTML(request, '/ssr/account/slow')
  expect(Date.now() - t0).toBeLessThan(2500) // the remote takes 3 s; the shell waits 1 s
  expect(html).toContain('<qat-outlet><!--qat:remote:account--></qat-outlet>')
  expect(html).not.toContain('Statements')
  await page.goto('/ssr/account/slow')
  await expect(page.locator('.slow h1')).toHaveText('Statements')
  await expect(page.locator('.slow .note')).toHaveText('Statements are ready')
  // the positions after the remote were left to the browser: the shell's load ran there
  await expect(page.locator('footer.news')).toHaveText('Free delivery this week')
  expect(await page.evaluate(() => globalThis.__newsRuns)).toBe(1)
  await expect(page.locator('.switch')).toBeVisible()
  await page.locator('.switch').click()
  await expect(page.locator('.who')).toHaveText('Signed in as Grace')
})

test('ssr: client-only — a remote mounted without ssr, and a React remote’s widget, render in the browser alone', async ({ page, request }) => {
  // without `ssr`, the remote's routes are 'client' routes: the shell's server sends the shell
  expect(await serverHTML(request, '/ssr/me')).toBe('')
  await page.goto('/ssr/me')
  await expect(page.locator('.profile .name')).toHaveText('Profile of Ada')
  // a framework remote's Custom Element: the server writes the element, React renders inside it
  const home = await serverHTML(request, '/ssr')
  expect(home).toMatch(/<widgets-rating max="5" q-[\w]+ value="4"><\/widgets-rating>/)
  await page.goto('/ssr')
  await resumed(page)
  const rating = page.locator('widgets-rating')
  await expect(rating.locator('button.on')).toHaveCount(4)
  await rating.locator('button').nth(1).click()
  await expect(page.locator('.stars')).toHaveText('Rated 2 of 5')
})
