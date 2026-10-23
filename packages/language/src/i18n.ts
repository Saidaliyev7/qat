/**
 * `qat/i18n` in the editor (Phase 9a B4): after each `t('key')` an inlay hint with the source
 * locale's text (index.html's `lang`, ≤ 24 characters), and on hover every locale's text in a
 * table — a missing one marked — each linked to its line in locales/<locale>.json.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

interface Catalog {
  /** the dotted key → its raw message */
  messages: Map<string, string>
  /** the dotted key → its 1-based line in the file */
  lines: Map<string, number>
  file: string
}
interface Catalogs {
  at: string
  source: string
  locales: Map<string, Catalog>
}

/** a catalog's keys, values and lines (nested objects as dotted keys), from its text */
export function catalogOf(text: string, file: string): Catalog {
  const messages = new Map<string, string>()
  const lines = new Map<string, number>()
  const walk = (o: Record<string, unknown>, prefix: string) => {
    for (const [k, v] of Object.entries(o)) {
      if (k === '$schema' || k === '$comment') continue
      if (v && typeof v === 'object' && !Array.isArray(v)) walk(v as Record<string, unknown>, prefix + k + '.')
      else if (typeof v === 'string') messages.set(prefix + k, v)
    }
  }
  walk(JSON.parse(text), '')
  // (each key's line: its segments found in order, a nested one after its parent's)
  for (const key of messages.keys()) {
    let at = 0
    for (const seg of key.split('.')) {
      const i = text.indexOf(JSON.stringify(seg) + ':', at) >= 0 ? text.indexOf(JSON.stringify(seg) + ':', at) : text.indexOf(JSON.stringify(seg), at)
      if (i < 0) break
      at = i
    }
    lines.set(key, text.slice(0, at).split('\n').length)
  }
  return { messages, lines, file }
}

const cache = new Map<string, Catalogs>()
/** the workspace's catalogs (locales/*.json), reread when one changes */
export function catalogs(root: string): Catalogs | null {
  const dir = join(root, 'locales')
  if (!existsSync(dir)) return null
  const files = readdirSync(dir).filter((f) => /^[A-Za-z]{2,3}(-[A-Za-z0-9]+)*\.json$/.test(f)).sort()
  if (!files.length) return null
  const at = files.map((f) => f + statSync(join(dir, f)).mtimeMs).join()
  const hit = cache.get(root)
  if (hit?.at === at) return hit
  const locales = new Map<string, Catalog>()
  for (const f of files)
    try {
      locales.set(f.slice(0, -5), catalogOf(readFileSync(join(dir, f), 'utf8'), join(dir, f)))
    } catch {}
  const html = join(root, 'index.html')
  const lang = existsSync(html) ? /<html[^>]*\slang=["']?([\w-]+)/i.exec(readFileSync(html, 'utf8'))?.[1] : undefined
  const names = [...locales.keys()]
  const source = lang && locales.has(lang) ? lang : locales.has('en') ? 'en' : names[0]
  const c = { at, source, locales }
  cache.set(root, c)
  return c
}

/** `t('key')` calls of `t` imported from 'qat/i18n' in a document: the key and where its literal ends */
export function tCalls(text: string): { key: string; start: number; end: number }[] {
  const imp = /import\s*\{([^}]*)\}\s*from\s*['"]qat\/i18n['"]/.exec(text)
  const local = imp && /(?:^|,)\s*t(?:\s+as\s+(\w+))?\s*(?:,|$)/.exec(imp[1].trim())
  if (!local) return []
  const name = local[1] ?? 't'
  const out: { key: string; start: number; end: number }[] = []
  for (const m of text.matchAll(new RegExp(`(?<![\\w$.])${name}\\(\\s*(['"])([^'"\\n]+)\\1`, 'g'))) out.push({ key: m[2], start: m.index!, end: m.index! + m[0].length })
  return out
}

const short = (s: string, n = 24) => (s.length > n ? s.slice(0, n - 1) + '…' : s)

/** the inlay hints of a document: after each key, the source locale's text (or that it is missing) */
export function i18nHints(root: string, text: string) {
  const c = catalogs(root)
  if (!c) return []
  const src = c.locales.get(c.source)
  return tCalls(text).map((call) => {
    const m = src?.messages.get(call.key)
    return { offset: call.end, label: m === undefined ? `missing in ${c.source}` : `${c.source}: ${short(m.replace(/\s+/g, ' '))}` }
  })
}

/** the hover of a key at `offset`: every locale's text, a missing one marked, each linked to its line */
export function i18nHover(root: string, text: string, offset: number) {
  const c = catalogs(root)
  if (!c) return null
  const call = tCalls(text).find((x) => offset >= x.start && offset <= x.end)
  if (!call) return null
  const esc = (s: string) => s.replace(/\|/g, '\\|').replace(/\n/g, ' ')
  const rows = [...c.locales].map(([l, cat]) => {
    const m = cat.messages.get(call.key)
    const link = `[locales/${l}.json${m === undefined ? '' : ':' + cat.lines.get(call.key)}](${pathToFileURL(cat.file).href}${m === undefined ? '' : '#L' + cat.lines.get(call.key)})`
    return `| ${l}${l === c.source ? ' (source)' : ''} | ${m === undefined ? '**missing**' : esc(m)} | ${link} |`
  })
  return { key: call.key, markdown: `**t('${call.key}')**\n\n| locale | text | catalog |\n|---|---|---|\n${rows.join('\n')}` }
}
