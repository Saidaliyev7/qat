// Each remote's newer deploy, switched into the open shell page alone (Phase 12 A2, D311): the
// shell imports @qatjs/federate/live; copies of payments and account, live builds (each imports
// @qatjs/core/version/live), are built with `qatjs federate`, served with `qatjs preview`, and put in place of
// the shell's remotes by its overrides (?__qat_remote=). payments is deployed again with a changed
// handler: it switches in place — the tips counted so far stay, the newer handler counts — while
// account, unchanged, is not touched. Then a contract change (an element's props, in its
// custom-elements.json) keeps payments only: account, deployed in the same round, switches.
import { expect, test } from '@playwright/test'
import { spawn, spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const here = join(import.meta.dirname, '..')
const qat = join(here, '../../packages/toolchain/bin/qatjs.js')
test.describe.configure({ mode: 'serial' })
test.setTimeout(120_000)

const root = join(tmpdir(), `qat-fed-live-${process.pid}`)
/** a copy of a remote, a live build, its packages linked */
function copy(app, as = app) {
  const to = join(root, as)
  rmSync(to, { recursive: true, force: true })
  mkdirSync(join(to, 'node_modules'), { recursive: true })
  for (const e of readdirSync(join(here, app))) if (!['node_modules', 'dist'].includes(e)) cpSync(join(here, app, e), join(to, e), { recursive: true })
  for (const e of readdirSync(join(here, app, 'node_modules'))) {
    if (!e.startsWith('@')) symlinkSync(realpathSync(join(here, app, 'node_modules', e)), join(to, 'node_modules', e), 'junction')
    else {
      mkdirSync(join(to, 'node_modules', e))
      for (const p of readdirSync(join(here, app, 'node_modules', e))) symlinkSync(realpathSync(join(here, app, 'node_modules', e, p)), join(to, 'node_modules', e, p), 'junction')
    }
  }
  const routes = join(to, 'src/routes.js')
  writeFileSync(routes, "import '@qatjs/core/version/live'\n" + readFileSync(routes, 'utf8'))
  return to
}
const federate = (dir) => {
  const r = spawnSync(process.execPath, [qat, 'federate', '.'], { cwd: dir, encoding: 'utf8' })
  expect(r.status, r.stderr).toBe(0)
  return JSON.parse(readFileSync(join(dir, 'dist/qat.json'), 'utf8')).build
}
const servers = []
const serve = (dir) =>
  new Promise((resolve, reject) => {
    const p = spawn(process.execPath, [qat, 'preview', '.', '--port', '0'], { cwd: dir, env: { ...process.env, QAT_NO_OPEN: '1' } })
    servers.push(p)
    let out = ''
    p.stdout.on('data', (d) => {
      out += d
      const m = /on (http:\/\/\S+)/.exec(out)
      if (m) resolve(m[1].replace(/\/$/, ''))
    })
    p.on('exit', (code) => reject(new Error(`qatjs preview exited (${code}): ${out}`)))
  })
test.afterAll(() => {
  for (const p of servers) p.kill()
  rmSync(root, { recursive: true, force: true })
})
const edit = (dir, file, from, to) => {
  const text = readFileSync(join(dir, file), 'utf8')
  expect(text, `${file} has ${from}`).toContain(from)
  writeFileSync(join(dir, file), text.replace(from, to))
}
const remotes = (page) => page.evaluate(() => globalThis.__qat?.explain?.('remotes'))

test('a remote deployed again switches alone: its state kept, its newer code in force; the other remote untouched', async ({ page }) => {
  const pay = copy('payments')
  const acc = copy('account')
  const first = federate(pay)
  const accBuild = federate(acc)
  expect([first, accBuild]).toEqual([expect.stringMatching(/^[0-9a-f]{12}$/), expect.stringMatching(/^[0-9a-f]{12}$/)])
  const [payURL, accURL] = await Promise.all([serve(pay), serve(acc)])
  const q = `?__qat_override=demo-override&__qat_remote=${encodeURIComponent(`payments=${payURL}/qat.json`)}&__qat_remote=${encodeURIComponent(`account=${accURL}/qat.json`)}`
  // (account first: its profile; then, navigating, payments' checkout)
  await page.goto('/account/' + q)
  await expect(page.locator('.profile .plan')).toHaveText('Plan: Gold')
  await page.locator('header a', { hasText: 'Pay' }).click()
  await expect(page.locator('.checkout h1')).toHaveText('Checkout')
  // (from the copy, through the override)
  expect(await page.evaluate((u) => performance.getEntriesByType('resource').some((e) => e.name.startsWith(u + '/assets/routes-')), payURL)).toBe(true)
  await page.locator('.tip button').click()
  await page.locator('.tip button').click()
  await expect(page.locator('.tips')).toHaveText('2')
  await page.evaluate(() => (globalThis.__mark = 1))
  const mounts = await page.evaluate(() => globalThis.__checkoutMounts)

  // the deploy: a changed handler (no markup change)
  edit(pay, 'src/pages/checkout.qx', 'on:click={() => tips++}', 'on:click={() => (tips += 10)}')
  const second = federate(pay)
  expect(second).not.toBe(first)
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect.poll(async () => JSON.stringify((await remotes(page))?.payments), { timeout: 15_000 }).toContain('"switched"')
  expect((await remotes(page)).payments).toEqual({ running: second, newest: second, state: 'switched', reason: null })
  // (account's build did not change: it stays as it was)
  expect((await remotes(page)).account).toMatchObject({ running: accBuild, state: 'running' })
  // the same page, the tips kept, the newer handler
  expect([await page.evaluate(() => globalThis.__mark), await page.locator('.tips').textContent(), await page.evaluate(() => globalThis.__checkoutMounts)]).toEqual([1, '2', mounts + 1])
  await page.locator('.tip button').click()
  await expect(page.locator('.tips')).toHaveText('12')
})

test('a contract change keeps that remote only: the other, deployed in the same round, switches', async ({ page }) => {
  const pay = copy('payments', 'payments-2')
  const acc = copy('account', 'account-2')
  // (payments defines an element: its custom-elements.json is the contract)
  writeFileSync(join(pay, 'src/pages/badge.qx'), "export default function Badge({ label }) { return <b class=\"badge\">{label}</b> }\ndefine('payments-badge', Badge)\n")
  edit(pay, 'src/pages/checkout.qx', "import { ShellEnv", "import './badge.qx'\nimport { ShellEnv")
  const payFirst = federate(pay)
  expect(JSON.parse(readFileSync(join(pay, 'dist/qat.json'), 'utf8')).contract).toMatch(/^[0-9a-f]{12}$/)
  const accFirst = federate(acc)
  const [payURL, accURL] = await Promise.all([serve(pay), serve(acc)])
  const q = `?__qat_override=demo-override&__qat_remote=${encodeURIComponent(`payments=${payURL}/qat.json`)}&__qat_remote=${encodeURIComponent(`account=${accURL}/qat.json`)}`
  await page.goto('/account/' + q)
  await expect(page.locator('.profile .plan')).toHaveText('Plan: Gold')
  await page.evaluate(() => (globalThis.__mark = 1))
  const runs = await page.evaluate(() => globalThis.__planRuns)
  const profile = await page.evaluate(() => (globalThis.__profile = document.querySelector('.profile')) && 1)
  // the round: payments' element gains a prop (its contract), account's profile changes
  edit(pay, 'src/pages/badge.qx', 'function Badge({ label })', 'function Badge({ label, tone })')
  const paySecond = federate(pay)
  edit(acc, 'src/profile.qx', "{user ? user() : 'you'}", "{user ? user() : 'you, a guest'}")
  const accSecond = federate(acc)
  expect([paySecond, accSecond]).not.toEqual([payFirst, accFirst])
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await expect.poll(async () => JSON.stringify(await remotes(page)), { timeout: 15_000 }).toMatch(/"account":\{[^}]*"state":"switched"/)
  expect(await remotes(page)).toEqual({
    payments: { running: payFirst, newest: paySecond, state: 'kept', reason: 'its contract changed (custom-elements.json)' },
    account: { running: accSecond, newest: accSecond, state: 'switched', reason: null },
  })
  // (account's profile re-created in place, its plan the running one's: no new run of its load)
  expect([profile, await page.evaluate(() => globalThis.__mark), await page.evaluate(() => globalThis.__profile !== document.querySelector('.profile')), await page.locator('.profile .plan').textContent(), await page.evaluate(() => globalThis.__planRuns)]).toEqual([1, 1, true, 'Plan: Gold', runs])
  // (payments runs on as it booted)
  await page.locator('header a', { hasText: 'Pay' }).click()
  await expect(page.locator('.checkout h1')).toHaveText('Checkout')
})
