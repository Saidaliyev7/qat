// Lists every package's name, export subpaths and bins.
import { readdirSync, readFileSync, existsSync } from 'node:fs'
const root = new URL('../../../', import.meta.url).pathname
for (const d of readdirSync(root + 'packages')) {
  const f = root + 'packages/' + d + '/package.json'
  if (!existsSync(f)) continue
  const p = JSON.parse(readFileSync(f, 'utf8'))
  const e = p.exports
  const keys = e == null ? [] : typeof e === 'string' ? ['.'] : Object.keys(e).filter((k) => k.startsWith('.'))
  console.log(p.name, '|', keys.join(' '), p.bin ? '| bin:' + JSON.stringify(p.bin) : '', p.private ? '(private)' : '')
}
