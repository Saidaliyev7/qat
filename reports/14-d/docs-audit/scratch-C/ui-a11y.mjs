// docs/components.md:231 — qat/ui's components compile with no QX-A11Y-* diagnostics
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { compile, root } from './harness.mjs'
const dir = join(root, 'packages/ui/components')
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]))
let n = 0, bad = []
for (const f of walk(dir).filter((f) => /\.(qx|tsx)$/.test(f))) {
  n++
  const r = compile(readFileSync(f, 'utf8'), { filename: f })
  for (const d of r.diagnostics) if (d.code.startsWith('QX-A11Y')) bad.push(f.replace(root + '/', '') + ' ' + d.code)
}
console.log(n, 'files;', bad.length, 'a11y diagnostics', bad.slice(0, 10))
