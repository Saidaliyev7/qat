// ICU MessageFormat, compiled at build (Phase 9a B4, additions §6.4): each message of
// locales/<locale>.json becomes a plain string (no argument) or a small array the runtime walks —
// `@qatjs/core/i18n` has no parser. Plural and selectordinal pick their case with the platform's
// Intl.PluralRules, so a locale's rules cost no byte.
//
//   "Hello"                                     → "Hello"
//   "{name} has {count, plural, one {# item} other {# items}}"
//                                               → [["name"], " has ", ["count", "cardinal", { one: [["#"], " item"], other: [["#"], " items"] }]]
//   "{role, select, admin {Admin} other {User}}" → [["role", "s", { admin: "Admin", other: "User" }]]
//   "{n, number}"                               → [["n", "n"]]
//
// A part is a string, `[name]` (the argument as text), `["#"]` (the plural's number), or
// `[name, kind, cases, offset?]` with kind "cardinal" (plural), "ordinal" (selectordinal) — the
// Intl.PluralRules type, as the runtime passes it — "s" (select), `[name, "n", options?]` (a number,
// with Intl.NumberFormat's options for its style) or `[name, "d", options]` (a date or a time, with
// Intl.DateTimeFormat's). Quoting follows ICU: '' is a quote, '{…}' is literal text.
//
//   "{n, number, percent}"                      → [["n", "n", { style: "percent" }]]
//   "{d, date, long}"                           → [["d", "d", { dateStyle: "long" }]]

/**
 * A number's style as Intl.NumberFormat's options: null for none, undefined for one not known here
 * (D356: every style was accepted and dropped — a percent showed its fraction, a date its milliseconds).
 * @param {string} style
 */
const numberStyle = (style) => {
  const currency = /^::currency\/([A-Za-z]{3})$/.exec(style)
  return !style ? null : style === 'integer' ? { maximumFractionDigits: 0 } : style === 'percent' || style === '::percent' ? { style: 'percent' } : currency ? { style: 'currency', currency: currency[1].toUpperCase() } : style === '::compact-short' ? { notation: 'compact' } : style === '::compact-long' ? { notation: 'compact', compactDisplay: 'long' } : undefined
}
const DATE_STYLES = ['short', 'medium', 'long', 'full']

/**
 * @typedef {string | (string | any[])[]} Message
 *   (a part: `[name]`, `['#']`, `[name, 'n']`, or `[name, 'cardinal' | 'ordinal' | 's', Record<string, Message>, offset?]`)
 * @typedef {any[]} Part
 */

/** compile one message; throws QX-I18N-SYNTAX with the position on a malformed one */
export function compileMessage(/** @type {string} */ src, /** @type {string} */ key = '') {
  let i = 0
  /** @returns {never} */
  const fail = (/** @type {string} */ why) => {
    throw Object.assign(new Error(`QX-I18N-SYNTAX ${key ? `'${key}': ` : ''}${why} at ${i}: ${src}`), { code: 'QX-I18N-SYNTAX', key, at: i })
  }
  /** text and arguments up to a closing `}` (inside a case) or the end */
  const message = (/** @type {boolean} */ inPlural, /** @type {boolean} */ nested) => {
    /** @type {(string | Part)[]} */ const parts = []
    let text = ''
    const flush = () => text && (parts.push(text), (text = ''))
    while (i < src.length) {
      const c = src[i]
      if (c === "'") {
        // '' is a quote; '{', '}' or '#' quoted to the next lone quote is literal
        if (src[i + 1] === "'") (text += "'"), (i += 2)
        else if (/[{}#|]/.test(src[i + 1] ?? '')) {
          const end = src.indexOf("'", i + 1)
          text += src.slice(i + 1, end < 0 ? src.length : end).replaceAll("''", "'")
          i = end < 0 ? src.length : end + 1
        } else (text += c), i++
      } else if (c === '{') {
        flush()
        i++
        parts.push(argument())
      } else if (c === '}') {
        if (!nested) fail('an unmatched }')
        break
      } else if (c === '#' && inPlural) flush(), parts.push(['#']), i++
      else (text += c), i++
    }
    flush()
    return parts
  }
  const ws = () => {
    while (/\s/.test(src[i] ?? '')) i++
  }
  const ident = () => {
    ws()
    const m = /^[\p{L}\p{N}_$-]+/u.exec(src.slice(i))
    if (!m) return fail('a name expected')
    i += m[0].length
    ws()
    return m[0]
  }
  /** `{name}`, `{name, number}`, `{name, plural|selectordinal|select, …}` (after its `{`) */
  const argument = () => {
    const name = ident()
    if (src[i] === '}') return i++, /** @type {Part} */ ([name])
    if (src[i] !== ',') fail(`',' or '}' expected after ${name}`)
    i++
    const kind = ident()
    if (kind === 'number' || kind === 'date' || kind === 'time') {
      const from = src[i] === ',' ? i + 1 : i
      while (i < src.length && src[i] !== '}') i++
      if (src[i] !== '}') fail(`an unclosed {${name}, ${kind}}`)
      const style = src.slice(from, i).trim()
      i++
      if (kind === 'number') {
        const options = numberStyle(style)
        if (options === undefined) fail(`unknown number style '${style}' (integer, percent, ::currency/USD, ::compact-short, ::compact-long)`)
        return /** @type {Part} */ (options ? [name, 'n', options] : [name, 'n'])
      }
      if (style && !DATE_STYLES.includes(style)) fail(`unknown ${kind} style '${style}' (${DATE_STYLES.join(', ')})`)
      return /** @type {Part} */ ([name, 'd', { [kind + 'Style']: style || 'medium' }])
    }
    if (kind !== 'plural' && kind !== 'selectordinal' && kind !== 'select') fail(`unknown argument type '${kind}'`)
    if (src[i] !== ',') fail(`',' expected after ${kind}`)
    i++
    ws()
    let offset = 0
    const off = /^offset:\s*(\d+)/.exec(src.slice(i))
    if (off) (offset = Number(off[1])), (i += off[0].length), ws()
    /** @type {Record<string, Message>} */ const cases = {}
    while (i < src.length && src[i] !== '}') {
      ws()
      const sel = /^(=\d+|[\p{L}\p{N}_-]+)/u.exec(src.slice(i))
      if (!sel) return fail('a case expected')
      i += sel[0].length
      ws()
      if (src[i] !== '{') fail(`'{' expected after ${sel[0]}`)
      i++
      const body = message(kind !== 'select', true)
      if (src[i] !== '}') fail(`an unclosed case ${sel[0]}`)
      i++
      ws()
      cases[sel[0]] = body.length === 1 && typeof body[0] === 'string' ? body[0] : body.length ? body : ''
    }
    if (src[i] !== '}') fail(`an unclosed {${name}, ${kind}}`)
    i++
    if (!('other' in cases)) fail(`{${name}, ${kind}} needs an 'other' case`)
    const k = kind === 'plural' ? 'cardinal' : kind === 'selectordinal' ? 'ordinal' : 's'
    return /** @type {Part} */ (offset ? [name, k, cases, offset] : [name, k, cases])
  }
  const parts = message(false, false)
  return /** @type {Message} */ (parts.length === 0 ? '' : parts.length === 1 && typeof parts[0] === 'string' ? parts[0] : parts)
}

/**
 * The arguments a message takes and their types, for `t()`'s params: a plural's or a number's is
 * a number, a select's its cases (other: string), the rest string | number.
 * @param {Message} m @returns {Record<string, string>}
 */
export function argsOf(m) {
  /** @type {Record<string, string>} */ const out = {}
  const walk = (/** @type {Message} */ x) => {
    if (typeof x === 'string') return
    for (const p of x) {
      if (typeof p === 'string' || p[0] === '#') continue
      const [name, kind, cases] = /** @type {any[]} */ (p)
      if (kind === 'cardinal' || kind === 'ordinal' || kind === 'n') out[name] = 'number'
      else if (kind === 'd') out[name] ??= 'Date | number | string'
      else if (kind === 's') out[name] ??= [...Object.keys(cases).filter((c) => c !== 'other').map((c) => JSON.stringify(c)), 'string'].join(' | ')
      else out[name] ??= 'string | number'
      if (cases && kind !== 'n' && kind !== 'd') for (const c of Object.values(cases)) walk(c)
    }
  }
  walk(m)
  return out
}

/** every message of a flat dictionary compiled (errors collected, not thrown) */
export function compileDictionary(/** @type {Record<string, unknown>} */ dict) {
  /** @type {Record<string, Message>} */ const messages = {}
  /** @type {{ key: string, message: string }[]} */ const errors = []
  for (const [k, v] of Object.entries(dict)) {
    // (D356: a message that is no text had no word said of it, and its key showed itself in the page)
    if (typeof v !== 'string') {
      errors.push({ key: k, message: `QX-I18N-SYNTAX '${k}': a message is a text, not ${v === null ? 'null' : Array.isArray(v) ? 'a list' : `a ${typeof v}`}` })
      continue
    }
    try {
      messages[k] = compileMessage(v, k)
    } catch (e) {
      errors.push({ key: k, message: /** @type {Error} */ (e).message })
      messages[k] = v
    }
  }
  return { messages, errors }
}
