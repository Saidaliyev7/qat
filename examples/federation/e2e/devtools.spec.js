// The devtools' Federation tab (Phase 8 B5, playwright.devtools.config.js): the shell in `qatjs dev
// --devtools` and its built remotes — each remote, the versions it shares, the import map's scopes,
// and which shell routes import each remote's exposes (the program graph's edges).
import { expect, test } from '@playwright/test'

test.skip(!process.env.QAT_DEVTOOLS_FED, 'run with playwright.devtools.config.js')

test('Federation: remotes, versions, scopes, and what the shell imports from each', async ({ page }) => {
  await page.goto('/')
  await expect(page.locator('header')).toBeVisible()
  const panel = page.locator('qat-devtools [data-qat-devtools]')
  await panel.locator('[data-tab="federation"]').click()
  const main = panel.locator('main[data-ready="federation"]')
  await expect(main).toBeVisible()
  const remotes = main.locator('[data-table="remotes"]')
  for (const name of ['payments', 'account', 'widgets', 'ngwidgets', 'vuewidgets', 'vuedates', 'ngorders']) await expect(remotes.locator(`tr[data-row="${name}"]`)).toContainText('built')
  await expect(remotes.locator('tr[data-row="payments"]')).toContainText(/@qatjs\/core@\d+\.\d+\.\d+/) // (the package is @qatjs/core since the rename, 14 D: this said qat@ and the suite was not run, D351)
  await expect(remotes.locator('tr[data-row="widgets"]')).toContainText('react')
  // (a Vue remote qat builds: its Vue shared, B3)
  await expect(remotes.locator('tr[data-row="vuewidgets"]')).toContainText('vue@3.5.44')
  await expect(remotes.locator('tr[data-row="payments"]')).toContainText('./routes')
  // from the graph: the shell's route nodes that import each remote's expose
  const pay = main.locator('[data-remote="payments"] [data-table="used-by"]')
  await expect(pay.locator('tr[data-row="src/routes.js#/pay/**"]')).toContainText('./routes')
  await expect(pay.locator('tr[data-row="src/routes.js#/ssr/pay/**"]')).toBeVisible()
  const account = main.locator('[data-remote="account"] [data-table="used-by"]')
  await expect(account.locator('tr[data-row="src/routes.js#/account/**"]')).toBeVisible()
  // the import map: what the boot mapped for each remote, by the agent (the scopes are its own)
  const fed = await page.evaluate(() => globalThis.__qat_devtools_agent.call('federation'))
  expect(fed.remotes.map((r) => r.name).sort()).toEqual(['account', 'ngorders', 'ngwidgets', 'payments', 'vuedates', 'vuewidgets', 'widgets'])
  const scoped = Object.keys(fed.scopes)
  for (const s of scoped) await expect(main.getByText(`scope ${s}`).first()).toBeVisible()
})
