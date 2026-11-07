// The orders' statuses are live (Phase 12 B2, D313): qatjs preview serves the admin's hub
// (server/live.js); each status, as the backend holds it, lives in SQLite. Another session writes
// one — the open orders page shows it in its row, the row itself untouched.
import { expect, test } from '@playwright/test'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'

/** the backend's database, as server/live.js makes it */
const backend = () => {
  const db = new DatabaseSync(join(import.meta.dirname, '../node_modules/.qat/orders.db'))
  db.exec('create table if not exists status (id text primary key, status text not null)')
  return db
}
const row = (page, id) => page.locator('tbody tr').filter({ hasText: id }).first()

test('another session changes an order’s status: the open page shows it in place', async ({ page }) => {
  const db = backend()
  db.prepare("insert or replace into status values ('10479', 'New')").run()
  await page.goto('/orders')
  await expect(row(page, '10479')).toContainText('New')
  await page.evaluate(() => (globalThis.__row = [...document.querySelectorAll('tr')].find((tr) => tr.textContent.includes('10479'))))
  // (give the page its session first)
  await page.waitForTimeout(300)
  db.prepare("update status set status = 'On the way' where id = '10479'").run()
  await expect(row(page, '10479')).toContainText('On the way')
  expect(await page.evaluate(() => globalThis.__row === [...document.querySelectorAll('tr')].find((tr) => tr.textContent.includes('10479')))).toBe(true)
  db.prepare("update status set status = 'New' where id = '10479'").run()
  await expect(row(page, '10479')).toContainText('New')
  db.close()
})
