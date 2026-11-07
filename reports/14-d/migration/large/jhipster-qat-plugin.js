// By hand (qat migrate named it: angular.json's esbuild plugins): build-plugins/i18n-esbuild.ts and
// define-esbuild.ts as one Rollup plugin, for package.json#qat.plugins. `i18n/<lang>.json` is the
// merge of i18n/<lang>/*.json; __VERSION__, SERVER_API_URL and I18N_HASH are defined.
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const dir = join(import.meta.dirname, '../src/main/webapp/i18n')
const merge = (a, b) => {
  for (const [k, v] of Object.entries(b)) a[k] = v && typeof v === 'object' && !Array.isArray(v) && a[k] && typeof a[k] === 'object' ? merge(a[k], v) : v
  return a
}
const language = (lang) => readdirSync(join(dir, lang)).filter((f) => f.endsWith('.json')).sort().reduce((out, f) => merge(out, JSON.parse(readFileSync(join(dir, lang, f), 'utf8'))), {})
const hash = () => createHash('md5').update(readdirSync(dir, { recursive: true }).filter((f) => String(f).endsWith('.json')).sort().map((f) => readFileSync(join(dir, String(f)), 'utf8')).join('\n')).digest('hex')

export default function jhipster() {
  return {
    name: 'jhipster',
    resolveId: (id) => (/^i18n\/[\w-]+\.json$/.test(id) ? '\0' + id : null),
    load(id) {
      const m = /^\0i18n\/([\w-]+)\.json$/.exec(id)
      return m ? JSON.stringify(language(m[1])) : null
    },
    transform(code, id) {
      if (id.includes('node_modules') || !/\b(__VERSION__|SERVER_API_URL|I18N_HASH)\b/.test(code)) return null
      return code.replace(/\b__VERSION__\b/g, JSON.stringify(process.env.APP_VERSION ?? 'unknown')).replace(/\bSERVER_API_URL\b/g, "''").replace(/\bI18N_HASH\b/g, JSON.stringify(hash()))
    },
  }
}
