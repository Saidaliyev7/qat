// The case study's measurement kit (11b B5, D305): on the shop's build, with a vitals file and a
// device counter of its own — each route's first-load bundle and field p75, the device split, the
// report from TEMPLATE.md; and what it refuses (another origin, a counter with anything but counts).
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'

const repo = process.cwd()
const kit = join(repo, 'benchmarks/case-study/measure.mjs')
const out = join(repo, 'scripts/test/.case-study')
afterAll(() => rmSync(out, { recursive: true, force: true }))

describe('the case study kit', () => {
  it('the shop: each route’s bundle and field p75, the device split, the report', async () => {
    rmSync(out, { recursive: true, force: true })
    mkdirSync(out, { recursive: true })
    execFileSync(process.execPath, [join(repo, 'packages/toolchain/bin/qatjs.js'), 'compress', join(repo, 'examples/shop')], { stdio: 'ignore' })
    const now = Date.now()
    writeFileSync(join(out, 'vitals.ndjson'), [800, 1200, 1600, 3000].map((LCP, i) => JSON.stringify({ $schema: 'https://qat.dev/schema/vitals/v1.json', version: 1, route: '/', LCP, INP: 40 + i * 10, CLS: 0.01, t: now - 1000 })).join('\n') + '\n')
    writeFileSync(join(out, 'devices.json'), JSON.stringify({ mobile: 612, desktop: 360, tablet: 28 }))
    execFileSync(process.execPath, [kit, '--app', join(repo, 'examples/shop'), '--site', 'https://shop.example', '--endpoint', join(out, 'vitals.ndjson'), '--devices', join(out, 'devices.json'), '--routes', '/,/products,/cart', '--out', join(out, 'shop')], { stdio: 'pipe' })
    const m = JSON.parse(readFileSync(join(out, 'shop.json'), 'utf8'))
    expect(m.routes.map((r: any) => r.path)).toEqual(['/', '/products', '/cart'])
    for (const r of m.routes) expect(r.build.gzip).toBeGreaterThan(5000)
    expect(m.routes[0].field).toMatchObject({ samples: 4 })
    expect(m.routes[0].field.LCP).toBeGreaterThanOrEqual(1600)
    expect(m.devices).toEqual({ total: 1000, shares: { mobile: 61.2, desktop: 36, tablet: 2.8 } })
    expect(m.lighthouse).toBe(null)
    const md = readFileSync(join(out, 'shop.md'), 'utf8')
    expect(md).toContain('# Case study: https://shop.example')
    expect(md).toMatch(/\| `\/products` \| \d+\.\d kB \| \d+ \|/)
    expect(md).toContain('| mobile | 61.2 % |')
    expect(md).not.toMatch(/\{\{\w+\}\}/)
  }, 120_000)
  it('refused: an endpoint on another origin; a device counter with anything but counts', async () => {
    const { deviceSplit, readOwn } = await import(kit)
    await expect(readOwn('https://tracker.example/rows', 'https://shop.example')).rejects.toThrow(/the app's own endpoints only/)
    expect(() => deviceSplit({ mobile: 3, users: ['a1', 'b2'] })).toThrow(/only counts of mobile, tablet, desktop, other/)
    expect(() => deviceSplit({ mobile: 1.5 })).toThrow(/not a count/)
    expect(() => deviceSplit([1, 2])).toThrow(/an object of counts/)
  })
})
