// `qatjs test` (9c B2): an app's tests in Vitest with no config file — a .qx component, a test that
// imports `qat/test`; a passing run exits 0, a failing one 1 with the nodes' diff.
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'

const repo = process.cwd()
const app = join(repo, 'packages/toolchain/test/.out/qat-test-app')
const req = createRequire(join(repo, 'package.json'))
const pkg = (name: string) => dirname(req.resolve(`${name}/package.json`))

function setup(test: string) {
  rmSync(app, { recursive: true, force: true })
  mkdirSync(join(app, 'src'), { recursive: true })
  writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'qat-test-app', private: true, type: 'module' }))
  writeFileSync(join(app, 'src/counter.qx'), `export default function Counter() {\n  let n = state(0)\n  return <div><button on:click={() => n++}>+</button><output>{n}</output><p class="same">static</p></div>\n}\n`)
  writeFileSync(join(app, 'src/counter.test.ts'), test)
  mkdirSync(join(app, 'node_modules/@qatjs'), { recursive: true })
  for (const [name, at] of [['qat', join(repo, 'packages/qat')], ['@qatjs/test', join(repo, 'packages/test')], ['vitest', pkg('vitest')], ['happy-dom', pkg('happy-dom')]] as const) symlinkSync(at, join(app, 'node_modules', name), 'dir')
}
const run = () => spawnSync(process.execPath, [join(repo, 'packages/toolchain/bin/qatjs.js'), 'test', app], { encoding: 'utf8', env: { ...process.env, CI: '1' } })

describe('qatjs test', () => {
  it('a passing test: the click updated exactly the output', () => {
    setup(`import { expect, it } from 'vitest'\nimport { render } from '@qatjs/test'\nimport Counter from './counter.qx'\nit('counts', () => {\n  const r = render(Counter)\n  expect(r.click('button')).toUpdate(['output'])\n})\n`)
    const r = run()
    expect(r.stdout + r.stderr).toContain('1 passed')
    expect(r.status).toBe(0)
  }, 120_000)
  it('a failing one exits 1 and names the node updated and not expected', () => {
    setup(`import { expect, it } from 'vitest'\nimport { render } from '@qatjs/test'\nimport Counter from './counter.qx'\nit('counts', () => {\n  const r = render(Counter)\n  expect(r.click('button')).toUpdate(['.same'])\n})\n`)
    const r = run()
    const out = r.stdout + r.stderr
    expect(out).toContain('updated, not expected:')
    expect(out).toMatch(/\+ <output> "1" \(src\/counter\.qx#Counter\./)
    expect(r.status).toBe(1)
  }, 120_000)
  it('a Playwright spec under e2e/ is not a Vitest test: left out (14 D, docs audit)', () => {
    setup(`import { expect, it } from 'vitest'\nimport { render } from '@qatjs/test'\nimport Counter from './counter.qx'\nit('counts', () => {\n  const r = render(Counter)\n  expect(r.click('button')).toUpdate(['output'])\n})\n`)
    mkdirSync(join(app, 'e2e'))
    writeFileSync(join(app, 'e2e/home.spec.js'), `import { test } from '@playwright/test'\ntest('home', async ({ page }) => {})\n`)
    const r = run()
    // (Vitest colours its summary even with CI set)
    expect((r.stdout + r.stderr).replace(/\x1b\[\d+m/g, '')).toMatch(/Test Files\s+1 passed \(1\)/)
    expect(r.status).toBe(0)
  }, 120_000)
  it('an app with its own @qatjs/core below a hoisted @qatjs/test: one core in the run — unmount runs', () => {
    // (@qatjs/test rendered with the core beside it, the component was written with the app's:
    // the component's `unmount` found no owner and never ran)
    setup(`import { expect, it } from 'vitest'\nimport { render } from '@qatjs/test'\nimport Counter from './counter.qx'\nit('counts', () => {\n  const r = render(Counter)\n  expect(r.click('button')).toUpdate(['output'])\n  expect((globalThis as any).up).toBe(true)\n  r.unmount()\n  expect((globalThis as any).gone).toBe(true)\n})\n`)
    writeFileSync(join(app, 'src/counter.qx'), `export default function Counter() {\n  let n = state(0)\n  mount(() => { globalThis.up = true })\n  unmount(() => { globalThis.gone = true })\n  return <div><button on:click={() => n++}>+</button><output>{n}</output></div>\n}\n`)
    const to = join(app, 'node_modules/@qatjs/core')
    mkdirSync(to, { recursive: true })
    cpSync(join(repo, 'packages/qat/dist'), join(to, 'dist'), { recursive: true })
    writeFileSync(join(to, 'package.json'), readFileSync(join(repo, 'packages/qat/package.json')))
    const r = run()
    expect((r.stdout + r.stderr).replace(/\x1b\[\d+m/g, '')).toMatch(/Tests\s+1 passed \(1\)/)
    expect(r.status).toBe(0)
  }, 120_000)
})
