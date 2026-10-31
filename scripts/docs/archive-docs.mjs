// Versioned docs (11b B3, D303): when a minor starts, the docs of the one that ends are kept as they
// were — docs/*.md and docs/assets/ copied to docs/archive/<minor>/ — and the site serves them under
// /v/<minor>/<page>, beside the current docs. One minor is archived: the one before it goes.
//
//   node scripts/docs/archive-docs.mjs <minor>      (the minor that ends: `0.9`)
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const minor = process.argv[2]
if (!/^\d+\.\d+$/.test(minor ?? '')) throw new Error('usage: node scripts/docs/archive-docs.mjs <minor>   (the minor that ends, e.g. 0.9)')
const docs = join(import.meta.dirname, '../../docs')
const archive = join(docs, 'archive')
// (the site serves the current docs and the previous minor's: older archives go)
if (existsSync(archive)) for (const m of readdirSync(archive)) if (m !== minor) rmSync(join(archive, m), { recursive: true, force: true })
const to = join(archive, minor)
rmSync(to, { recursive: true, force: true })
mkdirSync(to, { recursive: true })
for (const f of readdirSync(docs).filter((f) => f.endsWith('.md'))) cpSync(join(docs, f), join(to, f))
if (existsSync(join(docs, 'assets'))) cpSync(join(docs, 'assets'), join(to, 'assets'), { recursive: true })
console.log(`docs/archive/${minor}/: ${readdirSync(to).filter((f) => f.endsWith('.md')).length} pages`)
