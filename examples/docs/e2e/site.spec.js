// The docs site: navigation, the nested layouts, search, the theme and the language (persisted).
import { readdirSync } from 'node:fs'
import { expect, test } from '@playwright/test'

/** the sidebar's links: every docs/*.md, the two playgrounds, the benchmark and the agents pages */
const LINKS = readdirSync(new URL('../../../docs/', import.meta.url)).filter((f) => f.endsWith('.md')).length + 4

/** the app has taken over the prerendered page (one copy of it, the router live) */
// (the prerendered copy alone matches the same selectors before the app renders, so a test that marks
// nodes could mark the copy the app then removes: wait for the app's modules to be in first)
const ready = async (page) => {
  await page.waitForLoadState('networkidle')
  await page.waitForFunction(() => document.querySelectorAll('#app > header.top').length === 1 && document.querySelectorAll('h1').length === 1 && !!document.querySelector('#app main'))
}

test('navigation: sidebar, previous/next, a table-of-contents link — client-side, the current page marked', async ({ page }) => {
  await page.goto('/')
  await ready(page)
  await expect(page.locator('h1')).toHaveText('Qat')
  // the dictionary comes first on page one
  await expect(page.locator('article h2').first()).toHaveText('React → Qat')
  await page.evaluate(() => (globalThis.__spa = 1))
  await page.locator('nav.sidebar a', { hasText: 'Routing' }).click()
  await expect(page).toHaveURL(/\/router$/)
  await expect(page.locator('h1')).toHaveText('Routing')
  await expect(page).toHaveTitle('Routing · Qat')
  await expect(page.locator('nav.sidebar a[aria-current="page"]')).toHaveText('Routing')
  // previous/next in reading order
  await expect(page.locator('.pager a[rel=prev] strong')).toHaveText('Forms')
  await expect(page.locator('.pager .next strong')).toHaveText('The <Head>')
  await page.locator('.pager .next').click()
  await expect(page.locator('h1')).toHaveText('<Head>')
  // a link inside the content goes to another page by route
  await page.goto('/')
  await ready(page)
  await page.evaluate(() => (globalThis.__spa = 1))
  await page.locator('article a[href="/reactivity"]').first().click()
  await expect(page.locator('h1')).toHaveText('Reactivity')
  // the table of contents scrolls to its heading
  await page.setViewportSize({ width: 1400, height: 900 })
  await page.locator('aside.toc a[href="#the-closure-rule"]').click()
  await expect(page).toHaveURL(/\/reactivity#the-closure-rule$/)
  await expect(page.locator('#the-closure-rule')).toBeInViewport()
  expect(await page.evaluate(() => globalThis.__spa)).toBe(1) // no page load on the way
})

test('nested layouts: the site layout survives every navigation, the docs layout only between docs pages', async ({ page }) => {
  await page.goto('/state')
  await ready(page)
  await page.evaluate(() => {
    document.querySelector('header.top').__mark = 'site'
    document.querySelector('.doc').__mark = 'doc'
  })
  await page.locator('nav.sidebar a[href="/load"]').click()
  await expect(page.locator('h1')).toHaveText('Loading data: load')
  expect(await page.evaluate(() => [document.querySelector('header.top').__mark, document.querySelector('.doc').__mark])).toEqual(['site', 'doc'])
  await page.locator('nav.sidebar a[href="/benchmark"]').click()
  await expect(page.locator('h1')).toHaveText('Benchmark')
  expect(await page.evaluate(() => [document.querySelector('header.top').__mark, !!document.querySelector('.doc')])).toEqual(['site', false])
  await page.locator('nav.sidebar a[href="/router"]').click()
  await expect(page.locator('h1')).toHaveText('Routing')
  expect(await page.evaluate(() => document.querySelector('.doc').__mark)).toBeUndefined() // a new docs layout
})

test('every docs page is in the sidebar, in reading order, and one route each', async ({ page }) => {
  await page.goto('/')
  await ready(page)
  const hrefs = await page.locator('nav.sidebar a').evaluateAll((as) => as.map((a) => a.getAttribute('href')))
  expect(hrefs.slice(0, 6)).toEqual(['/', '/reactivity', '/components', '/events', '/styling', '/tsx'])
  expect(hrefs).toEqual(expect.arrayContaining(['/runtime', '/security', '/browsers', '/scale', '/play', '/play/migrate', '/benchmark', '/agents']))
  expect(new Set(hrefs).size).toBe(hrefs.length)
  expect(hrefs.length).toBe(LINKS)
})

test('search: the index loads on first use; results by score; keyboard; Escape closes', async ({ page }) => {
  const asked = []
  page.on('request', (r) => /search-[\w-]+\.json$/.test(r.url()) && asked.push(r.url()))
  await page.goto('/')
  await ready(page)
  await page.waitForLoadState('networkidle')
  expect(asked).toEqual([]) // not before the search box is used
  await page.keyboard.press('/')
  await expect(page.locator('.search input')).toBeFocused()
  await page.keyboard.type('keep alive')
  await expect(page.locator('.search-results li').first()).toBeVisible()
  expect(asked.length).toBe(1)
  const first = page.locator('.search-results li a').first()
  await expect(first.locator('.result-title')).toContainText('keep')
  await expect(first.locator('mark').first()).toBeVisible()
  // arrows move through the results, Enter follows one
  await page.keyboard.press('ArrowDown')
  await expect(first).toBeFocused()
  const href = await first.getAttribute('href')
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(new RegExp(href.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$'))
  await expect(page.locator('.search-results')).not.toHaveClass(/open/)
  // nothing found; Escape closes
  await page.locator('.search input').fill('zzzqqq')
  await expect(page.locator('#search-status')).toHaveText('No results for “zzzqqq”')
  await page.keyboard.press('Escape')
  await expect(page.locator('.search-results')).not.toHaveClass(/open/)
  // Enter in the box opens the best result
  await page.locator('.search input').fill('bind:value')
  await expect(page.locator('.search-results li').first()).toBeVisible()
  await page.locator('.search input').press('Enter')
  await expect(page.locator('h1')).not.toHaveText('Qat')
})

/** qat/ui's --bg (design/ui-tokens.js): #FBFBFA light, #0E0E0F dark */
const LIGHT_BG = 'rgb(251, 251, 250)'
const DARK_BG = 'rgb(14, 14, 15)'

test('theme: follows prefers-color-scheme by default; a choice is kept across reloads (store + persist)', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/')
  await ready(page)
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor)
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBeUndefined()
  expect(await bg()).toBe(DARK_BG)
  await page.emulateMedia({ colorScheme: 'light' })
  expect(await bg()).toBe(LIGHT_BG)
  // system → light → dark
  const button = page.locator('button[data-theme-mode]')
  await expect(button).toHaveAttribute('data-theme-mode', 'system')
  await button.click()
  await expect(button).toHaveAttribute('data-theme-mode', 'light')
  await button.click()
  await expect(button).toHaveAttribute('data-theme-mode', 'dark')
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark')
  expect(await bg()).toBe(DARK_BG)
  expect(JSON.parse(await page.evaluate(() => localStorage.getItem('qat:prefs')))).toMatchObject({ theme: 'dark' })
  // kept: applied before the first paint (index.html's inline script), then by the store
  await page.reload()
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe('dark')
  await ready(page)
  await expect(button).toHaveAttribute('data-theme-mode', 'dark')
  await button.click()
  await expect(button).toHaveAttribute('data-theme-mode', 'system')
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBeUndefined()
})

test('language: AZ/EN for the UI chrome, kept across reloads; the content stays English', async ({ page }) => {
  await page.goto('/router')
  await ready(page)
  await expect(page.locator('nav.sidebar a[href="/"]')).toHaveText('Introduction')
  await page.locator('.lang select').selectOption('az')
  await expect(page.locator('nav.sidebar a[href="/"]')).toHaveText('Giriş')
  await expect(page.locator('nav.sidebar h2').first()).toHaveText('Başlanğıc')
  await expect(page.locator('.search input')).toHaveAttribute('placeholder', 'Sənədlərdə axtar')
  await expect(page.locator('nav.sidebar')).toHaveAttribute('lang', 'az')
  await expect(page.locator('.pager .next span')).toHaveText('Növbəti →')
  await expect(page.locator('h1')).toHaveText('Routing') // content: English
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await page.reload()
  await ready(page)
  await expect(page.locator('nav.sidebar a[href="/"]')).toHaveText('Giriş')
  await expect(page.locator('.lang select')).toHaveValue('az')
  await page.locator('.lang select').selectOption('en')
  await expect(page.locator('nav.sidebar a[href="/"]')).toHaveText('Introduction')
})

test('an unknown address renders the 404 page (and /README is /)', async ({ page }) => {
  await page.goto('/no-such-page')
  await expect(page.locator('h1')).toHaveText('Page not found')
  await expect(page).toHaveTitle('Not found · Qat')
  await page.goto('/README')
  await expect(page).toHaveURL(/\/$/)
  await expect(page.locator('h1')).toHaveText('Qat')
})

test('images: docs/assets/ screenshots, content-hashed, sized, lazy, with their alt text', async ({ page }) => {
  await page.goto('/debug')
  await ready(page)
  const imgs = page.locator('article img')
  await expect(imgs).toHaveCount(2)
  for (const img of await imgs.all()) {
    await img.scrollIntoViewIfNeeded()
    await expect(img).toHaveAttribute('src', /^\/assets\/docs\/debug-[a-z]+-[0-9a-f]{8}\.webp$/)
    await expect(img).toHaveAttribute('loading', 'lazy')
    await expect(img).toHaveAttribute('alt', /.{20,}/)
    await expect.poll(() => img.evaluate((el) => el.complete && el.naturalWidth)).toBeGreaterThan(0)
    // (width and height as the file's: no layout shift)
    expect(await img.evaluate((el) => [el.naturalWidth, el.naturalHeight].join('x'))).toBe(`${await img.getAttribute('width')}x${await img.getAttribute('height')}`)
  }
})

test('Azerbaijani letters and ₼ are drawn by the site’s own faces, in text and in code (no system fallback)', async ({ page }) => {
  await page.goto('/router')
  await ready(page)
  await page.locator('.lang select').selectOption('az')
  await expect(page.locator('nav.sidebar a[href="/"]')).toHaveText('Giriş')
  const AZ = 'Ə ə Ğ ğ I ı İ i Ş ş Ç ç Ö ö Ü ü ₼'
  await page.evaluate((text) => {
    const p = Object.assign(document.createElement('p'), { id: 'az-text', textContent: text, lang: 'az' })
    const code = Object.assign(document.createElement('code'), { id: 'az-code', textContent: text + ' → ≠ ≤' })
    document.querySelector('#app main').append(p, code)
  }, AZ)
  // (a face loads once text needs it: ask for each element's own font, then wait for every load)
  await page.evaluate(() => Promise.all(['#az-text', '#az-code'].map((sel) => ((st) => document.fonts.load(`${st.fontWeight} ${st.fontSize} ${st.fontFamily}`, document.querySelector(sel).textContent))(getComputedStyle(document.querySelector(sel))))).then(() => document.fonts.ready))
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('DOM.enable')
  await cdp.send('CSS.enable')
  const { root } = await cdp.send('DOM.getDocument')
  const faces = async (sel) => {
    const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: sel })
    const { fonts } = await cdp.send('CSS.getPlatformFontsForNode', { nodeId })
    return Object.fromEntries(fonts.map((f) => [f.familyName, f.isCustomFont]))
  }
  // (every glyph from a web font: Inter for text; in code Commit Mono — its own name, CommitMono —
  // JetBrains Mono for Ə ə, and Inter for ₼, which neither mono face draws)
  const text = await faces('#az-text')
  expect(Object.keys(text), JSON.stringify(text)).toEqual(['Inter'])
  const code = await faces('#az-code')
  expect(Object.keys(code).sort(), JSON.stringify(code)).toEqual(['CommitMono', 'Inter', 'JetBrains Mono'])
  expect(Object.values({ ...text, ...code }).every(Boolean)).toBe(true)
  await page.locator('.lang select').selectOption('en')
})
