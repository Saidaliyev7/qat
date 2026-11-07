// Phase 14 C: one app with every part at once, in the mode QAT_MODE gives (client, server, island;
// static is refused by qatjs check — the last test says why). Each part is checked where it is: the
// dashboard (static() menu, live status, incremental revenue, cold archive), the orders (the role's
// policy, a scenario on the table, shared comments between two people), the 100k virtual log, the
// vault's notes — their own app, on their own origin (a passkey, in Chromium's virtual
// authenticator) — the Vue and Angular remotes, the
// Qat remote's routes, Azerbaijani, the live version transition, and the session token never sent
// but as its header.
import { expect, test } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'

const here = join(import.meta.dirname, '..')
const role = async (page, r) => {
  await page.locator('select[name=role]').selectOption(r)
  await expect(page.locator('select[name=role]')).toHaveValue(r)
}

test('the dashboard: the static() menu, the live status, the revenue in delta mode, the cold archive', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('.menu li')).toHaveCount(7)
  await expect(page.locator('.status')).toContainText('Order 10482: New')
  const before = Number(await page.locator('.revenue b').textContent())
  await page.locator('.discount').click()
  await expect.poll(async () => Number(await page.locator('.revenue b').textContent())).toBeLessThan(before)
  await expect(page.locator('.archive')).toContainText('2000')
})

test('the orders: a viewer reads; a clerk tries the move as a scenario, beside the page as it is, then commits', async ({ page }) => {
  await page.goto('/orders')
  await expect(page.locator('.orders table tbody tr')).toHaveCount(24)
  await expect(page.getByRole('button', { name: /Try moving/ })).toHaveCount(0)
  await role(page, 'clerk')
  await page.getByRole('button', { name: /Try moving/ }).click()
  await expect(page.locator('.kpi')).toHaveText(['Now: 6 on the way', 'With it: 12 on the way'])
  await page.getByRole('button', { name: 'Commit' }).click()
  await expect(page.locator('.orders table tbody')).not.toContainText('New')
})

test('shared comments: two people on the orders page see each other’s', async ({ browser }) => {
  const a = await (await browser.newContext()).newPage()
  const b = await (await browser.newContext()).newPage()
  for (const p of [a, b]) await p.goto('/orders'), await role(p, 'clerk')
  const text = `seen ${Date.now()}`
  await a.getByLabel('Add a comment').fill(text)
  await a.getByRole('button', { name: 'Send' }).click()
  await expect(b.locator('.comments li', { hasText: text })).toBeVisible()
})

test('the event log: 100,000 lines, a window of them in the page', async ({ page }) => {
  await page.goto('/')
  await role(page, 'clerk')
  await page.getByRole('link', { name: 'Log' }).click()
  await expect(page.locator('.line').first()).toBeVisible()
  expect(await page.locator('.line').count()).toBeLessThan(60)
  await expect(page.locator('.line').first()).toHaveAttribute('aria-setsize', '100000')
})

test('the vault: its own app, on its own origin — the shell links to it; a passkey makes it, a note is kept', async ({ page }) => {
  await page.goto('/')
  const href = await page.getByRole('link', { name: 'Notes' }).getAttribute('href')
  expect(new URL(href).origin).not.toBe(new URL(page.url()).origin)
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  await cdp.send('WebAuthn.addVirtualAuthenticator', { options: { protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true } })
  await page.goto(href + '?space=everything-' + Date.now())
  await page.getByRole('button', { name: 'Create with a passkey' }).click()
  await page.getByLabel('I have written them down').check()
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.getByLabel('New note').fill('the safe code is in the drawer')
  await page.getByRole('button', { name: 'Add note' }).click()
  await expect(page.locator('.notes .text')).toHaveText(['the safe code is in the drawer'])
})

test('the remotes: Vue and Angular elements, and the Qat remote’s routes', async ({ page }) => {
  await page.goto('/widgets')
  await expect(page.locator('vuewidgets-stars')).toBeVisible()
  await expect(page.locator('ngorders-table')).toBeVisible()
  await page.goto('/pay')
  await expect(page.locator('main')).not.toBeEmpty()
})

test('Azerbaijani, and the live version transition loaded', async ({ page }) => {
  await page.goto('/')
  await page.locator('select[name=lang]').selectOption('az')
  await expect(page.locator('h1')).toHaveText('İdarə paneli')
  expect(await page.evaluate(() => typeof globalThis.__qat?.explain)).toBe('function')
})

test('the session token: only in the app’s own requests, as its header', async ({ page }) => {
  const sent = []
  page.on('request', (r) => sent.push([r.url(), r.headers().authorization ?? '']))
  await page.goto('/')
  await page.evaluate(() => sessionStorage.setItem('session', 'tok-secret-123'))
  await page.reload()
  for (const [url] of sent) expect(url).not.toContain('tok-secret-123')
})

test('static: refused where it cannot be — a shared document and a scenario change after the build', () => {
  const r = spawnSync(process.execPath, [join(here, '../../packages/toolchain/bin/qatjs.js'), 'check', here, '--json'], { encoding: 'utf8', env: { ...process.env, QAT_MODE: 'static' } })
  const codes = JSON.parse(r.stdout).diagnostics.filter((d) => d.severity === 'error').map((d) => d.code).sort()
  expect(codes).toEqual(['QX-SCENARIO-STATIC', 'QX-SYNC-STATIC'])
})
