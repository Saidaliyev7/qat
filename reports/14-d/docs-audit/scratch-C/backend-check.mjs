// docs/backend.md's examples in a copy of examples/shop (as packages/toolchain/test/docs-backend.test.ts
// does, but in the scratch dir): each jsx block → src/pages/docs-backend-<i>.qx, ts → src/docs-backend-<i>.ts,
// then `qat check --json`; and the sh commands run there.
import { spawnSync } from 'node:child_process'
import { cpSync, readFileSync, rmSync, writeFileSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { root } from './harness.mjs'
const page = process.argv[2] ?? 'backend'
const shop = join(root, 'examples/shop')
const copy = join(root, 'reports/14-d/docs-audit/scratch-C/shop-copy-' + page)
rmSync(copy, { recursive: true, force: true })
for (const f of ['index.html', 'package.json', 'openapi.json', 'policy.json', 'tsconfig.json', 'env.d.ts', 'locales', 'src', 'public', 'i18n.d.ts', 'policy.d.ts']) try { cpSync(join(shop, f), join(copy, f), { recursive: true }) } catch {}
symlinkSync(join(shop, 'node_modules'), join(copy, 'node_modules'))
const md = readFileSync(join(root, `docs/${page}.md`), 'utf8')
const blocks = [...md.matchAll(/```(\w+)\n([\s\S]*?)```/g)].map((m) => ({ lang: m[1], code: m[2] }))
const files = []
blocks.forEach((b, i) => {
  const file = b.lang === 'jsx' ? `src/pages/docs-${page}-${i}.qx` : b.lang === 'ts' ? `src/docs-${page}-${i}.ts` : null
  if (file) writeFileSync(join(copy, file), b.code), files.push(file)
})
const bin = join(root, 'packages/toolchain/bin/qat.js')
const run = (args) => spawnSync(process.execPath, [bin, ...args], { cwd: copy, encoding: 'utf8' })
const r = run(['check', '--json'])
let ds = []
try { ds = JSON.parse(r.stdout).diagnostics.filter((d) => files.includes(d.file)) } catch { console.log('check output not JSON', r.stdout.slice(0, 500), r.stderr.slice(0, 500)) }
for (const d of ds) console.log(`${d.severity} ${d.file}:${d.line}:${d.col} ${d.code} ${d.message}`)
console.log('diagnostics on doc examples:', ds.length, 'errors:', ds.filter((d) => d.severity === 'error').length)
if (process.argv.includes('--sh'))
  for (const b of blocks.filter((b) => b.lang === 'sh')) {
    const c = b.code.trim()
    if (/https?:\/\//.test(c)) continue
    const x = run(c.replace(/^qat /, '').split(' '))
    console.log('$', c, '→ exit', x.status, x.stderr.trim().split('\n').slice(-2).join(' | '), x.stdout.trim().split('\n').slice(0, 3).join(' | '))
  }
