// Unit and integration tests; Playwright suites (e2e/) run with `playwright test` instead.
import { readFileSync } from 'node:fs'
import { configDefaults, defineConfig } from 'vitest/config'

// (one timezone on every machine: a snapshot that formats a time — RelativeTime's title — was this
// machine's hour, and CI, in UTC, saw another; the workers inherit it — 14)
process.env.TZ = 'UTC'

// the runtime's unit flags at their full values: tests run the full core from source (as dist/ is
// built; packages/qat/test/units.test.ts builds trimmed cores itself)
const { flags } = JSON.parse(readFileSync(new URL('./packages/qat/units.json', import.meta.url), 'utf8'))

export default defineConfig({
  // (@qatjs/vault/sync imports its package by name — built apart, its bytes its own: the tests' copy is the source's)
  resolve: { alias: [{ find: /^@qatjs\/vault$/, replacement: new URL('./packages/vault/src/index.ts', import.meta.url).pathname }] },
  define: Object.fromEntries(Object.entries(flags).map(([k, v]) => [k, JSON.stringify(v)])),
  // (the explorer's determinism test keeps every core busy for its 20 runs: alone, after the suite —
  // `pnpm test` runs it as its second step — never beside timing-sensitive tests, Phase 10 A1)
  // (the suite's module cache apart from Vitest's default place: tests start `qatjs test`, `qatjs
  // check --explore` and Vitest itself on the examples, each a Vitest of its own on the default
  // cache — finding it stale, right after a build, one removed it under the suite: ENOTEMPTY, and a
  // different test lost each time, D345)
  // (hooks have 30 s: an afterAll that closes Chrome took more than the default 10 once in five full
  // runs — tasks-app's, its tests passed — while the suite kept every core busy; alone it takes
  // under one. The cause is taken to be Chrome's exit on a loaded machine: not proven, D358)
  // (a CI runner is several times slower than a laptop, a Windows one more: a test that takes two
  // seconds here was timing out at five there. And a Windows runner's memory does not hold a
  // worker for each core beside the builds the tests start: one ran out of heap, one's worker
  // crashed — two workers there. Under Node 24 a worker still dies there (exit 134, "Zone
  // Allocation failed", a second into a file that loads TypeScript, its heap at 80 MB): it is the
  // machine's memory, not the heap's limit — 6 GB of heap for each changed nothing in two runs and
  // was taken out again; open, D379)
  test: { hookTimeout: 30_000, testTimeout: process.env.CI ? 30_000 : 5_000, ...(process.env.CI && process.platform === 'win32' ? { maxWorkers: 2 } : {}), fsModuleCachePath: new URL('./node_modules/.vitest-suite-cache', import.meta.url).pathname, exclude: [...configDefaults.exclude, '**/e2e/**', '.claude/**', 'benchmarks/agent-benchmark/**', '**/test/.out/**', 'reports/**', ...(process.env.QAT_DETERMINISM ? [] : ['packages/test/test/explore-determinism.test.ts'])] }, // (.claude: agent worktrees; the agent benchmark's specs are Playwright's; test/.out: what tests write, a generated repro among it; reports: Part D's repros, which pass while the finding stands)
})
