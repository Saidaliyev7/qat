// SPDX-License-Identifier: MIT
/**
 * `@qatjs/core/i18n` (Phase 9a B4, additions §6.4): `t('checkout.title')` typed from the catalogs
 * (`locales/<locale>.json`; i18n.d.ts, written by `qatjs dev` and `qatjs check`), a key missing in any
 * locale a compile error, ICU plural/select compiled at build — this runtime only walks the result,
 * and Intl.PluralRules picks the case. The locale is a signal: switching it re-renders only the
 * nodes bound to `t()`.
 *
 * Messages arrive on the protocol `qatjs compress` writes (D177): each chunk registers its message
 * files (`__qat_i18n.push`) and runs once the active locale's are in; `setLocale` fetches the new
 * locale's file of every chunk loaded so far. In `qatjs dev` the whole catalog comes compiled from
 * `/@qatjs/i18n/<locale>.json`.
 *
 * @example
 * import { t, locale, setLocale } from '@qatjs/core/i18n'
 * <h1>{t('cart.title')}</h1>
 * <p>{t('cart.items', { count: cart.count })}</p>   // "{count, plural, one {# item} other {# items}}"
 * <button on:click={() => setLocale('az')}>Azərbaycanca</button>
 */
import { signal } from '@qatjs/core'

/** the catalog's keys and each message's params (i18n.d.ts adds them; `void`: none) */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface for declaration merging
export interface Messages {}
type Key = keyof Messages extends never ? string : keyof Messages & string
type Args<K> = K extends keyof Messages ? (Messages[K] extends void ? [] : [params: Messages[K]]) : [params?: Record<string, unknown>]
type Message = string | (string | any[])[]

const G = globalThis as any
const dict = signal<Record<string, Message>>({})
/** the active locale (initially the page's `lang`, which a server sets from Accept-Language) */
export const locale = signal<string>(G.document?.documentElement.lang || 'en')

const entries: [string, Record<string, [string, string]>][] = []
/** a chunk's message file for locale `l` (with its SRI hash): its messages */
const one = ([base, files]: (typeof entries)[number], l: string) => (files[l] ? fetch(new URL(files[l][0], base), { integrity: files[l][1] }).then((r) => r.json()).then((j) => j.messages) : {})
/** every message of locale `l`: in dev the compiled catalog, else each loaded chunk's file */
const all = async (l: string): Promise<Record<string, Message>> =>
  (import.meta as any).env.DEV ? (await (await fetch(`${(import.meta as any).env.BASE_URL}@qatjs/i18n/${l}.json`)).json()).messages : Object.assign({}, ...(await Promise.all(entries.map((e) => one(e, l)))))

const add = async (e: (typeof entries)[number]) => {
  entries.push(e)
  // (the dictionary read after the file arrives: chunks load at once, none may drop another's)
  const m = await one(e, locale())
  dict.set({ ...dict(), ...m })
}
const early = G.__qat_i18n
G.__qat_i18n = { push: add }

/** resolves when the first messages are in */
export const ready: Promise<unknown> = (import.meta as any).env.DEV ? all(locale()).then(dict.set) : Promise.all(early?.map?.(add) ?? [])

/** switch locale: the new locale's messages of every chunk loaded so far, then the swap */
export async function setLocale(l: string) {
  if (l == locale()) return
  // (the locale first: a chunk that registers meanwhile fetches the new one's file; merged after)
  locale.set(l)
  const m = await all(l)
  // (a later setLocale won meanwhile: these messages are not the locale's any more)
  if (l != locale()) return
  dict.set({ ...dict(), ...m })
  if (G.document) G.document.documentElement.lang = l
}

const number = (n: unknown) => new Intl.NumberFormat(locale()).format(n as number)
/** a compiled message with its params (a string walks as its characters); `n`: the enclosing plural's number, for `#` */
function format(m: Message, p: Record<string, any>, n?: number): string {
  let s = ''
  for (const x of m)
    if (typeof x == 'string') s += x
    else if (x[0] == '#' || x[1] == 'n') s += number(x[1] ? p[x[0]] : n)
    else if (x[1]) {
      const v = p[x[0]]
      const sel = x[1] == 's'
      const at = v - ~~x[3]
      s += format(x[2]['=' + v] ?? x[2][sel ? v : new Intl.PluralRules(locale(), { type: x[1] }).select(at)] ?? x[2].other, p, sel ? n : at)
    } else s += p[x[0]] ?? ''
  return s
}

/** the message for `key` in the active locale, with its params (the key itself while it has none) */
export function t<K extends Key>(key: K, ...args: Args<K>): string
/** with a default text, for the catalogs (`qatjs i18n extract`): the compiler leaves it out of the output */
// @ts-expect-error -- a compile-time form: the compiler removes the default, so the call has (key, params)
export function t<K extends Key>(key: K, fallback: string, ...args: Args<K>): string
export function t(key: string, params: Record<string, any> = {}): string {
  const m = dict()[key]
  return m == null ? key : format(m, params)
}
