// docs/backend.md as tests (Phase 9a B6): every example is type-checked inside a copy of
// examples/shop, against the client `qatjs api` generates there, the shop's policy.d.ts and
// i18n.d.ts; each JSON block parses; each command it shows runs there and exits 0 (the one that
// fetches a URL is shown, not run).
import { spawnSync } from 'node:child_process'
import { cpSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'

const repo = join(import.meta.dirname, '../../..')
const bin = join(import.meta.dirname, '../bin/qatjs.js')
const shop = join(repo, 'examples/shop')
const copy = join(shop, 'test-results/docs-backend')
const md = readFileSync(join(repo, 'docs/backend.md'), 'utf8')
const blocks = [...md.matchAll(/```(\w+)\n([\s\S]*?)```/g)].map((m) => ({ lang: m[1], code: m[2] }))
const run = (args: string[]) => spawnSync(process.execPath, [bin, ...args], { cwd: copy, encoding: 'utf8' })

/** where each example goes in the shop: components beside its pages, modules beside its client */
const files: string[] = []
beforeAll(() => {
  rmSync(copy, { recursive: true, force: true })
  for (const f of ['index.html', 'package.json', 'openapi.json', 'policy.json', 'tsconfig.json', 'env.d.ts', 'locales', 'src', 'public']) cpSync(join(shop, f), join(copy, f), { recursive: true })
  blocks.forEach((b, i) => {
    const file = b.lang === 'jsx' ? `src/pages/docs-backend-${i}.qx` : b.lang === 'ts' ? `src/docs-backend-${i}.ts` : null
    if (file) writeFileSync(join(copy, file), b.code), files.push(file)
  })
}, 60_000)

describe('docs/backend.md', () => {
  it('has examples of each kind: components, modules, JSON, commands', () => {
    expect(new Set(blocks.map((b) => b.lang))).toEqual(new Set(['sh', 'json', 'jsx', 'ts']))
    expect(files.length).toBeGreaterThanOrEqual(10)
  })

  it('every JSON block parses', () => {
    for (const b of blocks.filter((b) => b.lang === 'json')) expect(() => JSON.parse(b.code), b.code).not.toThrow()
  })

  it('its commands run in the shop: qatjs api regenerates the same client, the drift check and the audit pass, extract adds nothing', () => {
    const before = readFileSync(join(copy, 'src/contract/index.ts'), 'utf8')
    const commands = blocks.filter((b) => b.lang === 'sh').map((b) => b.code.trim())
    for (const c of commands) {
      // (a URL with a token: shown, not run — it is what `qatjs api openapi.json` does with a fetch first)
      if (/https?:\/\//.test(c)) continue
      const r = run(c.replace(/^qatjs /, '').split(' '))
      expect([c, r.status, r.stderr]).toEqual([c, 0, r.stderr])
    }
    expect(commands.filter((c) => !/https?:\/\//.test(c)).length).toBeGreaterThanOrEqual(4)
    expect(readFileSync(join(copy, 'src/contract/index.ts'), 'utf8')).toBe(before)
  }, 180_000)

  it('every example type-checks against the shop’s generated contract, policy and catalogs (no error)', () => {
    const r = run(['check', '--json'])
    const ds = JSON.parse(r.stdout).diagnostics.filter((d: any) => files.includes(d.file))
    expect(ds.filter((d: any) => d.severity === 'error').map((d: any) => `${d.file}:${d.line}:${d.col} ${d.code} ${d.message}`)).toEqual([])
    // (the checks the page names fire on the examples: a typo in a permission, a key no locale has)
    const qx = join(copy, files.find((f) => /backend-\d+\.qx$/.test(f) && readFileSync(join(copy, f), 'utf8').includes("can('orders.place')"))!)
    writeFileSync(qx, readFileSync(qx, 'utf8').replace("can('orders.place')", "can('orders.plcae')"))
    const t = files.map((f) => join(copy, f)).find((f) => readFileSync(f, 'utf8').includes("t('checkout.heading'"))!
    writeFileSync(t, readFileSync(t, 'utf8').replace("t('checkout.heading', 'Checkout')", "t('checkout.heading', 'Pay')"))
    const codes = JSON.parse(run(['check', '--json', '--no-types']).stdout).diagnostics.filter((d: any) => files.includes(d.file)).map((d: any) => d.code)
    expect(codes).toContain('QX-POLICY-UNKNOWN')
    expect(codes).toContain('QX-I18N-DEFAULT-DRIFT')
  }, 180_000)
})
