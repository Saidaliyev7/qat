// @qatjs/policy in the toolchain (Phase 9a B3): policy.json read, policy.d.ts written, the typo a
// `qatjs check` error with its fix, the audit on examples/shop with its three roles (Markdown and
// JSON, the `policy` schema), and the OpenAPI security scopes as the permissions without a policy.json.
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { validate } from '@qatjs/schemas'
import { api } from '../src/api.js'
import { loadPolicy } from '../src/policy.js'

const repo = join(import.meta.dirname, '../../..')
const bin = join(import.meta.dirname, '../bin/qatjs.js')
const shop = join(repo, 'examples/shop')
const copy = join(shop, 'test-results/policy')
const run = (args: string[], cwd: string) => spawnSync(process.execPath, [bin, ...args], { cwd, encoding: 'utf8' })

beforeAll(() => {
  rmSync(copy, { recursive: true, force: true })
  for (const f of ['index.html', 'package.json', 'openapi.json', 'policy.json', 'tsconfig.json', 'src', 'public']) cpSync(join(shop, f), join(copy, f), { recursive: true })
})
afterAll(() => rmSync(copy, { recursive: true, force: true }))

describe('the shop: policy.json, three roles', () => {
  it('the roles the app resolves are policy.json’s', async () => {
    const { ROLES } = await import(join(shop, 'src/session.js'))
    expect(ROLES).toEqual(JSON.parse(readFileSync(join(shop, 'policy.json'), 'utf8')).roles)
  })
  it('qatjs check writes policy.d.ts; a typo is QX-POLICY-UNKNOWN with the nearest name as its fix', () => {
    const ok = JSON.parse(run(['check', '--no-types', '--json'], copy).stdout).diagnostics
    expect(ok.filter((d: any) => d.code === 'QX-POLICY-UNKNOWN')).toEqual([])
    expect(readFileSync(join(copy, 'policy.d.ts'), 'utf8')).toContain(`declare module '@qatjs/policy' {`)
    const f = join(copy, 'src/pages/products/detail.qx')
    writeFileSync(f, readFileSync(f, 'utf8').replace("can('products.edit')", "can('product.edit')"))
    const d = JSON.parse(run(['check', '--no-types', '--json'], copy).stdout).diagnostics.filter((x: any) => x.code === 'QX-POLICY-UNKNOWN')
    expect(d).toEqual([expect.objectContaining({ file: 'src/pages/products/detail.qx', severity: 'error', message: "The permission 'product.edit' is not declared in policy.json — did you mean 'products.edit'?", fix: expect.objectContaining({ message: "Use 'products.edit'" }) })])
    writeFileSync(f, readFileSync(f, 'utf8').replace("can('product.edit')", "can('products.edit')"))
  }, 120_000)
  it('qatjs check --policy: per route and component, the unused, the open routes, the roles that reach each', () => {
    const md = run(['check', '--policy'], copy).stdout
    expect(md).toMatch(/^# Permissions \(policy\.json\)\n\n4 declared, 1 unused, 8 of 10 routes reachable without any permission\./)
    expect(md).toContain('| `/reports` | `reports.view` | — | no | no | yes |')
    expect(md).toContain('| `/checkout` | `orders.place` | — | yes | yes | yes |')
    expect(md).toContain('| `/products/:id` | — (open) | `products.edit` | yes | yes | yes |')
    expect(md).toContain('## Declared but unused\n\n- `orders.cancel`')
    const j = JSON.parse(run(['check', '--policy', '--json'], copy).stdout)
    expect(validate(j)).toEqual([])
    expect(j).toMatchObject({ $schema: 'https://qat.dev/schema/policy/v1.json', version: 1, source: 'policy.json', unused: ['orders.cancel'] })
    expect(j.routes.find((r: any) => r.route === '/reports')).toMatchObject({ required: ['reports.view'], open: false, roles: ['admin'] })
    expect(j.components).toEqual([{ id: 'src/pages/products/detail.qx#Detail', permissions: ['products.edit'] }])
    expect(j.open).toEqual(['/', '/products', '/products/:id', '/sale', '/cart', '/done', '/contact', '*'])
  }, 120_000)
})

describe('the permissions from OpenAPI security schemes (no policy.json)', () => {
  it('qatjs api writes the scopes as permissions.json; @qatjs/policy reads it', async () => {
    const dir = join(copy, 'scopes-app')
    rmSync(dir, { recursive: true, force: true })
    cpSync(join(import.meta.dirname, 'fixtures/openapi/swagger2.json'), join(dir, 'openapi.json'), { recursive: true })
    writeFileSync(join(dir, 'package.json'), '{ "name": "scopes", "private": true, "type": "module" }\n')
    await api({ root: dir, source: 'openapi.json' })
    expect(existsSync(join(dir, 'src/api/permissions.json'))).toBe(true)
    expect(loadPolicy(dir)).toMatchObject({ source: 'src/api/permissions.json', names: ['read:pets', 'write:pets'], descriptions: { 'read:pets': 'read your pets' } })
  })
})
