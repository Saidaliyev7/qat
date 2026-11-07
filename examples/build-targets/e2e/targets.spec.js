// import.meta.glob and a module worker in Chrome, against `qatjs dev` (default) and the build
// (QAT_SERVER=preview): the same app, the same results.
import { expect, test } from '@playwright/test'

const preview = process.env.QAT_SERVER === 'preview'

test('eager glob: every widget, in key order, each a live component', async ({ page }) => {
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto('/')
  await expect(page.locator('#widgets .widget')).toHaveText(['alpha', 'beta 0'])
  await page.locator('#widgets button').click()
  await expect(page.locator('#widgets button')).toHaveText('beta 1')
  expect(errors).toEqual([])
})

test('lazy glob with ?raw: a note is fetched only when opened, as text', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.note')).toHaveText(['./notes/first.md', './notes/second.md'])
  await page.locator('.note').nth(1).click()
  await expect(page.locator('#note')).toHaveText('Second note.')
})

test('lazy glob of modules: each a chunk of its own, loaded on demand', async ({ page }) => {
  const loaded = []
  page.on('request', (r) => loaded.push(new URL(r.url()).pathname))
  await page.goto('/')
  await expect(page.locator('h1')).toHaveText('Build targets')
  expect(loaded.some((p) => /square/.test(p))).toBe(false)
  await page.locator('#area').click()
  await expect(page.locator('#area-out')).toHaveText('9')
  expect(loaded.some((p) => (preview ? /\/assets\/square-[\w-]{8}\.js$/ : /\/src\/shapes\/square\.ts$/).test(p))).toBe(true)
  expect(loaded.some((p) => /circle/.test(p))).toBe(false)
})

test('a module worker that imports a package and its own module', async ({ page }) => {
  const workers = []
  page.on('worker', (w) => workers.push(new URL(w.url()).pathname))
  await page.goto('/')
  await page.locator('#primes').click()
  await expect(page.locator('#found')).toHaveText('2 3 5 7 11 13 17 19 23 29')
  // dev: the source, served for a worker; the build: its own hashed entry
  expect(workers).toEqual([preview ? expect.stringMatching(/^\/assets\/primes-[\w-]{8}\.js$/) : '/src/workers/primes.ts'])
})

test.describe('the build', () => {
  test.skip(!preview, 'dist/ only')
  test('the worker runs under the strict CSP of csp.json, its hash in the import map', async ({ page, request }) => {
    const csp = await (await request.get('/csp.json')).json()
    expect(csp.directives['worker-src']).toEqual(["'self'"])
    const html = await (await request.get('/')).text()
    const map = JSON.parse(/<script type="importmap"[^>]*>(.*?)<\/script>/.exec(html)[1])
    const manifest = await (await request.get('/manifest.json')).json()
    const w = manifest['src/workers/primes.ts']
    expect(w).toMatchObject({ worker: 'esm', file: expect.stringMatching(/^assets\/primes-/) })
    expect(map.integrity['/' + w.file]).toBe(w.integrity)
    // the page, with the policy as a header
    await page.route('/', async (route) => route.fulfill({ response: await route.fetch(), headers: { 'content-type': 'text/html', 'content-security-policy': csp.policy } }))
    const violations = []
    page.on('console', (m) => /Content Security Policy|Refused/.test(m.text()) && violations.push(m.text()))
    await page.goto('/')
    await page.locator('#primes').click()
    await expect(page.locator('#found')).toHaveText('2 3 5 7 11 13 17 19 23 29')
    expect(violations).toEqual([])
  })
})
