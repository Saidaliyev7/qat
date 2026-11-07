// @qatjs/core/sync in Chrome (Phase 12 B1, D312): two people — two browser contexts — on one shared todo
// list, qatjs dev their relay. A todo one adds the other sees; who else is here; one goes offline,
// both add, and on reconnect each list has every todo, in one order; a reload keeps the list.
import { expect, test } from '@playwright/test'

let n = 0
/**
 * Ann's network, for her sockets to the relay: they pass through Playwright, and going offline
 * closes them and refuses new ones until she is back
 */
async function network(page) {
  let up = true
  const open = new Set()
  await page.routeWebSocket(/__qat\/sync/, (ws) => {
    if (!up) return ws.close()
    ws.connectToServer()
    open.add(ws)
  })
  return {
    offline: () => ((up = false), open.forEach((ws) => ws.close()), open.clear()),
    online: () => (up = true),
  }
}
/** two contexts in one fresh room */
async function two(browser) {
  const room = `t${process.pid}-${++n}`
  const ann = await (await browser.newContext()).newPage()
  const bob = await (await browser.newContext()).newPage()
  ann.net = await network(ann)
  await ann.goto(`/?room=${room}&name=Ann`)
  await bob.goto(`/?room=${room}&name=Bob`)
  for (const p of [ann, bob]) await expect(p.locator('.status')).toHaveAttribute('data-status', 'open')
  return { ann, bob, room }
}
const add = async (page, text) => {
  await page.getByLabel('New todo').fill(text)
  await page.getByRole('button', { name: 'Add' }).click()
}
const items = (page) => page.locator('li label').allTextContents().then((t) => t.map((s) => s.trim()))

test('a todo one adds, the other sees; done and removed too', async ({ browser }) => {
  const { ann, bob } = await two(browser)
  await add(ann, 'Milk')
  await expect(bob.locator('li')).toHaveText([/Milk/])
  await bob.locator('li input[type=checkbox]').check()
  await expect(ann.locator('li label')).toHaveClass(/done/)
  await ann.getByLabel('Remove Milk').click()
  await expect(bob.locator('li')).toHaveCount(0)
})

test('presence: each sees who else is in the room', async ({ browser }) => {
  const { ann, bob } = await two(browser)
  await expect(ann.locator('.others')).toHaveText('Bob')
  await expect(bob.locator('.others')).toHaveText('Ann')
  await bob.context().close()
  await expect(ann.locator('.others')).toHaveText('Only you')
})

test('offline: writes queue; on reconnect both lists have every todo, in one order', async ({ browser }) => {
  const { ann, bob, room } = await two(browser)
  await add(ann, 'Shared first')
  await expect(bob.locator('li')).toHaveCount(1)
  // (confirmed to Ann too: nothing of hers pending)
  await expect(ann.locator('.status')).toHaveText('open')
  // (Ann's network goes; her socket with it)
  ann.net.offline()
  await expect(ann.locator('.status')).toHaveAttribute('data-status', 'offline')
  await add(ann, 'Ann offline 1')
  await add(ann, 'Ann offline 2')
  await expect(ann.locator('.status')).toContainText('2 to send')
  await add(bob, 'Bob meanwhile')
  await expect(bob.locator('li')).toHaveCount(2)
  // (back online: her next try reconnects)
  ann.net.online()
  await expect(ann.locator('.status')).toHaveAttribute('data-status', 'open', { timeout: 15_000 })
  await expect(ann.locator('li')).toHaveCount(4)
  await expect(bob.locator('li')).toHaveCount(4)
  expect(await items(ann)).toEqual(await items(bob))
  expect((await items(ann)).sort()).toEqual(['Ann offline 1', 'Ann offline 2', 'Bob meanwhile', 'Shared first'])
  // (a reload keeps it: persist 'local', then the room)
  await bob.reload()
  await expect(bob.locator('li')).toHaveCount(4)
  expect(room).toMatch(/^t/)
})

test('concurrent edits to one todo (one of them offline): both lists end the same', async ({ browser }) => {
  const { ann, bob } = await two(browser)
  await add(ann, 'Paint the door')
  await expect(bob.locator('li')).toHaveCount(1)
  await expect(ann.locator('.status')).toHaveText('open')
  ann.net.offline()
  await expect(ann.locator('.status')).toHaveAttribute('data-status', 'offline')
  // (Ann marks it done; Bob, meanwhile, marks it done and changes his mind)
  await ann.locator('li input[type=checkbox]').check()
  await bob.locator('li input[type=checkbox]').check()
  await bob.locator('li input[type=checkbox]').uncheck()
  ann.net.online()
  await expect(ann.locator('.status')).toHaveAttribute('data-status', 'open', { timeout: 15_000 })
  await expect(ann.locator('.status')).toHaveText('open')
  // (one value wins — the later write — and it is the same on both)
  const state = async (p) => p.locator('li input[type=checkbox]').isChecked()
  await expect.poll(async () => (await state(ann)) === (await state(bob))).toBe(true)
  expect(await items(ann)).toEqual(await items(bob))
})
