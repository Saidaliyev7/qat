// Every task's hidden test is fair: it FAILS on the untouched template and PASSES on the
// reference solution, in both frameworks. `node verify-references.mjs [task…]`
import { cpSync, existsSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BENCH, prepare } from './prepare.mjs'
import { score } from './score.mjs'

const only = process.argv.slice(2)
const tasks = readdirSync(join(BENCH, 'tasks')).filter((t) => !only.length || only.includes(t)).sort()
const work = join(tmpdir(), 'qat-agent-bench-verify')
let bad = 0
for (const task of tasks)
  for (const fw of ['react', 'qat']) {
    const ref = join(BENCH, 'reference', fw, task)
    if (!existsSync(ref)) {
      console.log(`${task} ${fw}: NO REFERENCE`)
      bad++
      continue
    }
    const empty = await score(prepare(task, fw, join(work, fw, task, 'empty')), task, fw)
    const dir = prepare(task, fw, join(work, fw, task, 'ref'))
    cpSync(ref, dir, { recursive: true })
    const solved = await score(dir, task, fw)
    const ok = !empty.pass && solved.pass
    if (!ok) bad++
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${task} ${fw}: template ${empty.pass ? 'PASSES (test too weak)' : 'fails'}, reference ${solved.pass ? 'passes' : `fails (${solved.category}: ${solved.detail})`} — ${solved.ms} ms`)
  }
console.log(bad ? `${bad} problems` : `all ${tasks.length} tasks verified in both frameworks`)
process.exit(bad ? 1 : 0)
