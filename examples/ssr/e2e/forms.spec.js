// Progressive forms in Chrome (additions §6.2.0): the permit form works with JavaScript disabled
// (the browser posts it, the server validates with the same schema and re-renders with the errors,
// or runs the form's handler and redirects), and with JavaScript the same markup is the reactive
// form. One validation table for both sides: Chrome's constraint validation (what the reactive form
// reads) and the server's (packages/server/test/form.test.ts runs the same rows there).
import { expect, test } from '@playwright/test'
import { CASES } from '../../../packages/server/test/form-validity.cases.js'

const errors = (page) =>
  page.locator('p.error').evaluateAll((ps) => Object.fromEntries(ps.map((p) => [p.dataset.for, p.textContent])))

async function fillValid(page) {
  await page.getByLabel('Full name').fill('Ada Lovelace')
  await page.getByLabel('Email').fill('ada@example.org')
  await page.getByLabel('Age').fill('36')
  await page.getByLabel('Permit').selectOption('market')
  await page.getByLabel('The details are correct').check()
}

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false })

  test('an invalid submit: the server answers with the page, its errors and what was typed', async ({ page }) => {
    await page.goto('/apply')
    // (no page script ran: not even the inline event queue)
    expect(await page.evaluate(() => typeof self.__qatq)).toBe('undefined')
    await page.getByLabel('Full name').fill('A')
    await page.getByLabel('Email').fill('ada.example.org')
    await page.getByLabel('Age').fill('16')
    await page.getByLabel('Previous reference (optional)').fill('ab12')
    const [res] = await Promise.all([page.waitForResponse((r) => r.request().method() === 'POST'), page.getByRole('button', { name: 'Apply' }).click()])
    expect(res.status()).toBe(422)
    await expect(page.locator('p.error')).toHaveCount(6)
    expect(await errors(page)).toEqual({
      name: 'Your name needs at least 2 letters',
      email: 'Enter an email address like name@example.org',
      age: 'You must be 18 or over to apply',
      permit: 'Choose a permit',
      reference: 'A reference is 2 capital letters and 4 digits, like AB1234',
      consent: 'Confirm that the details are correct',
    })
    await expect(page.getByLabel('Full name')).toHaveValue('A')
    await expect(page.getByLabel('Age')).toHaveValue('16')
    await expect(page.getByLabel('Email')).toHaveAttribute('aria-invalid', 'true')
    // fixed and sent again: the same endpoint
    await page.getByLabel('Full name').fill('Ada Lovelace')
    await page.getByLabel('Email').fill('ada@example.org')
    await page.getByLabel('Age').fill('36')
    await page.getByLabel('Previous reference (optional)').fill('AB1234')
    await page.getByLabel('Permit').selectOption('parking')
    await page.getByLabel('The details are correct').check()
    await page.getByRole('button', { name: 'Apply' }).click()
    await expect(page).toHaveURL(/\/apply\/done\?id=\d+$/)
    await expect(page.locator('.receipt')).toHaveText(/Thank you, Ada Lovelace: your parking permit application \(age 36\) is filed\./)
  })

  test('a valid submit: the handler runs on the server, then POST/redirect/GET to its page', async ({ page }) => {
    await page.goto('/apply')
    const statuses = []
    page.on('response', (r) => r.url().includes('/apply') && statuses.push([r.request().method(), r.status()]))
    await fillValid(page)
    await page.getByRole('button', { name: 'Apply' }).click()
    await expect(page).toHaveURL(/\/apply\/done\?id=\d+$/)
    await expect(page.locator('h1')).toHaveText('Application received')
    await expect(page.locator('.receipt')).toContainText('Thank you, Ada Lovelace: your market permit application (age 36)')
    expect(statuses.slice(0, 2)).toEqual([
      ['POST', 303],
      ['GET', 200],
    ])
    // (a reload is a GET: nothing is filed twice)
    await page.reload()
    await expect(page.locator('.receipt')).toBeVisible()
  })
})

test.describe('with JavaScript', () => {
  test('the same markup resumes as the reactive form: live errors, no request, the handler runs in the browser', async ({ page }) => {
    const posts = []
    page.on('request', (r) => r.method() === 'POST' && posts.push(r.url()))
    await page.goto('/apply')
    // the server's form, as the no-JavaScript submit needs it, claimed as it is
    const form = page.locator('form.apply')
    await expect(form).toHaveAttribute('method', 'post')
    await expect(form).toHaveAttribute('action', '/apply?qat-form=0')
    await page.waitForFunction(() => !!globalThis.__qatr)
    const name = page.getByLabel('Full name')
    await name.fill('A')
    await name.blur()
    // validated in the browser, as the user types: no round trip
    await expect(page.locator('[data-for=name]')).toHaveText('Your name needs at least 2 letters')
    await name.fill('Ada')
    await expect(page.locator('[data-for=name]')).toHaveCount(0)
    await page.getByRole('button', { name: 'Apply' }).click()
    expect(await errors(page)).toEqual({
      email: 'Enter your email address',
      age: 'Enter your age',
      permit: 'Choose a permit',
      consent: 'Confirm that the details are correct',
    })
    await expect(page.getByLabel('Email')).toBeFocused()
    await fillValid(page)
    await page.getByRole('button', { name: 'Apply' }).click()
    await expect(page).toHaveURL(/\/apply\/done\?id=1$/)
    await expect(page.locator('.receipt')).toContainText('Thank you, Ada Lovelace: your market permit application (age 36)')
    expect(posts).toEqual([])
  })

  test('one validation table, both sides: Chrome’s constraint validation gives each row’s flag', async ({ page }) => {
    await page.setContent(
      '<form novalidate>' +
        CASES.map((c, i) => (c.tag === 'select' ? `<select id="c${i}" ${c.attrs}>${c.options.map((o) => `<option value="${o}">${o || '…'}</option>`).join('')}</select>` : `<${c.tag} id="c${i}" ${c.attrs}></${c.tag}>`)).join('') +
        '</form>',
    )
    for (const [i, c] of CASES.entries()) {
      const el = page.locator(`#c${i}`)
      if (c.attrs.includes('checkbox')) await el.setChecked(c.value)
      else if (c.tag === 'select') await el.selectOption(c.value)
      // typed, as a user does (minlength counts only what the user typed)
      else if (c.value !== '' && /type="(date)"/.test(c.attrs)) await el.fill(c.value)
      else if (c.value !== '') await el.pressSequentially(c.value)
    }
    const FLAGS = ['valueMissing', 'typeMismatch', 'patternMismatch', 'tooLong', 'tooShort', 'rangeUnderflow', 'rangeOverflow', 'stepMismatch', 'badInput', 'customError']
    const flags = await page.evaluate((FLAGS) => [...document.querySelectorAll('form > *')].map((el) => FLAGS.find((f) => el.validity[f]) ?? ''), FLAGS)
    expect(flags.map((f, i) => `${CASES[i].tag} ${CASES[i].attrs} ${JSON.stringify(CASES[i].value)} → ${f || 'valid'}`)).toEqual(CASES.map((c) => `${c.tag} ${c.attrs} ${JSON.stringify(c.value)} → ${c.flag || 'valid'}`))
  })
})
