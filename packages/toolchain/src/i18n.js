// @qatjs/core/i18n in the toolchain (Phase 9a B4, additions §6.4): the catalogs (locales/<locale>.json, the
// D177 convention) as the compiler's keys (QX-I18N-MISSING-KEY, QX-I18N-BARE-TEXT), i18n.d.ts so
// `t()`'s keys and params are typed, and `qatjs i18n extract`, which writes the keys the app uses and a
// locale lacks into every locale file, with TODO values.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { argsOf, compileDictionary, compileMessage } from './icu.js'
import { readLocales } from './bundle/locale.js'
import { stamp } from '@qatjs/schemas'

/**
 * The source locale: the language a default text, `t('key', 'Default')`, is written in — index.html's
 * `<html lang>` (a convention, no setting), else en, else the first locale.
 */
export function sourceLocale(/** @type {string} */ root, /** @type {string[]} */ locales) {
  const html = join(root, 'index.html')
  const lang = existsSync(html) ? /<html[^>]*\slang=["']?([\w-]+)/i.exec(readFileSync(html, 'utf8'))?.[1] : null
  return lang && locales.includes(lang) ? lang : locales.includes('en') ? 'en' : locales[0]
}

/**
 * A bundle's catalogs in one piece (the server entry, the recording build): every locale's messages,
 * ICU compiled, pushed on the chunks' protocol (D177) as data: URLs, then `@qatjs/core/i18n` ready in the
 * default locale (en, else the first). '' without locales/. Module code with top-level await: the
 * app's modules are imported after it.
 */
export function i18nPrelude(/** @type {string} */ root) {
  const dicts = readLocales(root)
  if (!dicts) return ''
  const files = Object.fromEntries(Object.entries(dicts).map(([l, d]) => [l, ['data:application/json;base64,' + Buffer.from(JSON.stringify(stamp('messages', { locale: l, messages: compileDictionary(d).messages }))).toString('base64'), '']]))
  const first = Object.keys(dicts).includes('en') ? null : Object.keys(dicts)[0]
  return `await (globalThis.__qat_i18n ||= []).push([import.meta.url, ${JSON.stringify(files)}])\nconst __i18n = await import('@qatjs/core/i18n')\nawait __i18n.ready\n${first ? `await __i18n.setLocale(${JSON.stringify(first)})\n` : ''}`
}

/** the compiler's `i18n` option: each locale's keys, and the source locale's messages; undefined without locales/ */
export function i18nKeys(/** @type {string} */ root) {
  const dicts = readLocales(root)
  if (!dicts) return undefined
  const source = sourceLocale(root, Object.keys(dicts))
  return { keys: Object.fromEntries(Object.entries(dicts).map(([l, d]) => [l, Object.keys(d).sort()])), source: { locale: source, messages: dicts[source] } }
}

/**
 * QX-I18N-UNTRANSLATED (14 D, quick-start Q14): a message still `TODO` — what `qatjs i18n extract`
 * writes into every locale but the source one — would show its users "TODO". A warning per key, at
 * its line of locales/<locale>.json; package.json#qat.lint's `i18n-untranslated` sets its level.
 * @param {string} root
 * @param {Record<string, string>} [lint]
 * @returns {{ file: string, line: number, col: number, endLine: number, endCol: number, start: number, end: number, code: string, severity: 'warning' | 'error', message: string }[]}
 */
export function checkUntranslated(root, lint = {}) {
  const level = lint['i18n-untranslated']
  const dicts = level === 'off' ? null : readLocales(root)
  if (!dicts) return []
  const source = sourceLocale(root, Object.keys(dicts))
  const out = []
  for (const [locale, d] of Object.entries(dicts)) {
    if (locale === source) continue
    const todo = Object.keys(d).filter((k) => d[k] === 'TODO')
    if (!todo.length) continue
    const file = `locales/${locale}.json`
    const lines = readFileSync(join(root, file), 'utf8').split('\n')
    for (const key of todo) {
      // (the line that holds the key — flat, `"cart.title": "TODO"` — or, nested, its last part)
      const on = (/** @type {string} */ k) => lines.findIndex((l) => l.includes(JSON.stringify(k) + ':') && l.includes('"TODO"'))
      const i = Math.max(0, on(key) >= 0 ? on(key) : on(/** @type {string} */ (key.split('.').at(-1))))
      const col = Math.max(1, (lines[i] ?? '').indexOf('"TODO"') + 1)
      out.push({ file, line: i + 1, col, endLine: i + 1, endCol: col + 6, start: 0, end: 0, code: 'QX-I18N-UNTRANSLATED', severity: /** @type {'warning' | 'error'} */ (level === 'error' ? 'error' : 'warning'), message: `'${key}' is not translated into ${locale} yet: its message is "TODO", which its users would read` })
    }
  }
  return out
}

/**
 * QX-I18N-SYNTAX and QX-I18N-LOCALE-NAME (D356). A message ICU cannot read (`{count, plural, one
 * {# item}}` with no `other`, an unclosed brace, a style not known here) or that is no text was
 * compiled as its own source and shown to its users so, and no command said a word: an error at
 * its line of locales/<locale>.json. A file of locales/ that is not named as a locale is (az_AZ.json:
 * az-AZ.json) is not read, and is said.
 * @param {string} root
 * @returns {ReturnType<typeof checkUntranslated>}
 */
export function checkMessages(root) {
  /** @type {ReturnType<typeof checkUntranslated>} */ const out = []
  const dir = join(root, 'locales')
  if (!existsSync(dir)) return out
  const dicts = readLocales(root) ?? {}
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.json') && !(f.slice(0, -5) in dicts)).sort())
    out.push({ file: `locales/${f}`, line: 1, col: 1, endLine: 1, endCol: 1, start: 0, end: 0, code: 'QX-I18N-LOCALE-NAME', severity: 'warning', message: `locales/${f} is not read: a locale's file is named as the locale is written, with a hyphen (${f.slice(0, -5).replace(/_/g, '-')}.json)` })
  for (const [locale, d] of Object.entries(dicts)) {
    const { errors } = compileDictionary(d)
    if (!errors.length) continue
    const file = `locales/${locale}.json`
    const lines = readFileSync(join(root, file), 'utf8').split('\n')
    for (const { key, message } of errors) {
      const on = (/** @type {string} */ k) => lines.findIndex((l) => l.includes(JSON.stringify(k) + ':'))
      const i = Math.max(0, on(key) >= 0 ? on(key) : on(/** @type {string} */ (key.split('.').at(-1))))
      const col = Math.max(1, (lines[i] ?? '').search(/\S/) + 1)
      out.push({ file, line: i + 1, col, endLine: i + 1, endCol: (lines[i] ?? '').length + 1, start: 0, end: 0, code: 'QX-I18N-SYNTAX', severity: 'error', message: message.replace(/^QX-I18N-SYNTAX /, '') })
    }
  }
  return out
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
  const text = `// Written by qat (from locales/*.json): the keys t() accepts and the params each message takes. Do not edit.\nexport {}\ndeclare module '@qatjs/core/i18n' {\n  interface Messages {\n${[...keys].sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, a]) => line(k, a)).join('\n')}\n  }\n}\n`
  const file = join(root, 'i18n.d.ts')
  if (existsSync(file) && readFileSync(file, 'utf8') === text) return false
  writeFileSync(file, text)
  return true
}

/**
 * `qatjs i18n extract`: the literal keys of `t()` (@qatjs/core/i18n's) in the app's components, from the
 * compiler's facts; each locale file gets the ones it lacks, valued "TODO" — or, in the source
 * locale, the call's default text (`t('key', 'Default')`); `defaults`: a default that differs from
 * the source locale's message replaces it (nested files stay nested).
 * @param {string} root @param {{ files: string[], compile: (src: string, file: string) => { meta: any }, defaults?: boolean }} o
 */
export function extract(root, o) {
  const dicts = readLocales(root)
  if (!dicts) throw new Error('qatjs i18n extract: no locales/ (create locales/en.json first)')
  const source = sourceLocale(root, Object.keys(dicts))
  /** @type {Set<string>} */ const used = new Set()
  /** @type {Map<string, string>} the default text of each key, as written at its first call */ const fallbacks = new Map()
  for (const f of o.files)
    for (const m of o.compile(readFileSync(f, 'utf8'), f).meta?.facts?.messages ?? []) {
      if (!m.key) continue
      used.add(m.key)
      if (typeof m.fallback === 'string' && !fallbacks.has(m.key)) fallbacks.set(m.key, m.fallback)
    }
  /** @type {Record<string, string[]>} */ const added = {}
  /** @type {string[]} */ const replaced = []
  for (const name of readdirSync(join(root, 'locales')).filter((f) => f.endsWith('.json'))) {
    const l = name.slice(0, -5)
    if (!dicts[l]) continue
    const missing = [...used].filter((k) => !(k in dicts[l])).sort()
    const stale = l === source && o.defaults ? [...fallbacks].filter(([k, v]) => k in dicts[l] && dicts[l][k] !== v).map(([k]) => k) : []
    if (!missing.length && !stale.length) continue
    const file = join(root, 'locales', name)
    const text = readFileSync(file, 'utf8')
    const data = JSON.parse(text)
    const nested = Object.values(data).some((v) => v && typeof v === 'object' && !Array.isArray(v))
    for (const k of [...missing, ...stale]) {
      const value = l === source && fallbacks.has(k) ? /** @type {string} */ (fallbacks.get(k)) : 'TODO'
      if (!nested) data[k] = value
      else {
        const path = k.split('.')
        let at = data
        for (const p of path.slice(0, -1)) at = at[p] = at[p] && typeof at[p] === 'object' ? at[p] : {}
        at[path[path.length - 1]] = value
      }
    }
    writeFileSync(file, JSON.stringify(data, null, /^\{\n(\t| +)/.exec(text)?.[1] ?? 2) + '\n')
    if (missing.length) added[l] = missing
    replaced.push(...stale)
  }
  return { used: [...used].sort(), added, replaced, source }
}
