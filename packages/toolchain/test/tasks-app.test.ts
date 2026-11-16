// An app written from the docs, built and used in a browser (D327): a layout with route data, a
// store that persists, a keyed list filtered through `query()` with `bind:`, a form with a field
// that comes and goes, a route load that fails into its catch page. Each step is a defect a review
// found by reading and fixed (D325–D327) — here they are held by an app, as a user meets them.
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { chromium, type Browser, type Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { compress } from '../src/compress.js'
import { preview } from '../src/preview.js'

const dir = join(process.cwd(), 'packages/toolchain/test/.out/tasks-app')
const range = '^' + JSON.parse(readFileSync(join(process.cwd(), 'packages/toolchain/package.json'), 'utf8')).version
const USES = { '@qatjs/core': 'qat', '@qatjs/router': 'router', '@qatjs/load': 'load', '@qatjs/form': 'form', '@qatjs/store': 'store' }

let server: Awaited<ReturnType<typeof preview>>
let browser: Browser
let page: Page
const errors: string[] = []
const text = async (sel: string) => (await page.locator(sel).first().textContent())?.replace(/\s+/g, ' ').trim()
const rows = () => page.locator('#list li').count()
const path = () => page.url().replace(server.url, '')

beforeAll(async () => {
  rmSync(dir, { recursive: true, force: true })
  cpSync(join(process.cwd(), 'packages/toolchain/test/fixtures/tasks-app'), dir, { recursive: true })
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'tasks-app', private: true, type: 'module', dependencies: Object.fromEntries(Object.keys(USES).map((n) => [n, range])), devDependencies: { '@qatjs/toolchain': range } }, null, 2))
  mkdirSync(join(dir, 'node_modules/@qatjs'), { recursive: true })
  for (const [name, folder] of Object.entries(USES)) symlinkSync(join(process.cwd(), 'packages', folder), join(dir, 'node_modules', name), 'junction')
  await compress({ root: dir, log: null })
  server = await preview({ root: dir, port: 0, log: null })
  browser = await chromium.launch({ channel: 'chrome' })
  page = await browser.newPage()
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
}, 60_000)
afterAll(async () => {
  await browser?.close()
  await server?.close()
})

describe('an app written from the docs', () => {
  it('qatjs check finds nothing in it', () => {
    const r = spawnSync(process.execPath, [join(process.cwd(), 'packages/toolchain/bin/qatjs.js'), 'check', dir, '--json'], { encoding: 'utf8' })
    expect(JSON.parse(r.stdout).diagnostics.filter((d: any) => d.severity === 'error')).toEqual([])
  }, 60_000) // (a type check of the whole app: seconds on a busy machine)

  it('the list: the layout’s data, the store’s derived count, search', async () => {
    await page.goto(server.url + '/')
    await page.waitForSelector('#list li')
    expect([await text('#brand'), await text('#open'), await rows()]).toEqual(['Tasks', '1 open', 2])
    await page.fill('#search', 'router')
    await expect.poll(rows).toBe(1)
    await page.fill('#search', 'zzz')
    await expect.poll(() => page.locator('#empty').count()).toBe(1)
    await page.fill('#search', '')
  })

  it('bind: to a query() signal filters the list and writes the URL', async () => {
    await page.selectOption('#filter', 'open')
    await expect.poll(rows).toBe(1)
    expect(path()).toBe('/?show=open')
    await page.selectOption('#filter', 'all')
    await expect.poll(rows).toBe(2)
    expect(path()).toBe('/')
  })

  it('a chained assignment to two states writes both (last = clicks = 0)', async () => {
    await page.locator('#list li input').nth(1).check()
    await expect.poll(() => text('#stats')).toBe('1 toggles, last 2')
    expect(await text('#open')).toBe('0 open')
    await page.click('#reset')
    await expect.poll(() => text('#stats')).toBe('0 toggles, last 0')
  })

  it('a form: the browser’s message, and a required field that left the page does not block submit', async () => {
    await page.click('a[href="/new"]')
    await page.waitForSelector('#title')
    await page.click('#save')
    await expect.poll(() => page.locator('#title-error').count()).toBe(1)
    await page.fill('#title', 'Dogfood Qat')
    await page.check('#has-due')
    await page.waitForSelector('#due')
    await page.uncheck('#has-due')
    await expect.poll(() => page.locator('#due').count()).toBe(0)
    await page.click('#save')
    await page.waitForSelector('#list li')
    expect([path(), await rows(), await text('#open')]).toEqual(['/', 3, '1 open'])
  })

  it('a route load, and one that fails into its catch page: the layout keeps its data', async () => {
    await page.click('#list li a')
    await page.waitForSelector('#task-title')
    expect([await text('#task-title'), await text('#brand')]).toEqual(['Write the review', 'Tasks'])
    await page.click('a[href="/task/99"]')
    await page.waitForSelector('#missing')
    expect([await text('#missing'), await text('#brand')]).toEqual(['No task 99', 'Tasks'])
  })

  it('a path’s dot is a dot, and a malformed URL is the * route', async () => {
    await page.click('a[href="/v1.0/about"]')
    await page.waitForSelector('#about')
    expect(await text('main p')).toBe('Costs $$100, really.')
    await page.goto(server.url + '/v1X0/about')
    await expect.poll(() => text('h1')).toBe('Not found')
    await page.goto(server.url + '/task/%E0%A4%A')
    await expect.poll(() => text('h1')).toBe('Not found')
  })

  it('the store persists across a reload, and nothing was logged as an error', async () => {
    await page.goto(server.url + '/')
    await page.waitForSelector('#list li')
    expect(await rows()).toBe(3)
    await page.locator('#list li .rm').first().click()
    await expect.poll(rows).toBe(2)
    expect(errors).toEqual([])
  })
})
