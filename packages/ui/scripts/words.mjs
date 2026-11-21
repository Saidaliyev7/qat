// qat/ui's own words (9c B1): every say('key', 'English') in the components, written to
// intl/en.js — the catalog a translation starts from (intl/az.js has each key in Azerbaijani).
// The components carry their English themselves, so no app imports this module for English.
//
//   node scripts/words.mjs           write intl/en.js
//   node scripts/words.mjs --check   exit 1 if it is not up to date
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const here = join(import.meta.dirname, '..')
// (across lines too: the formatter breaks a long call after its parenthesis)
const SAY = /\bsay\(\s*'(\w+)',\s*(?:'((?:[^'\\]|\\.)*)'|"((?:[^"\\]|\\.)*)")/g

/** each key's English, from the .qx components (a key said twice must say the same) */
export function words() {
  /** @type {Record<string, string>} */ const out = {}
  const dir = join(here, 'components')
  for (const folder of readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()))
    for (const f of readdirSync(join(dir, folder.name)).filter((f) => f.endsWith('.qx')))
      for (const m of readFileSync(join(dir, folder.name, f), 'utf8').matchAll(SAY)) {
        const text = m[2] !== undefined ? m[2].replace(/\\'/g, "'") : m[3].replace(/\\"/g, '"')
        if (out[m[1]] !== undefined && out[m[1]] !== text) throw new Error(`say('${m[1]}'): "${out[m[1]]}" and "${text}"`)
        out[m[1]] = text
      }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1)))
}

export const source = (/** @type {Record<string, string>} */ w) => `// @qatjs/ui/intl-en: qat/ui's own words in English, written by scripts/words.mjs from the components'
// say() calls. Do not edit. The components carry this English themselves: no app imports this
// module to get it. It is the catalog a translation starts from — a language registers its words
// as globalThis.__qat_intl.<lang>.words, as @qatjs/ui/intl-az does.
/** @type {Record<string, string>} */
export const words = {
${Object.entries(w).map(([k, v]) => `  ${k}: ${JSON.stringify(v)},`).join('\n')}
}
export default { words }
`

if (import.meta.url === `file://${process.argv[1]}`) {
  const file = join(here, 'intl/en.js')
  const text = source(words())
  if (process.argv.includes('--check')) {
    if (readFileSync(file, 'utf8') !== text) (console.error('intl/en.js is out of date: node scripts/words.mjs'), process.exit(1))
  } else writeFileSync(file, text)
}
