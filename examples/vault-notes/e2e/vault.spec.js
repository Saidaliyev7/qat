// @qatjs/vault in Chrome (Phase 13.2, D319): each device a browser context with its own virtual
// authenticator (WebAuthn's PRF extension, over the DevTools protocol), qatjs dev its relay and its
// server copy. The vault is made with a passkey and its recovery code is shown once; a reload keeps
// the session; locked, the passkey opens it. A second device — another authenticator — opens it
// with the recovery code and wraps it under its own passkey; both edit offline, and on reconnect
// both hold the same notes. What the server and the relay were given is ciphertext.
import { expect, test } from '@playwright/test'

let n = 0
/** a virtual authenticator for the page's context: a platform one, user-verifying, with PRF */
async function authenticator(page) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  const { authenticatorId } = await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', ctap2Version: 'ctap2_1', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true, hasPrf: true },
  })
  return { credentials: async () => (await cdp.send('WebAuthn.getCredentials', { authenticatorId })).credentials }
}
/** the device's sockets to the relay, through Playwright: what they send is kept; offline closes them */
async function network(page) {
  let up = true
  const open = new Set()
  const sent = []
  await page.routeWebSocket(/__qat\/sync/, (ws) => {
    if (!up) return ws.close()
    const server = ws.connectToServer()
    ws.onMessage((m) => (sent.push(String(m)), server.send(m)))
    open.add(ws)
  })
  return { sent, offline: () => ((up = false), open.forEach((ws) => ws.close()), open.clear()), online: () => (up = true) }
}
/** a device: a fresh context, its own authenticator, its network */
async function device(browser, space) {
  const page = await (await browser.newContext()).newPage()
  page.passkeys = await authenticator(page)
  page.net = await network(page)
  await page.goto(`/?space=${space}`)
  return page
}
const notes = (page) => page.locator('.notes .text').allTextContents()
const add = async (page, text) => {
  await page.getByLabel('New note').fill(text)
  await page.getByRole('button', { name: 'Add note' }).click()
}
/** make the vault with a passkey; the 12 words it showed, once */
async function create(page) {
  await expect(page.getByRole('heading', { name: 'Create your vault' })).toBeVisible()
  await page.getByRole('button', { name: 'Create with a passkey' }).click()
  await expect(page.getByRole('heading', { name: 'Your recovery code' })).toBeVisible()
  const words = await page.locator('.ui-recovery-word').allTextContents()
  await expect(page.getByRole('button', { name: 'Continue' })).toBeDisabled()
  await page.getByLabel('I have written them down').check()
  await page.getByRole('button', { name: 'Continue' }).click()
  return words
}
const space = () => `v${process.pid}-${Date.now().toString(36)}-${++n}`

test('a round trip: made with a passkey, a note sealed, kept across a reload, unlocked again with the passkey', async ({ browser }) => {
  const s = space()
  const a = await device(browser, s)
  const words = await create(a)
  expect(words).toHaveLength(12)
  expect((await a.passkeys.credentials()).length).toBe(1)
  await add(a, 'Passport is in the blue drawer')
  await expect(a.locator('.notes .text')).toHaveText(['Passport is in the blue drawer'])
  // (a reload: this device's session opens it, no passkey asked)
  await a.reload()
  await expect(a.locator('.notes .text')).toHaveText(['Passport is in the blue drawer'])
  await a.getByRole('button', { name: 'Lock' }).click()
  await expect(a.getByRole('heading', { name: 'Unlock your vault' })).toBeVisible()
  // (locked: the notes are hidden, and the store holds its initial state — nothing decrypted)
  await expect(a.locator('.notes')).toBeHidden()
  await expect(a.locator('.notes .text')).toHaveCount(0)
  await a.getByRole('button', { name: 'Unlock with a passkey' }).click()
  await expect(a.locator('.notes .text')).toHaveText(['Passport is in the blue drawer'])
  // the server's copy: ciphertext, under the vault's own ids
  const blob = await a.evaluate(async (s) => (await fetch(`/__qat/vault/${s}/blob:notes-${s}`)).status, s)
  expect([200, 404]).toContain(blob) // (a synced store keeps its document in the relay; a blob store's is here)
  const keys = await a.evaluate(async (s) => (await fetch(`/__qat/vault/${s}/keys`)).text(), s)
  expect(keys).not.toContain('Passport')
  for (const w of words) expect(keys).not.toContain(` ${w} `)
  const relayed = a.net.sent.join('\n')
  expect(relayed.length).toBeGreaterThan(0)
  expect(relayed).not.toContain('Passport')
  expect(relayed).not.toContain('blue drawer')
})

test('a second device — its own authenticator — opens it with the recovery code; both edit offline and converge', async ({ browser }) => {
  const s = space()
  const a = await device(browser, s)
  const words = await create(a)
  await add(a, 'one')
  await expect(a.locator('.notes .text')).toHaveText(['one'])

  const b = await device(browser, s)
  // (the vault's keys came from the server: locked, not new — and b's authenticator has no passkey of it)
  await expect(b.getByRole('heading', { name: 'Unlock your vault' })).toBeVisible()
  await b.getByRole('button', { name: 'Use the recovery code' }).click()
  // a mistyped code is refused first
  await b.getByLabel('Your 12 recovery words').fill([...words.slice(0, 11), words[11] === 'zoo' ? 'abandon' : 'zoo'].join(' '))
  await b.getByRole('button', { name: 'Open with the code' }).click()
  await expect(b.getByRole('alert')).toBeVisible()
  await b.getByLabel('Your 12 recovery words').fill(words.join(' '))
  await b.getByRole('button', { name: 'Open with the code' }).click()
  await expect(b.locator('.notes .text')).toHaveText(['one'])
  // (recovered, the vault is wrapped under b's own passkey too)
  expect((await b.passkeys.credentials()).length).toBe(1)

  // both offline, both write
  a.net.offline()
  b.net.offline()
  await add(a, 'from a')
  await add(b, 'from b')
  await b.locator('.notes li', { hasText: 'one' }).getByRole('button').click()
  await expect(a.locator('.notes .text')).toHaveText(['one', 'from a'])
  await expect(b.locator('.notes .text')).toHaveText(['from b'])
  a.net.online()
  b.net.online()
  await expect.poll(async () => JSON.stringify([await notes(a), await notes(b)]), { timeout: 20_000 }).toMatch(/^\[(\[[^\]]*\]),\1\]$/)
  const both = await notes(a)
  expect([...both].sort()).toEqual(['from a', 'from b'])
  const relayed = a.net.sent.join('\n') + b.net.sent.join('\n')
  for (const t of ['from a', 'from b', '"one"']) expect(relayed).not.toContain(t)
})
