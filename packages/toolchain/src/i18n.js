// qat/i18n in the toolchain (Phase 9a B4, additions §6.4): the catalogs (locales/<locale>.json, the
// D177 convention) as the compiler's keys (QX-I18N-MISSING-KEY, QX-I18N-BARE-TEXT), i18n.d.ts so
// `t()`'s keys and params are typed, and `qat i18n extract`, which writes the keys the app uses and a
// locale lacks into every locale file, with TODO values.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { argsOf, compileMessage } from './icu.js'
import { readLocales } from './bundle/locale.js'

/** the compiler's `i18n` option: each locale's keys; undefined without locales/ */
export function i18nKeys(/** @type {string} */ root) {
  const dicts = readLocales(root)
  return dicts ? { keys: Object.fromEntries(Object.entries(dicts).map(([l, d]) => [l, Object.keys(d).sort()])) } : undefined
}

/** i18n.d.ts: every key of the catalogs, with the params its messages take (written when it changes) */
export function writeI18nTypes(/** @type {string} */ root) {
  const dicts = readLocales(root)
  if (!dicts) return false
  /** @type {Map<string, Record<string, string>>} */ const keys = new Map()
  for (const d of Object.values(dicts))
    for (const [k, v] of Object.entries(d)) {
      /** @type {Record<string, string>} */ let args = {}
      try {
        if (typeof v === 'string') args = argsOf(compileMessage(v, k))
      } catch {}
      keys.set(k, { ...(keys.get(k) ?? {}), ...args })
    }
  const line = (/** @type {string} */ k, /** @type {Record<string, string>} */ a) => `    ${JSON.stringify(k)}: ${Object.keys(a).length ? `{ ${Object.entries(a).map(([n, t]) => `${/^[A-Za-z_$][\w$]*$/.test(n) ? n : JSON.stringify(n)}: ${t}`).join('; ')} }` : 'void'}`
  const text = `// Written by qat (from locales/*.json): the keys t() accepts and the params each message takes. Do not edit.\nexport {}\ndeclare module 'qat/i18n' {\n  interface Messages {\n${[...keys].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, a]) => line(k, a)).join('\n')}\n  }\n}\n`
  const file = join(root, 'i18n.d.ts')
  if (existsSync(file) && readFileSync(file, 'utf8') === text) return false
  writeFileSync(file, text)
  return true
}

/**
 * `qat i18n extract`: the literal keys of `t()` (qat/i18n's) in the app's components, from the
 * compiler's facts; each locale file gets the ones it lacks, valued "TODO" (nested files nested).
 * @param {string} root @param {{ files: string[], compile: (src: string, file: string) => { meta: any } }} o
 */
export function extract(root, o) {
  const dicts = readLocales(root)
  if (!dicts) throw new Error('qat i18n extract: no locales/ (create locales/en.json first)')
  /** @type {Set<string>} */ const used = new Set()
  for (const f of o.files) for (const m of o.compile(readFileSync(f, 'utf8'), f).meta?.facts?.messages ?? []) if (m.key) used.add(m.key)
  /** @type {Record<string, string[]>} */ const added = {}
  for (const name of readdirSync(join(root, 'locales')).filter((f) => f.endsWith('.json'))) {
    const l = name.slice(0, -5)
    if (!dicts[l]) continue
    const missing = [...used].filter((k) => !(k in dicts[l])).sort()
    if (!missing.length) continue
    const file = join(root, 'locales', name)
    const text = readFileSync(file, 'utf8')
    const data = JSON.parse(text)
    const nested = Object.values(data).some((v) => v && typeof v === 'object' && !Array.isArray(v))
    for (const k of missing) {
      if (!nested) data[k] = 'TODO'
      else {
        const path = k.split('.')
        let at = data
        for (const p of path.slice(0, -1)) at = at[p] = at[p] && typeof at[p] === 'object' ? at[p] : {}
        at[path[path.length - 1]] = 'TODO'
      }
    }
    writeFileSync(file, JSON.stringify(data, null, /^\{\n(\t| +)/.exec(text)?.[1] ?? 2) + '\n')
    added[l] = missing
  }
  return { used: [...used].sort(), added }
}
