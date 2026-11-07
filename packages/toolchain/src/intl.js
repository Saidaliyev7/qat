// qat/ui's language modules (D241): @qatjs/ui/intl-<lang> gives qat/ui's dates the names a browser's
// Intl lacks (Chromium's reduced ICU answers az with the root locale). A module that reads the
// registry (`__qat_intl`) gets the import of each one the app is configured for — locales/<l>.json
// or <html lang> — and no other app pays for it. Convention, no setting.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

/** the languages qat/ui has a module for */
export const INTL = ['az']

/** the app's configured languages that have one: from locales/<l>.json and index.html's <html lang> */
export function intlLocales(/** @type {string} */ root) {
  const dir = join(root, 'locales')
  const html = join(root, 'index.html')
  const langs = [
    ...(existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)) : []),
    ...(existsSync(html) ? [/<html[^>]*\slang=["']?([\w-]+)/i.exec(readFileSync(html, 'utf8'))?.[1] ?? ''] : []),
  ].map((l) => l.split('-')[0].toLowerCase())
  return INTL.filter((l) => langs.includes(l))
}

/**
 * `code` with each language's loader (@qatjs/ui/intl-load-<lang>), when it reads the registry (at the
 * end, so a source map's lines stay). The loader brings the words only to a page in that language
 * (10b B1, D284; D241 imported them always): awaited on such a page before the module runs, loaded
 * when a page switches to it later. A page in another language pays a few bytes, once.
 */
export const intlImports = (/** @type {string} */ code, /** @type {string[]} */ langs) =>
  langs.length && code.includes('__qat_intl') ? `${code}\n${langs.map((l) => `import '@qatjs/ui/intl-load-${l}';`).join('\n')}\n` : code
