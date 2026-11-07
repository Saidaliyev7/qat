// The offline form cases (@qatjs/form/offline on /contact), shared by offline-form.spec.js (no
// service worker: the `online` event replays) and pwa.spec.js (the --pwa worker's Background Sync
// too). The shop has no backend, so the test plays /api/messages; `context.route` also sees the
// requests a service worker makes.
import { expect } from '@playwright/test'

export const TAKEN = 'This message was already sent'

/** the server: records each message in arrival order; a 409 with a message for taken@example.com */
export async function server(context) {
  const got = []
  await context.route('**/api/messages', async (route) => {
    const body = route.request().postDataJSON()
    got.push(body.message)
    if (body.email === 'taken@example.com') return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ message: TAKEN }) })
    await route.fulfill({ status: 201, contentType: 'application/json', body: JSON.stringify({ id: got.length }) })
  })
  return got
}

export async function send(page, email, message) {
  await page.locator('input[name=email]').fill(email)
  await page.locator('textarea[name=message]').fill(message)
  await page.getByRole('button', { name: 'Send' }).click()
}

export async function open(page) {
  await page.goto('/contact')
  await expect(page.locator('h1')).toHaveText('Contact us')
  await expect(page.locator('.hours')).toContainText('Monday to Friday')
}

/** offline → two submissions queued (count 2) → online → replayed in order → onSubmitted for each */
export async function queueAndReplay(page, context, { reload = false } = {}) {
  const got = await server(context)
  await open(page)
  await context.setOffline(true)
  await send(page, 'ann@example.com', 'First')
  await expect(page.locator('.queued')).toHaveText(/^1 queued/)
  await send(page, 'ann@example.com', 'Second')
  await expect(page.locator('.queued')).toHaveText(/^2 queued/)
  if (reload) {
    // (the queue is in IndexedDB: it survives the page)
    await page.reload()
    await expect(page.locator('.queued')).toHaveText(/^2 queued/)
  }
  expect(got).toEqual([])
  await context.setOffline(false)
  await expect(page.locator('.sent li')).toHaveText(['First', 'Second'])
  expect(got).toEqual(['First', 'Second'])
  await expect(page.locator('.queued')).toHaveCount(0)
  await expect(page.locator('.failed li')).toHaveCount(0)
}

/** a replayed submission the server answers with 409: the form shows the server's message, onFailed runs */
export async function conflict(page, context) {
  const got = await server(context)
  await open(page)
  await context.setOffline(true)
  await send(page, 'taken@example.com', 'Hello')
  await expect(page.locator('.queued')).toHaveText(/^1 queued/)
  await context.setOffline(false)
  await expect(page.locator('.conflict')).toHaveText(TAKEN)
  await expect(page.locator('.failed li')).toHaveText([`Hello: 409 ${TAKEN}`])
  await expect(page.locator('.sent li')).toHaveCount(0)
  await expect(page.locator('.queued')).toHaveCount(0)
  expect(got).toEqual(['Hello'])
  // online, the same form sends at once (nothing queued)
  await send(page, 'ann@example.com', 'Now')
  await expect(page.locator('.sent li')).toHaveText(['Now'])
  await expect(page.locator('.conflict')).toHaveCount(0)
}
