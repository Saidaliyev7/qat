// gzip -9 sizes of the given files (paths relative to the worktree root, or absolute)
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
import { resolve } from 'node:path'
const root = resolve(new URL('../../../../', import.meta.url).pathname)
for (const f of process.argv.slice(2)) {
  const b = readFileSync(resolve(root, f))
  console.log(f, 'raw', b.length, 'gzip9', gzipSync(b, { level: 9 }).length)
}
