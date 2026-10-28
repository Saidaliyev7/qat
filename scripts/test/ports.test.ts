// No test server on a fixed port (owner, 2026-10-28; 9c A1): every server a test starts listens on a
// port the system picks (port 0, or scripts/test/free-port.mjs), so a leftover process can never
// block a suite. The gate: no literal port in a test, an e2e spec or a Playwright config — except
// in the files below, where a URL with a port is data that no socket ever binds or reaches.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const root = new URL('../../', import.meta.url)
const DATA: Record<string, string> = {
  'packages/devtools-panel/test/extension.test.ts': 'a fake inspected-window location',
  'packages/devtools-panel/test/model.test.ts': 'a recorded import map, rendered as rows',
  'packages/federate/test/federate.test.ts': 'manifests served by a stubbed fetch',
  'packages/toolchain/test/args.test.ts': 'arguments parsed, not used',
  'packages/toolchain/test/env.test.ts': 'a variable inlined into HTML',
  'packages/toolchain/test/migrate-config.test.ts': 'Vite/webpack/CRA configs converted to qat scripts (the port is what is converted)',
  'packages/toolchain/test/schemas-emitted.test.ts': 'a dev manifest written for a given origin',
  'packages/vitals/test/vitals.test.ts': 'collector URLs refused before any request',
}
const PORT = /(?:localhost|127\.0\.0\.1|\[::1\]|0\.0\.0\.0):[1-9]\d{1,4}\b|--port[ =][1-9]\d*|\bport: *[1-9]\d*|\blisten\( *[1-9]\d*/

const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8' })
  .split('\n')
  .filter((f) => /(^|\/)(test|e2e)\/.*\.(m?[jt]sx?|qx)$|(^|\/)playwright[\w.]*\.config\.m?[jt]s$/.test(f) && !f.includes('/test/.out/') && !f.startsWith('.claude/'))

describe('test servers on picked ports', () => {
  it('no literal port in a test, a spec or a Playwright config', () => {
    const found = files.filter((f) => !(f in DATA)).flatMap((f) => readFileSync(new URL(f, root), 'utf8').split('\n').flatMap((line, i) => (PORT.test(line) ? [`${f}:${i + 1}: ${line.trim().slice(0, 120)}`] : [])))
    expect(found).toEqual([])
  })
  it('each file allowed a port still has one (the list stays true)', () => {
    for (const f of Object.keys(DATA)) expect(PORT.test(readFileSync(new URL(f, root), 'utf8')), f).toBe(true)
  })
})
