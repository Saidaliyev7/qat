// The suites' `test`: Playwright's, and with QAT_BASE=/shop/ (the build served under a base, `qat
// compress --base`) `page.goto('/products')` goes to /shop/products, so every spec runs unchanged
// under the base. `BASE` is the base itself ('/' by default).
import { test as playwright } from '@playwright/test'

export { expect } from '@playwright/test'
export const BASE = ((process.env.QAT_BASE ?? '/') + '/').replace(/\/{2,}/g, '/').replace(/^(?!\/)/, '/')
/** a path of the app as the browser asks for it: `/products` → `/shop/products` */
export const at = (/** @type {string} */ path) => (path.startsWith('/') ? BASE.slice(0, -1) + path : path)

/** a page whose goto() takes the app's paths (a page the spec opens itself: `context.newPage()`) */
export function under(/** @type {import('@playwright/test').Page} */ page) {
  if (BASE === '/') return page
  const goto = page.goto.bind(page)
  page.goto = (url, options) => goto(at(url), options)
  return page
}

export const test = BASE === '/' ? playwright : playwright.extend({ page: async ({ page }, use) => use(under(page)) })
