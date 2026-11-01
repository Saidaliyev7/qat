import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
const R = '/Users/saidaliyev/Desktop/qat/.claude/worktrees/agent-a37efd316e24b2446/reports/14-d'
const out = process.argv[2] ?? `${R}/todo-app/src/races`
const rel = process.argv[3] ?? '../api.js'
mkdirSync(out, { recursive: true })
for (const f of readdirSync(`${R}/races`).filter((f) => f.endsWith('.qx'))) {
  writeFileSync(`${out}/${f}`, readFileSync(`${R}/races/${f}`, 'utf8').replace("'../todo-app/src/api.js'", `'${rel}'`))
}
console.log(readdirSync(out).join(' '))
