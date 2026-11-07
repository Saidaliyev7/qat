// The benchmark pages render from their data files: benchmark.json (marked "Sample data" while it
// holds placeholders) and agents.json (written by the agent benchmark's report script: "results
// pending" until it exists; with a fixture, the leaderboard, the failures, the categories and the
// ablation). The fixture build goes to dist-fixture/ with QAT_DOCS_DATA=e2e/fixtures.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from '@playwright/test'
import { preview } from '../../../packages/toolchain/src/preview.js'

const site = join(import.meta.dirname, '..')
const ready = (page) => page.waitForFunction(() => document.querySelectorAll('h1').length === 1 && document.querySelectorAll('header.top').length === 1)

test('benchmark: the table from data/benchmark.json, factors against the best, marked sample data', async ({ page }) => {
  const data = JSON.parse(readFileSync(join(site, 'data/benchmark.json'), 'utf8'))
  await page.goto('/benchmark')
  await ready(page)
  if (data.sample) await expect(page.locator('.sample')).toContainText('Sample data.')
  await expect(page.locator('table.bench')).toHaveCount(data.groups.length)
  const first = page.locator('table.bench').first()
  await expect(first.locator('thead th')).toHaveCount(1 + data.frameworks.length)
  await expect(first.locator('tbody tr')).toHaveCount(data.groups[0].rows.length + 1) // + the geometric mean
  await expect(first.locator('tbody tr').first().locator('th')).toContainText(data.groups[0].rows[0].name)
  await expect(first.locator('td.band-best').first()).toContainText('(1.00)')
})

test('agents: "results pending" until data/agents.json has a model', async ({ page }) => {
  const file = join(site, 'data/agents.json')
  const has = existsSync(file) && JSON.parse(readFileSync(file, 'utf8')).models?.length > 0
  await page.goto('/agents')
  await ready(page)
  await expect(page.locator('main')).toContainText('benchmarks/agent-benchmark/METHOD.md')
  if (has) await expect(page.locator('table[aria-labelledby=leaderboard]')).toBeVisible()
  else {
    await expect(page.locator('.pending h2')).toHaveText('Results pending')
    await expect(page.locator('table')).toHaveCount(0)
  }
})

test('agents: with a report (fixture), the leaderboard, failure breakdown, categories and ablation', async ({ page }) => {
  test.setTimeout(90_000)
  const out = 'dist-fixture'
  rmSync(join(site, out), { recursive: true, force: true })
  const qat = join(site, '../../packages/toolchain/bin/qatjs.js')
  const r = spawnSync(process.execPath, [qat, 'compress', site, '--out', out], { env: { ...process.env, QAT_DOCS_DATA: 'e2e/fixtures' }, encoding: 'utf8' })
  expect(r.status, r.stderr).toBe(0)
  const server = await preview({ root: site, out, port: 0, log: null })
  try {
    await page.goto(server.url + '/agents')
    await ready(page)
    await expect(page.locator('.pending')).toHaveCount(0)
    const board = await page.locator('table[aria-labelledby=leaderboard] tbody tr').evaluateAll((trs) => trs.map((tr) => [...tr.children].map((c) => c.textContent.trim())))
    expect(board).toEqual([
      ['1', 'Fixture model Afixture-agent 1.0.0', '75.0%', '50.0%', '+25.0'],
      ['2', 'Fixture model Bfixture-agent 1.0.0', '—', '100.0%', '—'],
    ])
    await expect(page.locator('table[aria-labelledby=failures] thead th')).toHaveText(['Model', 'Framework', 'Passed', 'not-done', 'build', 'runtime', 'behaviour', 'contaminated'])
    await expect(page.locator('table[aria-labelledby=failures] tbody tr').first()).toHaveText(/Fixture model A\s*Qat\s*3\/4\s*0\s*0\s*1\s*0\s*0/)
    await expect(page.locator('table[aria-labelledby=categories] tbody tr')).toHaveCount(2)
    await expect(page.locator('table[aria-labelledby=categories] tbody tr').first()).toHaveText(/crud2 tasks\s*2\/2\s*1\/2\s*—\s*2\/2/)
    await expect(page.locator('table[aria-labelledby=ablation] tbody tr')).toHaveText(['Fixture model A100.0%50.0%+50.0'])
    await expect(page.locator('#ablation + p')).toContainText('on 2 tasks')
  } finally {
    await server.close()
    rmSync(join(site, out), { recursive: true, force: true })
  }
})
