// Unit and integration tests; Playwright suites (e2e/) run with `playwright test` instead.
import { configDefaults, defineConfig } from 'vitest/config'

export default defineConfig({
  test: { exclude: [...configDefaults.exclude, '**/e2e/**', '.claude/**'] }, // (.claude: agent worktrees)
})
