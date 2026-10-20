# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: data-01-todos.spec.js >> todos load, then can be added and deleted
- Location: ../hidden/data-01-todos.spec.js:3:1

# Error details

```
Error: expect(locator).toBeVisible() failed

Locator: getByTestId('loading')
Expected: visible
Timeout: 4000ms
Error: element(s) not found

Call log:
  - Expect "toBeVisible" getByTestId('loading') with timeout 4000ms
  - waiting for getByTestId('loading')

```

```yaml
- main:
  - heading "qat" [level=1]
  - button "Clicked 0 times"
```

# Test source

```ts
  1  | import { expect, test } from './fixture.mjs'
  2  | 
  3  | test('todos load, then can be added and deleted', async ({ page }) => {
  4  |   let posts = 0
  5  |   page.on('request', (r) => r.method() === 'POST' && r.url().endsWith('/api/todos') && posts++)
  6  |   await page.route('**/api/todos', async (route) => (route.request().method() === 'GET' ? (await new Promise((r) => setTimeout(r, 300)), route.continue()) : route.continue()))
  7  |   await page.goto('/')
> 8  |   await expect(page.getByTestId('loading')).toBeVisible()
     |                                             ^ Error: expect(locator).toBeVisible() failed
  9  |   await expect(page.getByTestId('todos').locator('li')).toHaveCount(3)
  10 |   await expect(page.getByTestId('loading')).toHaveCount(0)
  11 |   await expect(page.getByTestId('todo-2')).toHaveClass(/\bdone\b/)
  12 |   await expect(page.getByTestId('todo-1')).not.toHaveClass(/\bdone\b/)
  13 |   await page.getByTestId('add-form').locator('button, [type=submit]').first().click()
  14 |   expect(posts).toBe(0) // (empty: not sent)
  15 |   await page.getByTestId('new-title').fill('Ship it')
  16 |   await page.getByTestId('new-title').press('Enter')
  17 |   await expect(page.getByTestId('todo-4')).toContainText('Ship it')
  18 |   await expect(page.getByTestId('todos').locator('li').last()).toContainText('Ship it')
  19 |   await expect(page.getByTestId('new-title')).toHaveValue('')
  20 |   await page.getByTestId('delete-1').click()
  21 |   await expect(page.getByTestId('todo-1')).toHaveCount(0)
  22 |   await page.reload()
  23 |   await expect(page.getByTestId('todos').locator('li')).toHaveCount(3) // the server has 2, 3, 4
  24 |   await expect(page.getByTestId('todo-1')).toHaveCount(0)
  25 | })
  26 | 
```