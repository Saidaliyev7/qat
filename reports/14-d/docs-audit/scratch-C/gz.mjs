// gzip -9 sizes of the files given (relative to the worktree root)
import { readFileSync, statSync, readdirSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { join, resolve } from 'node:path'
const root = resolve(new URL('../../../../', import.meta.url).pathname)
for (const a of process.argv.slice(2)) {
  const p = join(root, a)
  const files = statSync(p).isDirectory() ? readdirSync(p).filter((f) => f.endsWith('.js')).map((f) => join(p, f)) : [p]
  for (const f of files) {
    const b = readFileSync(f)
    console.log(f.replace(root + '/', ''), b.length, 'raw', gzipSync(b, { level: 9 }).length, 'gz')
  }
}
