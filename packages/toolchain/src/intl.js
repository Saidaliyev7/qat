// qat/ui's language modules (D241): @qat/ui/intl-<lang> gives qat/ui's dates the names a browser's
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

/** `code` with the import of each language module, when it reads the registry (at the end: imports hoist, and a source map's lines stay) */
export const intlImports = (/** @type {string} */ code, /** @type {string[]} */ langs) =>
  langs.length && code.includes('__qat_intl') ? `${code}\n${langs.map((l) => `import '@qat/ui/intl-${l}';`).join('\n')}\n` : code
