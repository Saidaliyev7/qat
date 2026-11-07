// A tiny t() and locale signal, the fixture side of locale-split chunks (docs/compress.md#locales).
// Not a runtime package: @qatjs/core/i18n (Phase 9) is the first-party helper on the same protocol.
//
// Built by `qatjs compress`, every chunk that asks for messages registers its files before it runs:
// `await (globalThis.__qat_i18n ||= []).push([base, { en: [url, integrity], az: … }])`. This
// helper takes the entries registered before it loaded, then answers each push by fetching the
// active locale's file, and on a locale change fetches that locale's file of every chunk loaded so
// far. In `qatjs dev` there are no chunks: it reads locales/<locale>.json whole.
import { signal } from '@qatjs/core'

const messages = signal(/** @type {Record<string, string>} */ ({}))
/** the active locale (the page's `lang`: a server sets it from Accept-Language) */
export const locale = signal(document.documentElement.lang || 'en')

/** @type {[string, Record<string, [string, string]>][]} the chunks' message files, as registered */
const entries = []
const read = (/** @type {string} */ url, /** @type {string} */ integrity = '') => fetch(url, integrity ? { integrity } : {}).then((r) => r.json())
/** one chunk's messages in `l` */
const fileOf = async (/** @type {[string, Record<string, [string, string]>]} */ [base, files], /** @type {string} */ l) => (files[l] ? (await read(new URL(files[l][0], base).href, files[l][1])).messages : {})

/** a chunk registers its files: its messages for the active locale arrive before it runs */
async function add(/** @type {[string, Record<string, [string, string]>]} */ entry) {
  entries.push(entry)
  const m = await fileOf(entry, locale())
  messages.update((o) => ({ ...o, ...m }))
}

const early = Array.isArray(globalThis.__qat_i18n) ? globalThis.__qat_i18n : []
globalThis.__qat_i18n = { push: add }

/** resolves when the first route's messages are in */
export const ready = import.meta.env.DEV ? read(`/locales/${locale()}.json`).then((m) => messages.set(m)) : Promise.all(early.map(add))

/** the message for `key` in the active locale (the key itself while it has none) */
export function t(/** @type {string} */ key) {
  return messages()[key] ?? key
}

/** switch locale: fetches the new locale's file of every chunk loaded so far, then swaps */
export async function setLocale(/** @type {string} */ l) {
  if (l === locale()) return
  const next = import.meta.env.DEV ? await read(`/locales/${l}.json`) : Object.assign({}, ...(await Promise.all(entries.map((e) => fileOf(e, l)))))
  messages.set(next)
  locale.set(l)
  document.documentElement.lang = l
}
