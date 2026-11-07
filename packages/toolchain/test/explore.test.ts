// `qatjs check --explore` (9c B6): an app's components with invariant() rules, explored in its Vitest.
// A finding is QX-INVARIANT-VIOLATED with the minimized sequence, its fix, a generated test and a
// replay file (a sequence, v1); the generated test fails while the bug is there and passes once it
// is fixed; a rule no event can change is QX-INVARIANT-UNMODELED.
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { awaitedImports, routePages } from '../src/explore.js'

const repo = process.cwd()
const app = join(repo, 'packages/toolchain/test/.out/explore-app')
const corpus = join(repo, 'packages/test/test/explore')
const req = createRequire(join(repo, 'package.json'))
const pkg = (name: string) => dirname(req.resolve(`${name}/package.json`))
const qat = (...args: string[]) => spawnSync(process.execPath, [join(repo, 'packages/toolchain/bin/qatjs.js'), ...args], { encoding: 'utf8', env: { ...process.env, CI: '1' } })
const pay = (kind: 'races' | 'clean') => readFileSync(join(corpus, kind, '03-double-submit.qx'), 'utf8').replace("'../api.js'", "'./api.js'")

describe('what a component awaits from the app (its mocks)', () => {
  // (14 D Q10: a .qx file with a <style> was read as empty, and none of its calls was mocked)
  it('a .qx file with a <style> at its end: its awaited calls found', () => {
    const file = join(repo, 'packages/toolchain/test/.out/awaited/src/a.qx')
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(join(dirname(file), 'api.js'), 'export const api = { save: async () => 1 }\n')
    const code = "import { api } from './api.js'\nexport default function A() {\n  async function go() { await api.save() }\n  return <button on:click={go}>go</button>\n}\n\n<style>\nbutton { color: red; }\n</style>\n"
    expect(awaitedImports(file, code).map((x) => [x.local, x.paths])).toEqual([['api', ['save']]])
  })
})

describe('qatjs check --explore', () => {
  it('finds the double submit; the generated test fails until the fix, then passes', () => {
    rmSync(app, { recursive: true, force: true })
    mkdirSync(join(app, 'src'), { recursive: true })
    writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'explore-app', private: true, type: 'module' }))
    copyFileSync(join(corpus, 'api.js'), join(app, 'src/api.js'))
    writeFileSync(join(app, 'src/pay.qx'), pay('races'))
    writeFileSync(join(app, 'src/clock.qx'), `export default function Clock() {\n  let n = state(0)\n  invariant(document.title !== 'x' || n >= 0, 'never negative')\n  return <button on:click={() => n++}>{n}</button>\n}\n`)
    mkdirSync(join(app, 'node_modules/@qatjs'), { recursive: true })
    for (const [name, at] of [['qat', join(repo, 'packages/qat')], ['@qatjs/test', join(repo, 'packages/test')], ['vitest', pkg('vitest')], ['happy-dom', pkg('happy-dom')]] as const) symlinkSync(at, join(app, 'node_modules', name), 'dir')

    const r = qat('check', '--explore', app, '--walks', '50', '--seed', '7', '--json')
    expect(r.status, r.stderr).toBe(1)
    const report = JSON.parse(r.stdout)
    expect(report).toMatchObject({ schema: 1, seed: 7 })
    expect(report.components.map((c: any) => [c.stats.seed, c.stats.walks, c.stats.capped])).toEqual([[7, 50, null], [7, 50, null]])
    expect(report.components.map((c: any) => [c.id, c.findings])).toEqual([['src/clock.qx#Clock', 0], ['src/pay.qx#Pay', 1]])
    const [violated] = report.diagnostics.filter((d: any) => d.code === 'QX-INVARIANT-VIOLATED')
    expect(violated).toMatchObject({ file: 'src/pay.qx', line: 11, severity: 'error', fix: { pattern: 'double-submit' }, test: 'tests/explore/pay-1.test.ts' })
    expect(violated.message).toBe("'one order per checkout' breaks after submit form.pay → submit form.pay → response api.pay ok → response api.pay ok: at step 4 (response api.pay ok); `Pay.placed` = 2 since step 4 (response api.pay ok)")
    // the rule that reads the document: unmodeled, a warning, never passed silently
    expect(report.diagnostics.find((d: any) => d.code === 'QX-INVARIANT-UNMODELED')).toMatchObject({ file: 'src/clock.qx', severity: 'warning' })
    // the replay file: the sequence (v1), the rule under expect
    const seq = JSON.parse(readFileSync(join(app, 'tests/explore/pay-1.json'), 'utf8'))
    expect(seq).toMatchObject({ version: 1, expect: { invariant: { message: 'one order per checkout', where: 'src/pay.qx:11 Pay' } } })
    expect(seq.steps.map((s: any) => s.kind)).toEqual(['event', 'event', 'response', 'response'])
    // the generated test: red while the bug is there…
    const red = qat('test', app)
    expect(red.stdout + red.stderr).toContain('Pay: one order per checkout')
    expect(red.status).toBe(1)
    // …green once it is fixed (the same sequence: the second submit is ignored, the rule holds)
    writeFileSync(join(app, 'src/pay.qx'), pay('clean'))
    const green = qat('test', app)
    expect(green.stdout + green.stderr).toContain('1 passed')
    expect(green.status).toBe(0)
    // and explored again: no finding
    const again = qat('check', '--explore', app, '--walks', '50', '--json', '--only', 'src/pay.qx', '--no-write')
    expect(again.status, again.stderr).toBe(0)
    expect(JSON.parse(again.stdout).components[0].findings).toBe(0)
  }, 240_000)
})

describe('what a component is explored with: from the app', () => {
  it('the calls it awaits from the app’s modules, a load’s and a form’s, by their paths', () => {
    mkdirSync(join(app, 'src'), { recursive: true })
    writeFileSync(join(app, 'src/api.js'), 'export const api = {}\n')
    writeFileSync(join(app, 'src/routes.js'), `import { page, router } from '@qatjs/router'\nimport { api } from './api.js'\nexport default router({ '/': page('./pay.qx', { load: () => Promise.reject(redirect('/x')) }), '/x': page('./pay.qx', { load: ({ signal }) => api.list(signal), keep: true }) })\n`)
    const code = `import { api } from './api.js'\nimport routes from './routes.js'\nimport { form } from '@qatjs/form'\nexport default function A() {\n  let f = form(api.orders.create)\n  let l = load(() => api.list())\n  const go = async () => { await api.pay({}); await routes.navigate('/'); api.log() }\n  return <p />\n}`
    expect(awaitedImports(join(app, 'src/a.qx'), code)).toEqual([
      { local: 'api', paths: ['orders.create', 'list', 'pay'], file: join(app, 'src/api.js'), name: 'api' },
      { local: 'routes', paths: ['navigate'], file: join(app, 'src/routes.js'), name: 'default' },
    ])
    // a route page: its data from the route's load (not the one that redirects), and keep
    const r = routePages(app).get(join(app, 'src/pay.qx'))
    expect(r).toMatchObject({ load: '({ signal }) => api.list(signal)', keep: true })
    expect(existsSync(join(app, 'src/routes.js'))).toBe(true)
  })

  // (14, owner: a page that asks the policy is explored as each role — a rule only the editor's
  // button can break is found as the editor, and only as the editor)
  it('a page that asks the policy: explored once per role of policy.json; the finding is the role’s, its test sets it', () => {
    const dir = join(repo, 'packages/toolchain/test/.out/explore-roles')
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(join(dir, 'src'), { recursive: true })
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'explore-roles', private: true, type: 'module' }))
    writeFileSync(join(dir, 'policy.json'), JSON.stringify({ permissions: { 'doc.edit': 'Edit the document' }, roles: { viewer: [], editor: ['doc.edit'] } }))
    writeFileSync(join(dir, 'src/doc.qx'), `import { can } from '@qatjs/policy'\nexport default function Doc() {\n  let edits = state(0)\n  invariant(edits < 2, 'at most one edit')\n  return <main>{if (can('doc.edit'))}<button class="edit" on:click={() => edits++}>edit</button>{/if}<p>{edits}</p></main>\n}\n`)
    mkdirSync(join(dir, 'node_modules/@qatjs'), { recursive: true })
    for (const [name, at] of [['qat', join(repo, 'packages/qat')], ['@qatjs/test', join(repo, 'packages/test')], ['@qatjs/policy', join(repo, 'packages/policy')], ['vitest', pkg('vitest')], ['happy-dom', pkg('happy-dom')]] as const) symlinkSync(at, join(dir, 'node_modules', name), 'dir')
    const r = qat('check', '--explore', dir, '--walks', '20', '--json')
    expect(r.status, r.stderr).toBe(1)
    const report = JSON.parse(r.stdout)
    expect(report.components.map((c: any) => [c.id, c.findings])).toEqual([['src/doc.qx#Doc as viewer', 0], ['src/doc.qx#Doc as editor', 1]])
    const [violated] = report.diagnostics.filter((d: any) => d.code === 'QX-INVARIANT-VIOLATED')
    expect(violated).toMatchObject({ file: 'src/doc.qx', test: 'tests/explore/doc-editor-1.test.ts' })
    expect(violated.message).toMatch(/^as editor: 'at most one edit' breaks after click button\.edit → click button\.edit/)
    // (its test replays as the editor: red while the rule breaks)
    const red = qat('test', dir)
    expect(red.stdout + red.stderr).toContain('Doc as editor: at most one edit')
    expect(red.status).toBe(1)
  }, 240_000)
})

