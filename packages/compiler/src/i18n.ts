/**
 * `@qatjs/core/i18n` checks (Phase 9a B4, additions §6.4), on when the app has `locales/`:
 * - QX-I18N-MISSING-KEY: `t('key')` (`t` from '@qatjs/core/i18n', a literal key) that a configured locale
 *   lacks — an error naming each locale;
 * - QX-I18N-BARE-TEXT: a JSX text node with a letter in it, outside an element marked `i18n-ignore`
 *   (and `<style>`, `<script>`, `<code>`, `<pre>`) — a warning.
 * The `i18n-ignore` attribute is a compile-time mark: it never reaches the output.
 */
import { type Node, walk } from './ast'
import { type Diagnostic, diag } from './diagnostics'

export interface I18nKeys {
  /** each configured locale's keys (locales/<locale>.json, flattened) */
  keys: Record<string, readonly string[]>
  /** the source locale (index.html's `lang`) and its messages: what a default text is compared with */
  source?: { locale: string; messages: Record<string, unknown> }
}

const IGNORE_TAGS = new Set(['style', 'script', 'code', 'pre'])
const tagName = (el: Node) => (el.openingElement?.name?.type === 'JSXIdentifier' ? el.openingElement.name.name : '')
const marked = (el: Node) => el.openingElement?.attributes?.some((a: Node) => a.type === 'JSXAttribute' && a.name?.type === 'JSXIdentifier' && a.name.name === 'i18n-ignore')

/** `t('key')` calls of `t` imported from '@qatjs/core/i18n': the literal and its node */
export function tUses(program: Node): { key: string; node: Node; fallback?: Node }[] {
  const locals = new Set<string>()
  for (const s of program.body as Node[])
    if (s.type === 'ImportDeclaration' && s.source.value === '@qatjs/core/i18n')
      for (const sp of s.specifiers ?? []) if (sp.type === 'ImportSpecifier' && (sp.imported.name ?? sp.imported.value) === 't') locals.add(sp.local.name)
  if (!locals.size) return []
  const out: { key: string; node: Node; fallback?: Node }[] = []
  walk(program, (n) => {
    if (n.type !== 'CallExpression' || n.callee.type !== 'Identifier' || !locals.has(n.callee.name)) return
    const a = n.arguments[0]
    const d = n.arguments[1]
    if (a?.type === 'Literal' && typeof a.value === 'string') out.push({ key: a.value, node: a, ...(d?.type === 'Literal' && typeof d.value === 'string' ? { fallback: d } : {}) })
  })
  return out
}

export function i18nDiagnostics(program: Node, src: string, file: string, i18n: I18nKeys): Diagnostic[] {
  const out: Diagnostic[] = []
  const locales = Object.keys(i18n.keys)
  const sets = Object.fromEntries(locales.map((l) => [l, new Set(i18n.keys[l])]))
  for (const { key, node, fallback } of tUses(program)) {
    // a default text that the source locale's catalog has otherwise (QX-I18N-DEFAULT-DRIFT)
    const src0 = i18n.source
    const current = src0?.messages[key]
    if (fallback && src0 && typeof current === 'string' && current.trim() !== String(fallback.value).trim())
      out.push(diag('QX-I18N-DEFAULT-DRIFT', src, file, fallback.start, fallback.end, { key, text: String(fallback.value), locale: src0.locale, current }))
    const missing = locales.filter((l) => !sets[l].has(key))
    if (!missing.length) continue
    const where = missing.length === locales.length ? `every locale (${locales.map((l) => `locales/${l}.json`).join(', ')}): add it, or run \`qatjs i18n extract\`` : missing.map((l) => `locales/${l}.json`).join(', ')
    out.push(diag('QX-I18N-MISSING-KEY', src, file, node.start, node.end, { key, where }))
  }
  // bare text: JSX text with a letter, outside i18n-ignore and the elements whose text is not prose
  const skip: { start: number; end: number }[] = []
  walk(program, (n) => {
    if (n.type === 'JSXElement' && (marked(n) || IGNORE_TAGS.has(tagName(n)))) return void skip.push({ start: n.start, end: n.end })
    if (n.type !== 'JSXText' || !/\p{L}/u.test(n.value) || skip.some((s) => n.start >= s.start && n.end <= s.end)) return
    const text = n.value.trim().replace(/\s+/g, ' ')
    const lead = n.value.length - n.value.trimStart().length
    out.push(diag('QX-I18N-BARE-TEXT', src, file, n.start + lead, n.start + lead + n.value.trim().length, { text: text.length > 40 ? text.slice(0, 39) + '…' : text }))
  })
  return out
}

/** remove `i18n-ignore` from every element (a mark for the check, not an attribute of the page) */
export function stripI18nIgnore(program: Node) {
  walk(program, (n) => {
    if (n.type !== 'JSXOpeningElement' || !n.attributes?.length) return
    const i = n.attributes.findIndex((a: Node) => a.type === 'JSXAttribute' && a.name?.type === 'JSXIdentifier' && a.name.name === 'i18n-ignore')
    if (i >= 0) n.attributes.splice(i, 1)
  })
}
