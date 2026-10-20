import { expect, test } from './fixture.mjs'

const active = /\bactive\b/

test('carousel: prev/next wrap, dots, keys, autoplay that restarts and pauses', async ({ page }) => {
  await page.clock.install()
  await page.goto('/')
  const shows = async (n) => {
    await expect(page.getByTestId(`slide-${n}`)).toBeVisible()
    await expect(page.getByTestId(`slide-${n}`)).toHaveClass(active)
    for (let i = 1; i <= 4; i++) if (i !== n) await expect(page.getByTestId(`slide-${i}`)).toBeHidden()
    await expect(page.getByTestId('counter')).toHaveText(`${n} / 4`)
    await expect(page.getByTestId(`dot-${n}`)).toHaveClass(active)
    await expect(page.getByTestId(`dot-${n}`)).toHaveAttribute('aria-current', 'true')
  }
  await shows(1)
  await expect(page.getByTestId('slide-1')).toContainText('Mountains')
  // from here on, time only moves when the test says so
  await page.clock.pauseAt((await page.evaluate(() => Date.now())) + 10)

  await page.getByTestId('next').click()
  await shows(2)
  await expect(page.getByTestId('dot-1')).not.toHaveAttribute('aria-current', /./)
  await page.getByTestId('prev').click()
  await page.getByTestId('prev').click()
  await shows(4) // wraps
  await page.getByTestId('next').click()
  await shows(1) // wraps
  await page.getByTestId('dot-3').click()
  await shows(3)
  await expect(page.getByTestId('slide-3')).toContainText('Desert')

  // autoplay: 5 s after the last move
  await page.clock.runFor(4500)
  await shows(3)
  await page.clock.runFor(1000)
  await shows(4)
  await page.clock.runFor(4000)
  await shows(4)
  await page.clock.runFor(1500)
  await shows(1)
  // a move by hand restarts the wait
  await page.clock.runFor(3000)
  await page.getByTestId('next').click()
  await shows(2)
  await page.clock.runFor(3000)
  await shows(2)
  await page.clock.runFor(2500)
  await shows(3)

  // keys on the focused carousel
  await page.getByTestId('carousel').focus()
  await page.keyboard.press('ArrowRight')
  await shows(4)
  await page.keyboard.press('ArrowRight')
  await shows(1)
  await page.keyboard.press('ArrowLeft')
  await shows(4)

  // pause / play
  const toggle = page.getByTestId('toggle')
  await expect(toggle).toHaveText('Pause')
  await expect(toggle).toHaveAttribute('aria-pressed', 'false')
  await toggle.click()
  await expect(toggle).toHaveText('Play')
  await expect(toggle).toHaveAttribute('aria-pressed', 'true')
  await page.clock.runFor(20000)
  await shows(4)
  await page.getByTestId('next').click() // moving by hand while paused does not restart it
  await shows(1)
  await page.clock.runFor(20000)
  await shows(1)
  await toggle.click()
  await expect(toggle).toHaveText('Pause')
  await page.clock.runFor(4000)
  await shows(1)
  await page.clock.runFor(1500)
  await shows(2)
})
