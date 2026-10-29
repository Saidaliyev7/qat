// Third-party code is taken only when it is at least two weeks old (the owner's rule): every
// package the lockfile resolves now and did not at <base> (default: HEAD), with its publish date
// from the registry; a release younger than 14 days fails. Transitive packages included.
//
//   node scripts/deps/age.mjs [base]
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const base = process.argv[2] ?? 'HEAD'
const keys = (/** @type {string} */ text) => new Set([...text.matchAll(/^  '?((?:@[^/\s]+\/)?[^@\s']+)@(\d[^:'\s(]*)'?:\s*$/gm)].map((m) => `${m[1]}@${m[2]}`))
const now = keys(readFileSync('pnpm-lock.yaml', 'utf8'))
const before = keys(execFileSync('git', ['show', `${base}:pnpm-lock.yaml`], { encoding: 'utf8', maxBuffer: 1 << 28 }))
const added = [...now].filter((k) => !before.has(k)).sort()
const DAY = 86_400_000
let young = 0
for (const k of added) {
  const at = k.lastIndexOf('@')
  const [name, version] = [k.slice(0, at), k.slice(at + 1)]
  const time = JSON.parse(execFileSync('npm', ['view', name, 'time', '--json'], { encoding: 'utf8' }))[version]
  const days = Math.floor((Date.now() - Date.parse(time)) / DAY)
  if (days < 14) young++
  console.log(`${days < 14 ? 'YOUNG' : 'ok   '} ${k} ${time.slice(0, 10)} (${days} days)`)
}
console.log(`${added.length} added, ${young} younger than two weeks`)
process.exit(young ? 1 : 0)
