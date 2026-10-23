// Unit and integration tests; Playwright suites (e2e/) run with `playwright test` instead.
import { readFileSync } from 'node:fs'
import { configDefaults, defineConfig } from 'vitest/config'

// the runtime's unit flags at their full values: tests run the full core from source (as dist/ is
// built; packages/qat/test/units.test.ts builds trimmed cores itself)
const { flags } = JSON.parse(readFileSync(new URL('./packages/qat/units.json', import.meta.url), 'utf8'))

export default defineConfig({
  define: Object.fromEntries(Object.entries(flags).map(([k, v]) => [k, JSON.stringify(v)])),
  test: { exclude: [...configDefaults.exclude, '**/e2e/**', '.claude/**', 'benchmarks/agent-benchmark/**', '**/test/.out/**'] }, // (.claude: agent worktrees; the agent benchmark's specs are Playwright's; test/.out: what tests write, a generated repro among it)
})
