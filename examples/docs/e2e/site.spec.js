// The docs site: navigation, the nested layouts, search (the ⌘K palette), the theme and the
// language (persisted), the landing page, qat/ui's pages and the phone's bottom sheet.
import { readFileSync, readdirSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { COMPONENTS } from '../src/data/components.js'

/** the sidebar's links: every docs/*.md, qat/ui's index (its pages too, on a qat/ui page), the two playgrounds, the benchmark and the agents pages */
const LINKS = readdirSync(new URL('../../../docs/', import.meta.url)).filter((f) => f.endsWith('.md')).length + 1 + 4
const json = (f) => JSON.parse(readFileSync(new URL('../../../' + f, import.meta.url), 'utf8'))

/** the app has taken over the prerendered page (one copy of it, the router live) */
// (the prerendered copy alone matches the same selectors before the app renders, so a test that marks
// nodes could mark the copy the app then removes: wait for the app's modules to be in first)
const ready = async (page) => {
  await page.waitForLoadState('networkidle')
  await page.waitForFunction(() => document.querySelectorAll('#app > header.top').length === 1 && document.querySelectorAll('h1').length === 1 && !!document.querySelector('#app main'))
}

test('navigation: sidebar, previous/next, a table-of-contents link — client-side, the current page marked', async ({ page }) => {
  await page.goto('/docs')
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
  // where the page is: its group, then the page
  await expect(page.locator('.crumbs')).toHaveText(/Data and state\s*\/\s*The <Head>/)
  // a link inside the content goes to another page by route
  await page.goto('/docs')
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

test('every docs page and every qat/ui page is in the sidebar, in reading order, and one route each', async ({ page }) => {
  await page.goto('/docs')
  await ready(page)
  const hrefs = await page.locator('nav.sidebar a').evaluateAll((as) => as.map((a) => a.getAttribute('href')))
  expect(hrefs.slice(0, 6)).toEqual(['/docs', '/reactivity', '/components', '/events', '/styling', '/tsx'])
  expect(hrefs).toEqual(expect.arrayContaining(['/runtime', '/security', '/browsers', '/scale', '/ui', '/play', '/play/migrate', '/benchmark', '/agents']))
  expect(new Set(hrefs).size).toBe(hrefs.length)
  expect(hrefs.length).toBe(LINKS)
  // on a qat/ui page, the set's pages are listed under its index, the current one marked
  await page.locator('nav.sidebar a[href="/ui"]').click()
  await expect(page.locator('nav.sidebar a[href^="/ui/"]')).toHaveCount(COMPONENTS.length)
  await page.locator('nav.sidebar a[href="/ui/date"]').click()
  await expect(page.locator('nav.sidebar a[aria-current="page"]')).toHaveText('Date and time')
})

test('search: ⌘K or / opens the palette; the index loads on first use; results by score; Enter follows one; Esc closes', async ({ page }) => {
  const asked = []
  page.on('request', (r) => /search-[\w-]+\.json$/.test(r.url()) && asked.push(r.url()))
  await page.goto('/docs')
  await ready(page)
  await page.waitForLoadState('networkidle')
  expect(asked).toEqual([]) // not before the palette opens
  const palette = page.locator('dialog.ui-palette')
  const input = palette.locator('input[role="combobox"]')
  await page.keyboard.press('/')
  await expect(palette).toBeVisible()
  await expect(input).toBeFocused()
  // with no query: every page, by group
  await expect(palette.locator('.ui-menu-group').first()).toHaveText('Getting started')
  await expect(palette.getByRole('option', { name: 'Reactivity' })).toBeVisible()
  await page.keyboard.type('keep alive')
  const first = palette.getByRole('option').first()
  await expect(first).toContainText(/keep/i)
  expect(asked.length).toBe(1)
  await expect(input).toHaveAttribute('aria-activedescendant', await first.getAttribute('id'))
  await page.keyboard.press('Enter')
  await expect(palette).toBeHidden()
  await expect(page).toHaveURL(/\/[\w-]+#[\w-]+$/)
  // nothing found; Esc closes and gives the focus back
  await page.keyboard.press('ControlOrMeta+k')
  await expect(palette).toBeVisible()
  await page.keyboard.type('zzzqqq')
  await expect(palette.locator('.ui-option-note')).toHaveText('Nothing matches')
  await page.keyboard.press('Escape')
  await expect(palette).toBeHidden()
  // a qat/ui component by its name; the button opens it too
  await page.locator('.search-button').click()
  await page.keyboard.type('DatePicker')
  await expect(palette.getByRole('option', { name: 'Date and time' })).toBeVisible()
  await palette.getByRole('option', { name: 'Date and time' }).click()
  await expect(page).toHaveURL(/\/ui\/date$/)
  await expect(page.locator('h1')).toHaveText('Date and time')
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
  await expect(page.locator('nav.sidebar a[href="/docs"]')).toHaveText('Introduction')
  await page.locator('.lang select').selectOption('az')
  await expect(page.locator('nav.sidebar a[href="/docs"]')).toHaveText('Giriş')
  await expect(page.locator('nav.sidebar h2').first()).toHaveText('Başlanğıc')
  await expect(page.locator('.search-button')).toContainText('Axtar')
  await expect(page.locator('nav.sidebar')).toHaveAttribute('lang', 'az')
  await expect(page.locator('.pager .next span')).toHaveText('Növbəti')
  await expect(page.locator('h1')).toHaveText('Routing') // content: English
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')
  await page.reload()
  await ready(page)
  await expect(page.locator('nav.sidebar a[href="/docs"]')).toHaveText('Giriş')
  await expect(page.locator('.lang select')).toHaveValue('az')
  await page.locator('.lang select').selectOption('en')
  await expect(page.locator('nav.sidebar a[href="/docs"]')).toHaveText('Introduction')
})

test('an unknown address renders the 404 page (and /README is /)', async ({ page }) => {
  await page.goto('/no-such-page')
  await expect(page.locator('h1')).toHaveText('Page not found')
  await expect(page).toHaveTitle('Not found · Qat')
  await page.goto('/README')
  await expect(page).toHaveURL(/\/docs$/)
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
  await expect(page.locator('nav.sidebar a[href="/docs"]')).toHaveText('Giriş')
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

test('the landing page: its numbers are the result files’, Bill.qx is live, the modes switch, the code is coloured by concept', async ({ page }) => {
  await page.goto('/')
  await ready(page)
  await expect(page.locator('h1')).toHaveText('Your whole app, understood.')
  const { sizes } = json('scripts/size/frozen.json')
  const core = Object.entries(sizes).find(([k]) => k.startsWith('qat core'))[1]
  const ssr = json('benchmarks/scale/results/phase-9a-a1-server.json')
  await expect(page.locator('.number strong')).toHaveText([`${(core / 1000).toFixed(1)} kB`, '0', `${Math.round(ssr.p95)} ms`])
  // the hero renders Bill.qx: a click writes one text node
  await expect(page.locator('.bill-total strong')).toHaveText('84.00 ₼')
  await page.evaluate(() => (globalThis.__total = document.querySelector('.bill-total strong')))
  await page.locator('.bill-add').click()
  await expect(page.locator('.bill-total strong')).toHaveText('88.20 ₼')
  await expect(page.locator('.demo-foot')).toHaveText('Changed 1 value. Wrote 1 text node. Re-rendered nothing.')
  expect(await page.evaluate(() => globalThis.__total === document.querySelector('.bill-total strong'))).toBe(true)
  // the render mode: one table, the chosen cell lit
  await page.getByRole('radio', { name: 'Island' }).click()
  await expect(page.locator('.ships li.on')).toContainText('Island')
  // the code blocks: state, derived in their colours; hovering a name lights its reads
  const block = page.locator('.code', { hasText: 'Bill.qx' }).first()
  await expect(block.locator('.q-call.q-state')).toHaveText('state')
  await expect(block.locator('.code-status')).toHaveText(/14 lines, 2 reactive names/)
  await block.locator('.q-id[data-id="tip"]').first().hover()
  await expect(block.locator('.code-status')).toHaveText(/^tip is state, read in \d+ places$/)
  await expect(block.locator('.q-id.on').first()).toHaveAttribute('data-id', 'tip')
  // the .qx and the .tsx compile to the same output, measured at build
  await expect(page.getByText(/^Same compiler, same output: both compile to \d+ B gzip/)).toBeVisible()
  // az: the copy follows the language
  await page.locator('.lang select').selectOption('az')
  await expect(page.locator('h1')).toHaveText('Bütün tətbiqiniz, başa düşülmüş.')
  await page.locator('.lang select').selectOption('en')
})

test('a qat/ui page: the component live above its source, `qatjs add`, each component’s props and events from the manifest, its keys', async ({ page }) => {
  const manifest = json('packages/ui/custom-elements.json')
  const mod = manifest.modules.find((m) => m.path === 'components/toggle/toggle.qx')
  await page.goto('/ui/toggle')
  await ready(page)
  await expect(page.locator('h1')).toHaveText('Toggle')
  // live: the example's own state
  await expect(page.locator('.live p')).toHaveText('Emails on')
  await page.locator('.live').getByRole('switch', { name: 'Email me on failures' }).click()
  await expect(page.locator('.live p')).toHaveText('Emails off')
  // its source, as it reads after `qatjs add` (./ui/), and the command
  await expect(page.locator('.live-source .code-file')).toHaveText('Example.qx')
  await expect(page.locator('.live-source pre')).toContainText("from './ui/toggle/toggle.qx'")
  await expect(page.locator('pre', { hasText: 'npx qatjs add toggle' })).toBeVisible()
  // the props and events tables: the manifest's
  const d = mod.declarations[0]
  const props = page.locator('table', { has: page.locator('caption', { hasText: 'Toggle: props' }) })
  await expect(props.locator('tbody tr td:first-child')).toHaveText(d.members.map((m) => m.name))
  const events = page.locator('table', { has: page.locator('caption', { hasText: 'Toggle: events' }) })
  await expect(events.locator('tbody tr td:first-child')).toHaveText(d.events.map((e) => 'on:' + e.name))
  await expect(page.locator('#keys + .table kbd').first()).toHaveText('Space, Enter')
  // every component has its page: the index links each one
  await page.goto('/ui')
  await ready(page)
  await expect(page.locator('.ui-cards a')).toHaveCount(COMPONENTS.length)
})

test('on a phone the sidebar is a bottom sheet behind Menu: Close, Escape and a followed link close it', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/router')
  await ready(page)
  const sheet = page.locator('nav.sidebar')
  await expect(sheet).toBeHidden()
  await page.getByRole('button', { name: 'Menu' }).click()
  await expect(sheet).toBeVisible()
  await expect(sheet.getByRole('button', { name: 'Close the menu' })).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(sheet).toBeHidden()
  await page.getByRole('button', { name: 'Menu' }).click()
  await sheet.locator('a[href="/state"]').click()
  await expect(page.locator('h1')).toHaveText(/^State/)
  await expect(sheet).toBeHidden()
  // nothing is wider than the phone
  for (const path of ['/', '/router', '/ui/grid']) {
    await page.goto(path)
    await ready(page)
    expect(await page.evaluate(() => document.documentElement.scrollWidth), path).toBe(390)
  }
})

test('a code block’s Copy copies the code without its line numbers', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto('/reactivity')
  await ready(page)
  const block = page.locator('.code').first()
  await block.hover()
  await block.locator('.code-copy').click()
  await expect(block.locator('.code-copy')).toHaveText('Copied')
  const copied = await page.evaluate(() => navigator.clipboard.readText())
  expect(copied).toBe(await block.locator('pre').innerText())
  expect(copied.startsWith('1')).toBe(false)
})
