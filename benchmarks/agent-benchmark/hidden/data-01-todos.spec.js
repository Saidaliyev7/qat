import { expect, test } from './fixture.mjs'

test('todos load, then can be added and deleted', async ({ page }) => {
  let posts = 0
  page.on('request', (r) => r.method() === 'POST' && r.url().endsWith('/api/todos') && posts++)
  await page.route('**/api/todos', async (route) => (route.request().method() === 'GET' ? (await new Promise((r) => setTimeout(r, 300)), route.continue()) : route.continue()))
  await page.goto('/')
  await expect(page.getByTestId('loading')).toBeVisible()
  await expect(page.getByTestId('todos').locator('li')).toHaveCount(3)
  await expect(page.getByTestId('loading')).toHaveCount(0)
  await expect(page.getByTestId('todo-2')).toHaveClass(/\bdone\b/)
  await expect(page.getByTestId('todo-1')).not.toHaveClass(/\bdone\b/)
  await page.getByTestId('add-form').locator('button, [type=submit]').first().click()
  expect(posts).toBe(0) // (empty: not sent)
  await page.getByTestId('new-title').fill('Ship it')
  await page.getByTestId('new-title').press('Enter')
  await expect(page.getByTestId('todo-4')).toContainText('Ship it')
  await expect(page.getByTestId('todos').locator('li').last()).toContainText('Ship it')
  await expect(page.getByTestId('new-title')).toHaveValue('')
  await page.getByTestId('delete-1').click()
  await expect(page.getByTestId('todo-1')).toHaveCount(0)
  await page.reload()
  await expect(page.getByTestId('todos').locator('li')).toHaveCount(3) // the server has 2, 3, 4
  await expect(page.getByTestId('todo-1')).toHaveCount(0)
})
