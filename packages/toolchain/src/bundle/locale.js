// Locale-split chunks in `qatjs compress` (additions §6.2.1; the mechanism of Phase 7, which Phase 9's
// @qatjs/core/i18n binds): instead of one dictionary per locale, each chunk gets the messages its own
// modules ask for, one small file per locale, loaded for the active locale only.
//
// - The dictionary is the convention `locales/<locale>.json` at the app root (flat keys, or nested
//   objects read as dotted keys). Without that folder nothing changes.
// - A `t()`-shaped call is a call of an imported `t` (the compiler's facts): `t('cart.title')` asks
//   for that key, `t(\`nav.${k}\`)` for every key under `nav.`, any other argument for every key
//   (the reader cannot follow it: that chunk gets the whole dictionary, and --analyze says why).
// - Each chunk with keys gets `assets/i18n/<chunk>.<locale>-<hash>.json` per locale (schema
//   https://qat.dev/schema/messages/v1.json: `{ locale, messages }`) and, first in the chunk,
//
//     await (globalThis.__qat_i18n ||= []).push([import.meta.url, { en: [url, integrity], az: … }])
//
//   The protocol for a helper (the fixture's, @qatjs/core/i18n's): until one installs itself the array
//   collects the entries; a helper takes them, and replaces it with `{ push(entry) }`, which fetches
//   the active locale's file (with its SRI hash) and returns a promise of it. A route's chunk is
//   evaluated after its messages have arrived; switching locale fetches the other locale's file of
//   every chunk loaded so far, and nothing else.
// - `dist/i18n.json` (schema https://qat.dev/schema/i18n/v1.json) lists, per route and locale, the
//   message files the route loads: a server picks the locale from `Accept-Language` (`negotiate`)
//   and can preload them. Keys a locale lacks are listed there too.
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { stamp } from '@qatjs/schemas'
import { toURLPath } from '../paths.js'
import { compileDictionary } from '../icu.js'

const hash8 = (/** @type {string} */ s) => createHash('sha256').update(s).digest('base64url').slice(0, 8)
const sri = (/** @type {string} */ s) => 'sha384-' + createHash('sha384').update(s).digest('base64')

/** nested objects as dotted keys */
function flatten(/** @type {any} */ o, /** @type {string} */ prefix = '', /** @type {Record<string, unknown>} */ out = {}) {
  for (const [k, v] of Object.entries(o)) {
    if (k === '$schema') continue
    if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, prefix + k + '.', out)
    else out[prefix + k] = v
  }
  return out
}

/**
 * The app's dictionaries (locales/*.json), or null.
 * @param {string} root
 * @returns {Record<string, Record<string, unknown>> | null}
 */
export function readLocales(root) {
  const dir = join(root, 'locales')
  if (!existsSync(dir)) return null
  const files = readdirSync(dir).filter((f) => /^[A-Za-z]{2,3}(-[A-Za-z0-9]+)*\.json$/.test(f)).sort()
  if (!files.length) return null
  return Object.fromEntries(files.map((f) => [f.slice(0, -5), flatten(JSON.parse(readFileSync(join(dir, f), 'utf8')))]))
}

/**
 * The best of `available` for an `Accept-Language` header (BCP 47 prefix match by quality), or
 * `fallback`.
 * @param {string | null | undefined} header
 * @param {string[]} available
 * @param {string} [fallback]
 */
export function negotiate(header, available, fallback = available[0]) {
  const wanted = String(header ?? '')
    .split(',')
    .map((part, i) => {
      const [tag, ...params] = part.trim().split(';')
      const q = params.map((p) => /^\s*q=([\d.]+)/.exec(p)?.[1]).find(Boolean)
      return { tag: tag.trim().toLowerCase(), q: q === undefined ? 1 : Number(q), i }
    })
    .filter((w) => w.tag && w.q > 0)
    .sort((a, b) => b.q - a.q || a.i - b.i)
  const lower = available.map((a) => a.toLowerCase())
  for (const w of wanted) {
    if (w.tag === '*') return fallback
    const exact = lower.indexOf(w.tag)
    if (exact >= 0) return available[exact]
    const base = w.tag.split('-')[0]
    const near = lower.findIndex((a) => a === base || a.split('-')[0] === base)
    if (near >= 0) return available[near]
  }
  return fallback
}

/**
 * @param {string} root
 * @param {{ compiled: Map<string, any> }} build
 */
export async function localePlan(root, { compiled }) {
  const dicts = readLocales(root)
  /** @type {Record<string, Record<string, unknown>>} each locale's messages, ICU compiled */
  const icu = Object.fromEntries(Object.entries(dicts ?? {}).map(([l, d]) => [l, compileDictionary(d).messages]))
  if (!dicts) return null
  const locales = Object.keys(dicts)
  const all = [...new Set(locales.flatMap((l) => Object.keys(dicts[l])))].sort()
  const { moduleBundleFacts } = await import('@qatjs/compiler')
  /** @type {Map<string, { keys: Set<string>, why: string | null }>} module → the keys it asks for */
  const asks = new Map()
  /** @type {Map<string, { files: Record<string, { name: string, text: string, integrity: string }>, keys: string[], why: string | null }>} chunk (by its modules) → its message files */
  const byChunk = new Map()
  const chunkKey = (/** @type {any} */ c) => c.moduleIds.join('\n')

  return {
    locales,
    plugin: {
      name: 'qat:locale',
      transform(/** @type {string} */ code, /** @type {string} */ id) {
        const file = id.split('?')[0]
        if (id.startsWith('\0') || file.includes('node_modules') || !/\.(m?[jt]sx?|qx)$/.test(file) || !/\bt\b/.test(code)) return null
        const c = compiled.get(file)
        const facts = c ? c.meta.facts : moduleBundleFacts(file, code)
        if (!facts?.messages.length) return null
        const keys = new Set()
        let why = null
        for (const m of facts.messages) {
          if (m.key !== null) keys.add(m.key)
          else if (m.prefix) for (const k of all) k.startsWith(m.prefix) && keys.add(k)
          else {
            why ??= `t() with a key that is not a literal in ${toURLPath(relative(root, file))}`
            for (const k of all) keys.add(k)
          }
        }
        asks.set(file, { keys, why })
        return null
      },
      renderChunk(/** @type {string} */ code, /** @type {any} */ chunk) {
        const mine = chunk.moduleIds.map((/** @type {string} */ m) => asks.get(m.split('?')[0])).filter(Boolean)
        if (!mine.length) return null
        const keys = [...new Set(mine.flatMap((/** @type {any} */ a) => [...a.keys]))].sort()
        /** @type {Record<string, { name: string, text: string, integrity: string }>} */
        const files = {}
        for (const l of locales) {
          // (ICU compiled here, Phase 9a B4: @qatjs/core/i18n walks the result, it has no parser)
          const messages = Object.fromEntries(keys.filter((k) => k in icu[l]).map((k) => [k, icu[l][k]]))
          const text = JSON.stringify(stamp('messages', { locale: l, messages }))
          files[l] = { name: `i18n/${chunk.name}.${l}-${hash8(text)}.json`, text, integrity: sri(text) }
        }
        byChunk.set(chunkKey(chunk), { files, keys, why: mine.map((/** @type {any} */ a) => a.why).find(Boolean) ?? null })
        const entry = Object.fromEntries(locales.map((l) => [l, ['./' + files[l].name, files[l].integrity]]))
        return `await (globalThis.__qat_i18n ||= []).push([import.meta.url, ${JSON.stringify(entry)}]);\n` + code
      },
    },
    /**
     * the message files, next to the chunks (dist/assets/i18n/)
     * @param {string} outDir
     */
    write(outDir) {
      mkdirSync(join(outDir, 'assets/i18n'), { recursive: true })
      for (const c of byChunk.values()) for (const f of Object.values(c.files)) writeFileSync(join(outDir, 'assets', f.name), f.text)
    },
    /**
     * dist/i18n.json: per chunk and per route, each locale's message files; the keys each locale lacks
     * @param {string} outDir
     * @param {any[]} chunks (the build's output chunks)
     * @param {{ path: string, files: string[] }[]} routes (each route's chunk files)
     */
    manifest(outDir, chunks, routes) {
      /** @type {Record<string, any>} */
      const perChunk = {}
      for (const c of chunks) {
        const m = byChunk.get(chunkKey(c))
        if (m) perChunk['assets/' + c.fileName] = { keys: m.keys.length, ...(m.why ? { whole: m.why } : {}), files: Object.fromEntries(locales.map((l) => [l, 'assets/' + m.files[l].name])) }
      }
      const used = new Set([...byChunk.values()].flatMap((c) => c.keys))
      const report = stamp('i18n', {
        locales,
        chunks: perChunk,
        routes: Object.fromEntries(routes.map((r) => [r.path, Object.fromEntries(locales.map((l) => [l, r.files.map((f) => perChunk['assets/' + f]?.files[l]).filter(Boolean)]))])),
        missing: Object.fromEntries(locales.map((l) => [l, [...used].filter((k) => !(k in dicts[l])).sort()]).filter(([, ks]) => ks.length)),
      })
      writeFileSync(join(outDir, 'i18n.json'), JSON.stringify(report, null, 2) + '\n')
      return report
    },
  }
}
