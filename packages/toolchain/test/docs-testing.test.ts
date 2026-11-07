// docs/testing.md as tests (9c B7): every ```ts example on the page is a test file of
// examples/shop (its first line names it: `// src/pages/cart.test.ts`). They are written into a
// copy of the shop and run there with `qatjs test` — the page cannot drift from what qat/test does.
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { expect, it } from 'vitest'

const repo = process.cwd()
const shop = join(repo, 'examples/shop')
const copy = join(repo, 'packages/toolchain/test/.out/docs-shop')
const md = readFileSync(join(repo, 'docs/testing.md'), 'utf8')
const files = [...md.matchAll(/```ts\n\/\/ (src\/[^\n]+\.test\.ts)\n([\s\S]*?)```/g)].map((m) => ({ file: m[1], code: `// ${m[1]}\n${m[2]}` }))

it('the page’s test files run against the shop, and pass', () => {
  expect(files.map((f) => f.file)).toEqual(['src/components/likes.test.ts', 'src/pages/cart.test.ts', 'src/pages/checkout.test.ts', 'src/ui/input/search.test.ts', 'src/pages/checkout.explore.test.ts'])
  // (every ```ts block of the page is one of them)
  expect([...md.matchAll(/```ts\n/g)].length).toBe(files.length)
  rmSync(copy, { recursive: true, force: true })
  mkdirSync(copy, { recursive: true })
  for (const f of ['src', 'locales', 'package.json', 'policy.json', 'openapi.json', 'tsconfig.json', 'env.d.ts', 'i18n.d.ts', 'policy.d.ts']) cpSync(join(shop, f), join(copy, f), { recursive: true })
  symlinkSync(join(shop, 'node_modules'), join(copy, 'node_modules'), 'dir')
  for (const f of files) mkdirSync(dirname(join(copy, f.file)), { recursive: true }), writeFileSync(join(copy, f.file), f.code)
  // (--update: the golden example's snapshots are new in a fresh copy)
  const r = spawnSync(process.execPath, [join(repo, 'packages/toolchain/bin/qatjs.js'), 'test', copy, '--update'], { encoding: 'utf8', env: { ...process.env, CI: '1' } })
  const out = r.stdout + r.stderr
  expect(out, out).toContain(`${files.length} passed`)
  expect(r.status, out).toBe(0)
}, 240_000)
