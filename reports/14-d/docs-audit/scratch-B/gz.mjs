// gzip sizes of the given files: node gz.mjs <file...>
import { readFileSync } from 'node:fs'
import { gzipSync } from 'node:zlib'
for (const f of process.argv.slice(2)) {
  const b = readFileSync(f)
  console.log(f, 'raw', b.length, 'gzip', gzipSync(b, { level: 9 }).length)
}
