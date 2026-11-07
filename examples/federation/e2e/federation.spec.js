// Federation (main spec §8, fix prompt B7), on the built apps: a Qat shell, two Qat remotes that
// expose route tables, and a React remote through @qatjs/bridge-react.
import { readFileSync } from 'node:fs'
import { expect, test } from '@playwright/test'
import { origin, port } from '../ports.js'

// (the account remote declares the workspace's qat, whatever version it is at)
const workspaceQat = JSON.parse(readFileSync(new URL('../../../packages/qat/package.json', import.meta.url), 'utf8')).version

/** serve a remote's qat.json with its shared qat declared at another version */
async function qatVersion(page, remote, version) {
  await page.route(`${origin(remote)}/qat.json`, async (route) => {
    const m = await (await route.fetch()).json()
    m.shared['@qatjs/core'].version = version
    await route.fulfill({ json: m })
  })
}
/** the shell's own shared qat version, in its inline boot */
async function shellVersion(page, version) {
  await page.route((url) => url.port === String(port.shell) && !url.pathname.includes('.'), async (route) => {
    const html = await (await route.fetch()).text()
    await route.fulfill({ body: html.replace(/("@qatjs\/core":\{"version":)"[^"]*"/, `$1"${version}"`), contentType: 'text/html' })
  })
}
const qatLoads = (page) => page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name).filter((n) => /\/assets\/shared\/qatjs-core-[\w-]{8}\.js$/.test(n)))

// (the shell's copy, whatever version a remote claims: a remote no longer supplies the runtime every
// module imports — the shell's guard pins it, 14 D, H2)
test('singleton merge: qat@1.2 and qat@1.5 remotes (shell 1.3) → the shell’s copy, loaded once; a shell signal is reactive in both', async ({ page }) => {
  await shellVersion(page, '1.3.0')
  await qatVersion(page, 'payments', '1.2.0')
  await qatVersion(page, 'account', '1.5.0')
  await page.goto('/pay')
  await expect(page.locator('.payer')).toHaveText('Paying as Ada')
  const map = await page.evaluate(() => JSON.parse([...document.querySelectorAll('script[type=importmap]')].at(-1).textContent))
  // (the core by its import-map key, #q: D324)
  expect(map.imports['#q']).toMatch(new RegExp(`^${origin('shell')}/assets/shared/qatjs-core-[\\w-]{8}\\.js$`))
  expect(map.scopes).toEqual({})
  await page.locator('header a', { hasText: 'Account' }).click()
  await expect(page.locator('.profile .name')).toHaveText('Profile of Ada')
  await page.locator('.switch').click()
  await expect(page.locator('.profile .name')).toHaveText('Profile of Grace')
  await expect(page.locator('.who')).toHaveText('Signed in as Grace')
  expect(await qatLoads(page)).toEqual([map.imports['#q']]) // one runtime for the shell and both remotes
})

test('major mismatch: a remote on qat@2 → QatFederationError naming each app and version; the app does not start', async ({ page }) => {
  await shellVersion(page, '1.4.0')
  await qatVersion(page, 'payments', '2.0.0')
  const errors = []
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await page.goto('/')
  const message = page.locator('[data-qat-federation-error]')
  await expect(message).toHaveText(`qat federation: @qatjs/core must have one major version, found shop @qatjs/core@1.4.0, payments @qatjs/core@2.0.0, account @qatjs/core@${workspaceQat}. The app was not started.`)
  await expect(page.locator('#app')).toBeEmpty()
  expect(await qatLoads(page)).toEqual([])
  expect(errors.join('\n')).toContain('QatFederationError')
})

test('core trimming: the shell core is the union of every party units; a remote using a unit it trimmed is a QatFederationError naming the unit', async ({ page }) => {
  // the shell's own build: its shared qat lists what it left out (no party uses `transition:`)
  const core = JSON.parse(readFileSync(new URL('../shell/dist/core.json', import.meta.url), 'utf8'))
  expect(core.removed).toContain('transition')
  const payments = JSON.parse(readFileSync(new URL('../payments/dist/qat.json', import.meta.url), 'utf8'))
  for (const u of payments.uses) expect(core.removed).not.toContain(u.split(':')[0]) // (built with payments' uses)
  // payments, redeployed with a `transition:` the shell's core does not have
  await page.route(`${origin('payments')}/qat.json`, async (route) => {
    const m = await (await route.fetch()).json()
    m.uses = [...m.uses, 'transition']
    await route.fulfill({ json: m })
  })
  const errors = []
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  await page.goto('/')
  await expect(page.locator('[data-qat-federation-error]')).toContainText("qat federation: remote payments uses transition, which the shell's core leaves out")
  await expect(page.locator('#app')).toBeEmpty()
  expect(errors.join('\n')).toContain('QatFederationError')
})

test('core trimming: a delegated event type missing from the shell table is refused too; a remote within the union boots', async ({ page }) => {
  await page.route(`${origin('payments')}/qat.json`, async (route) => {
    const m = await (await route.fetch()).json()
    m.uses = [...m.uses, 'events.delegated:pointerdown']
    await route.fulfill({ json: m })
  })
  await page.goto('/')
  await expect(page.locator('[data-qat-federation-error]')).toContainText('remote payments uses events.delegated:pointerdown')
  await page.unroute(`${origin('payments')}/qat.json`)
  await page.goto('/pay')
  await expect(page.locator('.payer')).toHaveText('Paying as Ada')
  await expect(page.locator('[data-qat-federation-error]')).toHaveCount(0)
})

test('React remote isolation: its own React copy behind a Custom Element; props in, events out', async ({ page }) => {
  await page.goto('/')
  const rating = page.locator('widgets-rating')
  await expect(rating.locator('button')).toHaveCount(5)
  await expect(rating.locator('.rating')).toHaveAttribute('data-react', '19.2.0')
  await expect(rating.locator('button.on')).toHaveCount(2) // value={stars} as a property (a number)
  await rating.locator('button').nth(3).click() // onRate(4) → CustomEvent('rate', { detail: 4 })
  await expect(page.locator('.stars')).toHaveText('Rated 4 of 5')
  await expect(rating.locator('button.on')).toHaveCount(4)
  // the shell has no React: nothing named react in its import map, no React global, no React file from the shell
  const map = await page.evaluate(() => JSON.parse([...document.querySelectorAll('script[type=importmap]')].at(-1).textContent))
  expect(Object.keys(map.imports).filter((k) => /^(react|react-dom)(\/|$)/.test(k))).toEqual([])
  expect(await page.evaluate(() => typeof globalThis.React)).toBe('undefined')
  const files = await page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name))
  expect(files.filter((f) => f.startsWith(`${origin('widgets')}/`))).toEqual([expect.stringMatching(/\/qat\.json$/), expect.stringMatching(/\/assets\/Rating-[\w-]{8}\.js$/)])
})

test('a shell signal is reactive inside the Qat remote (no re-mount); the remote’s routes and loads work below the prefix', async ({ page }) => {
  await page.goto('/')
  await page.locator('header a', { hasText: 'Pay' }).click()
  await expect(page.locator('.payer')).toHaveText('Paying as Ada')
  const before = await page.evaluate(() => ((globalThis.__el = document.querySelector('.checkout')), globalThis.__checkoutMounts))
  await page.locator('.switch').click()
  await expect(page.locator('.payer')).toHaveText('Paying as Grace')
  expect(await page.evaluate(() => [globalThis.__el === document.querySelector('.checkout'), globalThis.__checkoutMounts])).toEqual([true, before])
  await expect(page.locator('.payer')).toHaveCSS('font-weight', '700') // the remote's scoped CSS, loaded from its origin
  await page.getByText('See receipt 7').click()
  await expect(page.locator('.receipt h1')).toHaveText('Receipt 7')
  await expect(page).toHaveURL('/pay/7')
})

test('env isolation: a remote reads only what the shell passes (ShellEnv) plus its own; neither build holds the other’s values', async ({ page, request }) => {
  await page.goto('/pay')
  await expect(page.locator('.checkout .api')).toHaveText('https://api.shop.example') // the shell's, passed with env: [...]
  await expect(page.locator('.checkout .key')).toHaveText('pk_test_payments_51') // the remote's own .env
  await expect(page.locator('footer.build')).toHaveText('shell-build-7f3a') // the shell's own
  // what the remote was given is exactly the passed names
  expect(await page.evaluate(() => globalThis.__qat_shell_env)).toEqual({ PUBLIC_API_URL: 'https://api.shop.example' })
  // qat.json records what the remote expects
  expect((await (await request.get(`${origin('payments')}/qat.json`)).json()).env).toEqual(['PUBLIC_API_URL'])
  // no value crosses a build: every script the page loaded, by origin
  const scripts = await page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name).filter((n) => n.endsWith('.js')))
  const text = async (origin) => (await Promise.all(scripts.filter((s) => s.startsWith(origin)).map(async (s) => (await request.get(s)).text()))).join('\n')
  const remote = await text(origin('payments'))
  const shell = (await text(origin('shell'))) + (await (await request.get('/')).text())
  expect(remote).toContain('pk_test_payments_51')
  expect(remote).not.toContain('shell-build-7f3a')
  expect(remote).not.toContain('api.shop.example')
  expect(shell).toContain('shell-build-7f3a')
  expect(shell).not.toContain('pk_test_payments_51')
})
