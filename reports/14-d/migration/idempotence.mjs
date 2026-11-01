// Is `qat migrate` idempotent? Migrate a fresh copy, copy the result, run `--write-package` on the copy, diff.
// node reports/14-d/migration/idempotence.mjs
import { cpSync, rmSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

const ROOT = '/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446'
const QAT = `${ROOT}/packages/toolchain/bin/qat.js`
const W = `${ROOT}/reports/14-d/migration/idem`
rmSync(W, { recursive: true, force: true })
cpSync(`${ROOT}/examples/migrate/react-checkout`, `${W}/a`, { recursive: true, filter: (p) => !p.includes('node_modules') })
execFileSync('node', [QAT, 'migrate', `${W}/a`])
cpSync(`${W}/a`, `${W}/b`, { recursive: true })
console.log(execFileSync('node', [QAT, 'migrate', `${W}/b`, '--write-package']).toString().split('\n').slice(-4).join('\n'))
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)).map((x) => join(f, x)) : [f]))
for (const f of walk(`${W}/a/src`)) {
  const a = readFileSync(`${W}/a/src/${f}`, 'utf8')
  let b
  try { b = readFileSync(`${W}/b/src/${f}`, 'utf8') } catch { console.log(`gone in b: ${f}`); continue }
  if (a !== b) {
    const al = a.split('\n'), bl = b.split('\n')
    console.log(`--- ${f}`)
    for (let i = 0; i < Math.max(al.length, bl.length); i++) if (al[i] !== bl[i]) console.log(`  ${i + 1}: - ${al[i]}\n  ${i + 1}: + ${bl[i]}`)
  }
}
