// "Try this change" (Phase 12 B3, D314): two orders picked, moved to the courier in a scenario —
// the table and the side sheet show them moved, <Compare> the count on the way now and with it, the
// diff each field; Commit makes them the page's (its order and a refusal: the unit tests). Discard
// puts the page back. And a second session, live (B2), moves one of the two
// meanwhile: Commit stops with QX-SCENARIO-CONFLICT, naming that order's status, and commits nothing.
import { expect, test } from '@playwright/test'
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'

const rows = (page) => page.locator('tbody tr')
const row = (page, id) => rows(page).filter({ hasText: id }).first()
/** the backend's statuses as the page starts: what data.js says, for the two orders */
const backend = () => {
  const db = new DatabaseSync(join(import.meta.dirname, '../node_modules/.qat/orders.db'))
  db.exec('create table if not exists status (id text primary key, status text not null)')
  db.prepare("insert or replace into status values ('10479', 'New'), ('10480', 'Failed')").run()
  return db
}
async function tryMove(page) {
  await page.goto('/orders')
  await page.getByRole('checkbox', { name: /10479/ }).check()
  await page.getByRole('checkbox', { name: /10480/ }).check()
  await page.getByRole('button', { name: 'Try: move to courier' }).click()
  await expect(page.getByRole('region', { name: 'Scenario' })).toContainText('Trying: Move to courier')
}

test('try, compare, commit: the branch shown, then committed as the page’s', async ({ page }) => {
  backend().close()
  await tryMove(page)
  const trial = page.getByRole('region', { name: 'Scenario' })
  await expect(trial.locator('[data-side=main] .kpi')).toHaveText('Now: 2 on the way')
  await expect(trial.locator('[data-side=scenario] .kpi')).toHaveText('With it: 4 on the way')
  await expect(trial.locator('.changes li')).toHaveText(['orders[10479].status: New → On the way', 'orders[10480].status: Failed → On the way'])
  await expect(row(page, '10479')).toContainText('On the way')
  // (the side sheet shows the branch too)
  await page.getByRole('button', { name: 'Open order 10479' }).click()
  await expect(page.getByRole('dialog')).toContainText('On the way')
  await page.keyboard.press('Escape')
  await trial.getByRole('button', { name: 'Commit' }).click()
  await expect(page.getByText('2 orders moved to the courier.')).toBeVisible()
  await expect(trial).toHaveCount(0)
  await expect(row(page, '10480')).toContainText('On the way')
})

test('discard: the page as it was', async ({ page }) => {
  backend().close()
  await tryMove(page)
  await expect(row(page, '10479')).toContainText('On the way')
  await page.getByRole('region', { name: 'Scenario' }).getByRole('button', { name: 'Discard' }).click()
  await expect(row(page, '10479')).toContainText('New')
  await expect(row(page, '10480')).toContainText('Failed')
})

test('a second session moves one of them meanwhile: QX-SCENARIO-CONFLICT, nothing committed, the branch kept', async ({ page }) => {
  const db = backend()
  await tryMove(page)
  await page.waitForTimeout(300)
  // (another admin, live: 10479 already handed to the courier)
  db.prepare("update status set status = 'On the way' where id = '10479'").run()
  const trial = page.getByRole('region', { name: 'Scenario' })
  // (the page's own count has the second session's change; the scenario's side is as it was)
  await expect(trial.locator('[data-side=main] .kpi')).toHaveText('Now: 3 on the way')
  await expect(trial.locator('[data-side=scenario] .kpi')).toHaveText('With it: 4 on the way')
  await trial.getByRole('button', { name: 'Commit' }).click()
  await expect(trial.getByRole('alert')).toHaveText('Changed meanwhile: orders[10479].status')
  // (nothing committed: 10480 is still Failed for the page; the branch still shows the move)
  await trial.getByRole('button', { name: 'Discard' }).click()
  await expect(row(page, '10480')).toContainText('Failed')
  await expect(row(page, '10479')).toContainText('On the way')
  db.prepare("update status set status = 'New' where id = '10479'").run()
  db.close()
})
