// The stock count is live (Phase 12 B2, D313): qatjs dev and qatjs preview serve the shop's hub
// (server/live.js) at /__qat/live; the count lives in SQLite. Another process writes the warehouse
// database — the page is pushed the new count, and only that node changes. Server-rendered
// (QAT_MODE=server), the first HTML already has the count: the server render read it in process.
import { expect, test } from '@playwright/test'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'

test.skip(!['dev', 'preview'].includes(process.env.QAT_SERVER ?? '') && !process.env.QAT_MODE, 'qatjs dev and qatjs preview serve the live hub')

/** the warehouse's database, as server/live.js makes it (it opens it at the first live request) */
const warehouse = () => {
  const db = new DatabaseSync(join(import.meta.dirname, '../node_modules/.qat/stock.db'))
  db.exec('create table if not exists stock (id text primary key, n integer not null)')
  db.exec("insert or ignore into stock values ('1', 12), ('2', 4), ('3', 7), ('4', 2), ('5', 30)")
  return db
}

test('another process changes the stock: the page shows it, nothing else re-rendered', async ({ page }) => {
  const db = warehouse()
  db.prepare("update stock set n = 30 where id = '5'").run()
  await page.goto('/products/5')
  await expect(page.locator('.stock')).toHaveText('30 in stock')
  await page.evaluate(() => ((globalThis.__h1 = document.querySelector('h1')), (globalThis.__stock = document.querySelector('.stock'))))
  db.prepare("update stock set n = 29 where id = '5'").run()
  await expect(page.locator('.stock')).toHaveText('29 in stock')
  expect(await page.evaluate(() => [globalThis.__h1 === document.querySelector('h1'), globalThis.__stock === document.querySelector('.stock')])).toEqual([true, true])
  db.close()
})

test('server-rendered: the server read the count in process and streamed it with the page; then it is live', async ({ page, request }) => {
  test.skip(process.env.QAT_MODE !== 'server', 'a server-rendered build')
  const db = warehouse()
  db.prepare("update stock set n = 17 where id = '3'").run()
  // (the load's value in the page's stream: a data chunk, which resume fills in)
  expect(await (await request.get('/products/3')).text()).toMatch(/<script type="qat\/data" for="\d+" id="qat-d\d+">\[17\]<\/script>/)
  await page.goto('/products/3')
  await expect(page.locator('.stock')).toHaveText('17 in stock')
  db.prepare("update stock set n = 16 where id = '3'").run()
  await expect(page.locator('.stock')).toHaveText('16 in stock')
  db.close()
})
