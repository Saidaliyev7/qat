import { expect, test } from './fixture.mjs'

test('toggle with PATCH, clear completed with one DELETE each; the server keeps it', async ({ page }) => {
  const patches = []
  const deletes = []
  page.on('requestfinished', (r) => { // answered by the server
    const m = /\/api\/todos\/(\d+)$/.exec(r.url())
    if (m && r.method() === 'PATCH') patches.push([Number(m[1]), r.postDataJSON()])
    if (m && r.method() === 'DELETE') deletes.push(Number(m[1]))
  })
  await page.route('**/api/todos', async (route) => (route.request().method() === 'GET' ? (await new Promise((r) => setTimeout(r, 300)), route.continue()) : route.continue()))
  await page.goto('/')
  await expect(page.getByTestId('loading')).toBeVisible()
  const items = page.getByTestId('todos').locator('li')
  await expect(items).toHaveCount(3)
  await expect(page.getByTestId('loading')).toHaveCount(0)
  await expect(page.getByTestId('toggle-2')).toBeChecked()
  await expect(page.getByTestId('toggle-1')).not.toBeChecked()
  await expect(page.getByTestId('remaining')).toHaveText('2')
  await expect(page.getByTestId('clear-done')).toBeEnabled()

  await page.getByTestId('toggle-2').uncheck()
  await expect(page.getByTestId('remaining')).toHaveText('3')
  await expect(page.getByTestId('clear-done')).toBeDisabled()
  await expect.poll(() => patches).toContainEqual([2, { done: false }])
  await page.getByTestId('toggle-1').check()
  await page.getByTestId('toggle-3').check()
  await expect(page.getByTestId('remaining')).toHaveText('1')
  await expect.poll(() => patches.length).toBe(3)
  expect(patches).toContainEqual([1, { done: true }])
  expect(patches).toContainEqual([3, { done: true }])

  await page.reload()
  await expect(page.getByTestId('toggle-3')).toBeChecked() // the server has the change
  await expect(page.getByTestId('toggle-2')).not.toBeChecked()
  await expect(page.getByTestId('toggle-1')).toBeChecked()

  await page.getByTestId('clear-done').click()
  await expect(items).toHaveCount(1)
  await expect(page.getByTestId('todo-2')).toBeVisible()
  await expect.poll(() => [...deletes].sort()).toEqual([1, 3])
  await expect(page.getByTestId('clear-done')).toBeDisabled()
  await expect(page.getByTestId('remaining')).toHaveText('1')

  await page.reload()
  await expect(items).toHaveCount(1)
  await expect(page.getByTestId('todo-2')).toContainText('Walk the dog')
})
