// examples/market (D328): a shop written from the docs and qat/ui, every page of it rendered on the
// server and resumed (D340, D341: the cart, the checkout and the account too — what they show is
// in the browser's localStorage, and who is signed in reaches the server as a cookie). Built by `qatjs compress`, served by its own server
// entry, used in Chrome from the catalog to a placed order. Each step below is something the
// app found: a keyed load resumed while streaming, a branch of an element, a string and a
// component, a failed load's status, a write to a store in a handler beside the JSX.
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium, type Browser, type Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { compress } from '../src/compress.js'

const dir = join(process.cwd(), 'examples/market')
const bin = join(process.cwd(), 'packages/toolchain/bin/qatjs.js')
const UI = 'button shell input select card badge avatar breadcrumb dialog toast form empty pagination skeleton tabs slider checkbox progress stepper table'.split(' ')

let server: { url: string; close: () => Promise<void> }
let browser: Browser
let page: Page
const errors: string[] = []
const text = async (sel: string) => (await page.locator(sel).first().textContent())?.replace(/\s+/g, ' ').trim()
const path = () => page.url().replace(server.url, '')
const cards = () => page.locator('#products > *').count()

beforeAll(async () => {
  // (its qat/ui copies, as an app adds them)
  const add = spawnSync(process.execPath, [bin, 'add', ...UI, '--qx', '--force'], { cwd: dir, encoding: 'utf8' })
  expect(add.status, add.stderr).toBe(0)
  await compress({ root: dir, log: null })
  const entry = await import(pathToFileURL(join(dir, 'dist/server/entry.mjs')).href + '?t=' + Date.now())
  const { listen } = await import('@qatjs/server/node')
  server = await listen(entry.handler, 0)
  browser = await chromium.launch({ channel: 'chrome' })
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(8000)
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && !/status of 404/.test(m.text()) && errors.push(m.text()))
}, 120_000)
afterAll(async () => {
  await browser?.close()
  await server?.close()
})

describe('examples/market, server-rendered and resumed', () => {
  it('qatjs check: no error', () => {
    const r = spawnSync(process.execPath, [bin, 'check', dir, '--json'], { encoding: 'utf8' })
    expect(JSON.parse(r.stdout).diagnostics.filter((d: any) => d.severity === 'error')).toEqual([])
  }, 60_000) // (a type check of the whole app: seconds on a busy machine)

  it('the server sends the product, and a product that does not exist is a 404 with its catch page', async () => {
    const ok = await fetch(server.url + '/product/5')
    expect([ok.status, /<h1[^>]*>(?:<!--[^>]*-->)*Classic Hammock/.test(await ok.text())]).toEqual([200, true])
    const gone = await fetch(server.url + '/product/9999')
    expect([gone.status, (await gone.text()).includes('No such product')]).toEqual([404, true])
  })

  it('a product that does not exist: the page says so after it resumes too, and when it is come to by a link (D351)', async () => {
    // (the server's page said "We could not find that product"; the error it handed the browser
    // had its name and message and not its status, and the resumed page said "This page did not load")
    await page.goto(server.url + '/product/9999')
    await page.waitForSelector('#why')
    await page.waitForTimeout(700)
    expect(await text('.ui-empty-title')).toBe('We could not find that product')
    // (by a link from a server-rendered page: the next page's data comes as a delta)
    await page.goto(server.url + '/catalog')
    await page.waitForSelector('#products > *')
    await page.evaluate(() => {
      const a = document.createElement('a')
      a.href = '/product/9998'
      a.id = 'gone'
      a.textContent = 'gone'
      document.querySelector('main')!.append(a)
    })
    await page.click('#gone')
    await page.waitForSelector('#why')
    expect([path(), await text('.ui-empty-title')]).toEqual(['/product/9998', 'We could not find that product'])
    errors.length = 0
  })

  it('a product on sale resumes: its branch is an element, a string and a component', async () => {
    await page.goto(server.url + '/product/5')
    await page.waitForSelector('#title')
    await page.waitForTimeout(500)
    expect([await text('#title'), await page.locator('.buy .was').count(), errors]).toEqual(['Classic Hammock', 1, []])
  })

  it('the catalog resumes; its next page, a facet and a search are fetched and written to the URL', async () => {
    await page.goto(server.url + '/catalog')
    await page.waitForSelector('#products > *')
    expect([await text('#count'), await cards()]).toEqual(['240 products', 12])
    await page.getByRole('link', { name: /^2$|page 2/i }).or(page.getByRole('button', { name: /^2$|page 2/i })).first().click()
    await expect.poll(path).toBe('/catalog?page=2')
    await expect.poll(cards).toBe(12)
    await page.getByLabel(/^Kavir/).check()
    await expect.poll(() => text('#count')).toBe('36 products')
    expect(path()).toBe('/catalog?brands=Kavir')
    await page.getByLabel('Search products').fill('lamp')
    await page.waitForSelector('.suggest a')
    await page.getByLabel('Search products').press('Enter')
    await expect.poll(() => text('#count')).toBe('14 products')
  })

  it('a product into the cart, the cart’s side sheet, a quantity and a coupon', async () => {
    await page.locator('#products a').first().click()
    await page.waitForSelector('#title')
    await page.getByRole('button', { name: 'Add to cart' }).click()
    await expect.poll(() => text('#in-cart')).toBe('1 in your cart')
    await page.getByRole('button', { name: /^Cart/ }).click()
    await page.waitForSelector('dialog[open]')
    await page.locator('dialog[open]').getByRole('button', { name: 'View cart' }).click()
    await expect.poll(path).toBe('/cart')
    await page.getByRole('button', { name: 'One more' }).first().click()
    await expect.poll(() => text('.qty output')).toBe('2')
    await page.getByLabel('Coupon').fill('NOPE')
    await page.getByRole('button', { name: 'Apply' }).click()
    await expect.poll(() => page.getByText('That code is not valid').count()).toBe(1)
    await page.getByLabel('Coupon').fill('welcome10')
    await page.getByRole('button', { name: 'Apply' }).click()
    await expect.poll(() => text('#coupon')).toBe('WELCOME10: 10% off')
  })

  it('the checkout is behind a sign-in; fields that leave the page do not block it; the backend’s refusal is the field’s error', async () => {
    await page.click('a[href="/checkout"]')
    await expect.poll(path).toBe('/login?next=/checkout')
    await page.getByLabel('Email').fill('ada@example.com')
    await page.getByLabel('Password').fill('wrong1')
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect.poll(() => page.getByText('The email or the password is wrong').count()).toBe(1)
    await page.getByLabel('Password').fill('secret12')
    await page.getByRole('button', { name: 'Sign in' }).click()
    await expect.poll(path).toBe('/checkout')
    await page.getByLabel(/Collect it yourself/).check()
    await expect.poll(() => page.getByLabel('Street and building').count()).toBe(0)
    await page.getByLabel('Phone').fill('000 0000')
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByLabel('Cash on delivery').check()
    await expect.poll(() => page.getByLabel('Card number').count()).toBe(0)
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: /Place the order/ }).click()
    await expect.poll(() => page.getByText('That phone number cannot be reached').count()).toBe(1)
    await page.getByLabel('Phone').fill('+994 50 123 45 67')
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.getByRole('button', { name: /Place the order/ }).click()
    await page.waitForSelector('#order-id')
    expect([await text('#status'), await page.getByRole('button', { name: /^Cart/ }).textContent()]).toEqual(['Processing', 'Cart (0)'])
  })

  it('the order is cancelled and put back; the account counts it; nothing was logged as an error', async () => {
    await page.getByRole('button', { name: 'Cancel the order' }).click()
    await page.getByRole('button', { name: 'Cancel the order' }).last().click()
    await expect.poll(() => text('#status')).toBe('Cancelled')
    await page.getByRole('button', { name: 'Undo' }).click()
    await expect.poll(() => text('#status')).toBe('Processing')
    await page.goto(server.url + '/account')
    await page.waitForSelector('#name')
    expect([await text('#name'), await text('#orders')]).toEqual(['Ada', '1'])
    expect(errors).toEqual([])
  })

  it('the account’s pages are the server’s for someone signed in, a redirect for anyone else (the guard reads the request)', async () => {
    const ask = (path: string, cookie = '') => fetch(server.url + path, { redirect: 'manual', headers: cookie ? { cookie } : {} })
    const out = await ask('/orders')
    expect([out.status, out.headers.get('location')]).toEqual([302, server.url + '/login?next=/orders'])
    const page1 = await ask('/orders', 'theme=dark; market-in=1')
    expect([page1.status, /<h1[^>]*>(?:<!--[^>]*-->)*Your orders/.test(await page1.text())]).toEqual([200, true])
    // (the frame keeps that cookie beside the session: the browser, signed in above, has it)
    expect(await page.evaluate(() => document.cookie)).toContain('market-in=1')
  })

  it('a cart the server knows nothing of: the cart and the checkout, loaded from the server, resume as the browser has them', async () => {
    await page.goto(server.url + '/product/7')
    await page.waitForSelector('#title')
    await page.waitForTimeout(400)
    await page.getByRole('button', { name: /Add to cart/ }).first().click()
    await expect.poll(() => page.getByRole('button', { name: /^Cart/ }).textContent()).toBe('Cart (1)')
    // (the server's page says the cart is empty; the browser's has its line, and the sums work)
    expect(await (await fetch(server.url + '/cart')).text()).toContain('Your cart is empty')
    await page.goto(server.url + '/cart')
    await page.waitForSelector('main h1')
    await page.waitForTimeout(400)
    expect([await page.getByText('Your cart is empty').count(), await page.getByRole('link', { name: 'Go to checkout' }).count()]).toEqual([0, 1])
    // the checkout, reloaded: the server rendered "nothing to check out", the browser makes the
    // steps and the form — in their places (the form was above its stepper, and an insert threw)
    await page.goto(server.url + '/checkout')
    await page.waitForSelector('main h1')
    await page.waitForTimeout(400)
    const order = await page.evaluate(() => [...document.querySelectorAll('main > *')].map((e) => e.localName + (e.className ? '.' + String(e.className).split(' ')[0] : '')))
    expect(order).toEqual(['nav.ui-breadcrumb', 'h1', 'ol.ui-stepper', 'div.cols'])
    expect([await page.getByText('There is nothing to check out').count(), await page.getByLabel('Full name').count()]).toEqual([0, 1])
    expect(errors).toEqual([])
  })

  it('a page reached by a link from another server page (a delta): its breadcrumb is in order', async () => {
    await page.goto(server.url + '/cart')
    await page.waitForSelector('main h1')
    await page.waitForTimeout(400)
    await page.getByRole('link', { name: 'Go to checkout' }).click()
    await expect.poll(path).toBe('/checkout')
    await page.waitForTimeout(400)
    const crumbs = () => page.evaluate(() => [...document.querySelectorAll('.ui-crumbs > *')].map((e) => `${e.localName}:${e.textContent!.trim()}:${e.querySelectorAll('svg').length}`))
    const byLink = await crumbs()
    expect(byLink).toEqual(['li:Market:0', 'li:Cart:1', 'li:Checkout:1'])
    await page.reload()
    await page.waitForSelector('main h1')
    await page.waitForTimeout(400)
    expect(await crumbs()).toEqual(byLink)
    expect(errors).toEqual([])
  })
})
