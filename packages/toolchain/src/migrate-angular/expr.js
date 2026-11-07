// An Angular template expression as JavaScript for a `.qx` component (Phase 10 B2): pipes become
// calls (Angular's own through small Intl helpers, `translate` through @qatjs/core/i18n's `t`, the app's
// pipes through their converted functions), `$any(x)` is `x`, a non-null `x!` is `x`, and the @for
// locals (`$index`, `$first`, …) are read from the loop's index.

/** split `s` at top-level occurrences of `sep` (not inside strings, parentheses, brackets or braces) */
export function splitTop(/** @type {string} */ s, /** @type {string} */ sep) {
  /** @type {string[]} */ const out = []
  let depth = 0
  let q = ''
  let from = 0
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (q) {
      if (c === '\\') i++
      else if (c === q) q = ''
      continue
    }
    if (c === '"' || c === "'" || c === '`') q = c
    else if ('([{'.includes(c)) depth++
    else if (')]}'.includes(c)) depth--
    else if (depth === 0 && s.startsWith(sep, i)) {
      // `|` but not `||`; `:` but not `::` or a ternary's (the caller passes only pipe args here)
      if (sep === '|' && (s[i + 1] === '|' || s[i - 1] === '|')) continue
      out.push(s.slice(from, i))
      from = i + sep.length
      i += sep.length - 1
    }
  }
  out.push(s.slice(from))
  return out
}

/** Angular's built-in pipes, as JavaScript (`v` the value, `a` its arguments) — each also needs a helper or not */
const PIPES = {
  json: (/** @type {string} */ v) => `JSON.stringify(${v}, null, 2)`,
  uppercase: (/** @type {string} */ v) => `String(${v} ?? '').toUpperCase()`,
  lowercase: (/** @type {string} */ v) => `String(${v} ?? '').toLowerCase()`,
  titlecase: (/** @type {string} */ v) => `String(${v} ?? '').replace(/\\b\\w/g, (c) => c.toUpperCase())`,
  slice: (/** @type {string} */ v, /** @type {string[]} */ a) => `${v}?.slice(${a.join(', ')})`,
  keyvalue: (/** @type {string} */ v) => `Object.entries(${v} ?? {}).map(([key, value]) => ({ key, value }))`,
  async: (/** @type {string} */ v) => v,
}
/** the helpers in qat-migrate/pipes.js (Intl), by pipe name */
export const HELPED = { date: 'formatDate', currency: 'formatCurrency', number: 'formatNumber', decimal: 'formatNumber', percent: 'formatPercent' }

/**
 * @typedef {{ pipes: Map<string, string>, used: Set<string>, todo: (what: string) => void, construct: (kind: string, auto: boolean) => void, asyncs?: Set<string>, signals?: Set<string>, locals?: Record<string, string> }} ExprContext
 * `pipes`: the app's pipes, name → the converted function's local name; `used`: the helpers and
 * imports the expression needs (`t`, `formatDate`, …); `signals`: names that are signals in Angular
 * and plain reads in Qat (`count()` → `count`); `locals`: @for locals → their Qat expression.
 */

/**
 * @param {string} src an Angular expression (with pipes)
 * @param {ExprContext} ctx
 * @returns {string}
 */
export function convertExpr(src, ctx) {
  const [head, ...pipes] = splitTop(src, '|')
  let out = plain(head.trim(), ctx)
  for (const p of pipes) {
    const [name, ...args] = splitTop(p.trim(), ':').map((x) => x.trim())
    const a = args.map((x) => plain(x, ctx))
    if (name === 'translate') {
      ctx.used.add('t')
      ctx.construct('pipe translate', true)
      out = `t(${out}${a.length ? ', ' + a[0] : ''})`
    } else if (name === 'async') {
      // (the Observable became a load or a signal: its value is read as it is)
      ctx.construct('pipe async', true)
      out = /^[\w$.]+$/.test(out) && ctx.asyncs?.has(out) ? `${out}.data` : out
    } else if (name in PIPES) {
      ctx.construct(`pipe ${name}`, true)
      out = /** @type {any} */ (PIPES)[name](out, a)
    } else if (name in HELPED) {
      const fn = /** @type {any} */ (HELPED)[name]
      ctx.used.add(fn)
      ctx.construct(`pipe ${name}`, true)
      out = `${fn}(${[out, ...a].join(', ')})`
    } else if (ctx.pipes.has(name)) {
      const fn = /** @type {string} */ (ctx.pipes.get(name))
      ctx.used.add('pipe:' + name)
      ctx.construct('pipe (the app’s)', true)
      out = `${fn}(${[out, ...a].join(', ')})`
    } else {
      ctx.construct(`pipe ${name}`, false)
      ctx.todo(`the pipe \`${name}\` (from a package: write its function and call it here)`)
      out = `/* TODO:qat pipe ${name} */ ${out}`
    }
  }
  return out
}

/** an expression without pipes: $any, non-null assertions, signal reads, @for locals */
function plain(/** @type {string} */ s, /** @type {ExprContext} */ ctx) {
  let out = s
    // $any(x) → (x)
    .replace(/\$any\s*\(/g, '(')
    // x! → x (not `!=`, not a leading `!x`)
    .replace(/([\w$)\]])!(?!=)/g, '$1')
  // a signal read in Angular (`count()`) is the value in Qat (`count`)
  if (ctx.signals?.size) out = out.replace(/(^|[^\w$.])([\w$]+)\(\s*\)/g, (m, pre, name) => (ctx.signals?.has(name) ? pre + name : m))
  if (ctx.locals) for (const [k, v] of Object.entries(ctx.locals)) out = out.replace(new RegExp(`(^|[^\\w$.])${k.replace(/\$/g, '\\$')}(?![\\w$])`, 'g'), (m, pre) => pre + v)
  return out
}

/** the helpers a migrated app's templates need (qat-migrate/pipes.js): Angular's pipes, with Intl */
export const PIPES_MODULE = `// Written by qatjs migrate: Angular's built-in pipes as functions, with Intl (the browser's own
// formatting: no locale data to ship). The format strings Angular takes are mapped to Intl's options
// for the common ones; anything else falls back to the locale's default.
const locale = () => document.documentElement.lang || navigator.language || 'en'

const DATES = {
  short: { dateStyle: 'short', timeStyle: 'short' },
  medium: { dateStyle: 'medium', timeStyle: 'medium' },
  long: { dateStyle: 'long', timeStyle: 'long' },
  full: { dateStyle: 'full', timeStyle: 'full' },
  shortDate: { dateStyle: 'short' },
  mediumDate: { dateStyle: 'medium' },
  longDate: { dateStyle: 'long' },
  fullDate: { dateStyle: 'full' },
  shortTime: { timeStyle: 'short' },
  mediumTime: { timeStyle: 'medium' },
}

/** Angular's \`date\` pipe */
export function formatDate(value, format = 'mediumDate') {
  if (value == null || value === '') return ''
  const d = value instanceof Date ? value : new Date(value)
  if (isNaN(+d)) return String(value)
  return new Intl.DateTimeFormat(locale(), DATES[format] ?? DATES.mediumDate).format(d)
}

/** Angular's \`currency\` pipe */
export function formatCurrency(value, currency = 'USD') {
  return value == null ? '' : new Intl.NumberFormat(locale(), { style: 'currency', currency }).format(value)
}

/** Angular's \`number\` pipe ('1.0-2': at least 1 integer digit, 0 to 2 fraction digits) */
export function formatNumber(value, digits = '1.0-3') {
  if (value == null || value === '') return ''
  const [, min = '0', max = '3'] = /^\\d+\\.(\\d+)-(\\d+)$/.exec(digits) ?? []
  return new Intl.NumberFormat(locale(), { minimumFractionDigits: +min, maximumFractionDigits: +max }).format(value)
}

/** Angular's \`percent\` pipe */
export function formatPercent(value, digits = '1.0-0') {
  if (value == null) return ''
  const [, min = '0', max = '0'] = /^\\d+\\.(\\d+)-(\\d+)$/.exec(digits) ?? []
  return new Intl.NumberFormat(locale(), { style: 'percent', minimumFractionDigits: +min, maximumFractionDigits: +max }).format(value)
}
`
