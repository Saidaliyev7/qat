// Verifies the prerendered dist/ (`qatjs compress --static`: node prerender.mjs first): for every route,
//   - the file exists, with the page's own <title>, meta description, h1 and the app's module script,
//     and no URL of the server it was rendered on
//   - without JavaScript it is the page: its h1, its content, the sidebar's links
//   - with JavaScript it becomes the app by resuming: one copy of the page, no element of the body
//     removed (the server's nodes are kept; a docs article's HTML is its own binding), no layout
//     shift, no console error, and client-side navigation works from it
//
//   node verify-prerender.mjs     exits 1 on the first failure
import { existsSync, readFileSync } from 'node:fs'
import { chromium } from '@playwright/test'
import { fileOf, routes, startPreview } from './prerender.mjs'

const fail = (route, why) => {
  throw new Error(`verify-prerender ${route}: ${why}`)
}

export async function verify({ log = console.log } = {}) {
  const list = routes()
  for (const route of list) {
    const file = fileOf(route)
    if (!existsSync(file)) fail(route, `no ${file}: run node prerender.mjs`)
    const html = readFileSync(file, 'utf8')
    if ((html.match(/<title[\s>]/g) ?? []).length !== 1) fail(route, 'not exactly one <title>')
    if (!/<meta name="description" content="[^"]{20,}"/.test(html)) fail(route, 'no meta description')
    if (!/<h1[\s>]/.test(html)) fail(route, 'no <h1>')
    if (!/<script (async )?type="module" src="\/assets\/main-[\w-]+\.js"/.test(html)) fail(route, 'no module script')
    if (/(href|src)="https?:\/\/localhost/.test(html)) fail(route, 'a URL of the prerender server is left in it')
  }
  const server = await startPreview()
  const browser = await chromium.launch({ channel: 'chrome' })
  const results = []
  try {
    const noJS = await browser.newContext({ javaScriptEnabled: false })
    const withJS = await browser.newContext()
    for (const route of list) {
      // without JavaScript: the page as written
      const a = await noJS.newPage()
      await a.goto(server.url + route)
      const h1 = (await a.locator('h1').first().textContent())?.trim()
      const text = (await a.locator('main').first().innerText()).length
      // (the landing page has the top bar's links, not the sidebar)
      const home = route === '/'
      const links = await a.locator(home ? '.top-nav a' : 'nav.sidebar a').count()
      if (!h1 || text < 200 || links < (home ? 3 : 10)) fail(route, `without JavaScript: h1 ${JSON.stringify(h1)}, ${text} characters, ${links} sidebar links`)
      await a.close()

      // with JavaScript: the app takes over in place
      const b = await withJS.newPage()
      const errors = []
      b.on('pageerror', (e) => errors.push(e.message))
      b.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
      await b.addInitScript(() => {
        globalThis.__cls = 0
        new PerformanceObserver((l) => l.getEntries().forEach((e) => !e.hadRecentInput && (globalThis.__cls += e.value))).observe({ type: 'layout-shift', buffered: true })
        // (resume keeps the server's nodes: what the browser removes from the body is recorded; a
        // docs article's content is set again by its own innerHTML binding, and <Head> moves the head's)
        globalThis.__removed = []
        new MutationObserver((l) => l.forEach((m) => m.target.closest?.('head, article.prose') || m.removedNodes.forEach((n) => n.nodeType === 1 && globalThis.__removed.push(n.tagName)))).observe(document, { childList: true, subtree: true })
      })
      await b.goto(server.url + route, { waitUntil: 'networkidle' })
      // one copy of the page: one header, one h1
      await b.waitForFunction(() => document.querySelectorAll('#app > header.top').length === 1 && document.querySelectorAll('h1').length === 1, null, { timeout: 10_000 }).catch(() => fail(route, 'with JavaScript: not one copy of the page'))
      const after = (await b.locator('h1').textContent())?.trim()
      if (after !== h1) fail(route, `the app's h1 ${JSON.stringify(after)} is not the prerendered ${JSON.stringify(h1)}`)
      const cls = await b.evaluate(() => globalThis.__cls)
      if (cls > 0.01) fail(route, `layout shift ${cls.toFixed(3)} while the app took over`)
      // resumed, not rebuilt: the page's own elements are the server's
      const removed = await b.evaluate(() => globalThis.__removed)
      if (removed.length) fail(route, `the browser rebuilt the page (removed: ${removed.join(', ')})`)
      if (errors.length) fail(route, `console errors: ${errors.join('; ')}`)
      // the app is live: a sidebar link navigates without loading a page
      await b.evaluate(() => (globalThis.__same = true))
      const target = route === '/' ? '/docs' : route === '/state' ? '/load' : '/state'
      await b.locator(`${route === '/' ? '.top-nav' : 'nav.sidebar'} a[href="${target}"]`).click()
      await b.waitForURL(server.url + target)
      await b.waitForFunction((t) => document.querySelector('nav.sidebar a[aria-current="page"]')?.getAttribute('href') === t, target)
      if (!(await b.evaluate(() => globalThis.__same))) fail(route, 'the link loaded a new page: the app did not take over')
      results.push({ route, h1, cls })
      await b.close()
    }
  } finally {
    await browser.close()
    await server.close()
  }
  log?.(`verify-prerender: ${results.length} routes ok (HTML without JavaScript; resumed in place: no element rebuilt, no layout shift, no errors; client-side navigation)`)
  return results
}

if (process.argv[1] === import.meta.filename) await verify()
