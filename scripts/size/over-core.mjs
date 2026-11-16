// Entry points gated by what an app pays for them over the core (9b B3, D237): the gzip of the
// core and the entry bundled together, minus the core's own. Measured alone, a small entry is
// mostly its file's fixed cost (the gzip header, its import of the core, its export list), which
// an app pays once for all of them; together with the core, the entry costs what its code adds.
//
//   node scripts/size/over-core.mjs      (run by `pnpm size`, after size-limit)
import { build } from 'esbuild'
import { gzipSync } from 'node:zlib'

const core = './packages/qat/dist/min/index.js'
/** [name, the entry's built file, limit in bytes] — "everything used": every export imported */
// (401: its file did not change — the core beside it did (D332), and what gzip shares with it moved a byte)
const GATES = [['@qatjs/core/events (every helper used)', './packages/qat/dist/min/on.js', 401]]

const gzip = async (/** @type {string} */ contents) => {
  const out = await build({ stdin: { contents, resolveDir: process.cwd() }, bundle: true, minify: true, format: 'esm', write: false, logLevel: 'silent', alias: { '@qatjs/core': core } })
  return gzipSync(out.outputFiles[0].contents, { level: 9 }).length
}
const base = await gzip(`export * from '${core}'`)
const over = []
for (const [name, file, limit] of GATES) {
  const size = (await gzip(`export * from '${core}'; export * from '${file}'`)) - base
  console.log(`${name}: ${size} B over the core (limit ${limit} B)`)
  if (size > Number(limit)) over.push(`  ${name}: ${size} B > ${limit} B`)
}
if (over.length) {
  console.error(`Over its limit (gzip over the core):\n${over.join('\n')}`)
  process.exit(1)
}
