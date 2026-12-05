// SPDX-License-Identifier: MIT
/**
 * `@qatjs/server/form` — progressive forms (additions §6.2.0). A `form(schema)` on a server-rendered
 * route works without JavaScript:
 *
 * - **Markup:** the server writes what the browser's own submit needs: `method="post"`,
 *   `action="<the page>?qat-form=<n>"` (`n`: the form's position in the pass), and on each field
 *   its `name`, `type` and current value. The schema's constraint attributes (`required`,
 *   `minlength`, …) are set by `field()` itself, on both sides. The browser claims these elements
 *   on resume like any other: no markup changes when JavaScript arrives.
 * - **The endpoint:** a POST to that URL renders the page once with the posted values and
 *   validates every field with the browser's constraint-validation rules (`validity()`), read from
 *   the element's attributes, plus the schema's `validate`. Invalid: the page is rendered again,
 *   status 422, with the same messages `f.errors` shows in the browser. Valid: the form's own
 *   `f.submit(handler)` handler runs here; `navigate(to)` in it is the redirect (303), `f.setError`
 *   re-renders with that error, and otherwise the answer is a 303 back to the page
 *   (POST/redirect/GET).
 * - **Cross-site posts** (an `Origin` other than the page's) are refused with 403.
 *
 * A server build imports this entry when the app depends on `@qatjs/form`; it is server-only.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { serverForms } from '@qatjs/form'
import { navigateHook } from '@qatjs/router/server'
import { type Context, context, current, ext } from './context'
import { type SNode, setProp } from './dom'

/** the validity flags, in the order `@qatjs/form` picks the one it shows */
export const FLAGS = ['valueMissing', 'typeMismatch', 'patternMismatch', 'tooLong', 'tooShort', 'rangeUnderflow', 'rangeOverflow', 'stepMismatch', 'badInput', 'customError'] as const
export type Flag = (typeof FLAGS)[number]

/** a control's constraints, as its attributes give them (what the browser validates) */
export interface Constraints {
  /** `input`'s type ('text' by default), or 'textarea' / 'select' */
  type: string
  required?: boolean
  min?: string | null
  max?: string | null
  step?: string | null
  minlength?: string | null
  maxlength?: string | null
  pattern?: string | null
}

/** the constraints of an element (an `SNode`, or anything with `localName` and `getAttribute`) */
export function constraints(el: { localName: string; getAttribute(k: string): string | null; hasAttribute(k: string): boolean }): Constraints {
  const a = (k: string) => el.getAttribute(k)
  return {
    type: el.localName === 'input' ? (a('type') ?? 'text').toLowerCase() : el.localName,
    required: el.hasAttribute('required'),
    min: a('min'),
    max: a('max'),
    step: a('step'),
    minlength: a('minlength'),
    maxlength: a('maxlength'),
    pattern: a('pattern'),
  }
}

const EMAIL = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/
const FLOAT = /^-?(?:\d+|\d*\.\d+)(?:[eE][-+]?\d+)?$/
const DATE = /^(\d{4,})-(\d\d)-(\d\d)$/
const PATTERNED = new Set(['text', 'search', 'url', 'tel', 'email', 'password'])
const LENGTHED = new Set(['text', 'search', 'url', 'tel', 'email', 'password', 'textarea'])
const num = (s: string | null | undefined) => (s != null && FLOAT.test(s) ? +s : null)
/** a valid date string → its day number (days since 1970-01-01), else null */
const day = (s: string | null | undefined) => {
  const m = s ? DATE.exec(s) : null
  if (!m) return null
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3])
  const d = new Date(t)
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? t / 864e5 : null
}
const int = (s: string | null | undefined) => (s != null && /^\d+$/.test(s) ? +s : null)

/**
 * The value the browser would have for `raw` (sanitized, as `el.value` reads it) and the value
 * `@qatjs/form` keeps in `f.values` (a number for `number`, a boolean for `checkbox`).
 */
export function sanitize(type: string, raw: string | boolean): { text: string; value: unknown } {
  if (type === 'checkbox') return { text: raw ? 'on' : '', value: !!raw }
  let s = String(raw)
  if (type === 'textarea') s = s.replace(/\r\n?/g, '\n')
  else if (type !== 'select') s = s.replace(/[\r\n]/g, '')
  if (type === 'email' || type === 'url') s = s.replace(/^[\t\n\f\r ]+|[\t\n\f\r ]+$/g, '')
  if (type === 'number') return { text: s, value: FLOAT.test(s) ? +s : undefined }
  return { text: s, value: s }
}

/**
 * The browser's constraint validation of one control (HTML §4.10.21.1): the flags it reports for
 * `raw`, the value as it was submitted (a checkbox: whether it was checked). `tooLong`/`tooShort`
 * are reported as for a value the user typed (the only kind a form posts).
 */
export function validity(c: Constraints, raw: string | boolean): Set<Flag> {
  const out = new Set<Flag>()
  const { text } = sanitize(c.type, raw)
  const empty = text === ''
  if (c.type === 'checkbox') {
    if (c.required && !raw) out.add('valueMissing')
    return out
  }
  if (c.type === 'number' && !empty && !FLOAT.test(text)) return out.add('badInput')
  if (c.type === 'date' && !empty && day(text) === null) return out.add('badInput')
  if (c.required && empty) out.add('valueMissing')
  if (empty) return out
  if ((c.type === 'email' && !EMAIL.test(text)) || (c.type === 'url' && !URL.canParse(text))) out.add('typeMismatch')
  if (c.pattern != null && PATTERNED.has(c.type)) {
    let re: RegExp | null = null
    try {
      re = new RegExp(`^(?:${c.pattern})$`, 'v')
    } catch {
      // (an invalid pattern is ignored, as the browser does)
    }
    if (re && !re.test(text)) out.add('patternMismatch')
  }
  if (LENGTHED.has(c.type)) {
    const max = int(c.maxlength)
    const min = int(c.minlength)
    if (max !== null && text.length > max) out.add('tooLong')
    if (min !== null && text.length < min) out.add('tooShort')
  }
  if (c.type === 'number' || c.type === 'date') {
    const read = c.type === 'number' ? num : day
    const v = read(text)!
    const min = read(c.min)
    const max = read(c.max)
    if (min !== null && v < min) out.add('rangeUnderflow')
    if (max !== null && v > max) out.add('rangeOverflow')
    if ((c.step ?? '').toLowerCase() !== 'any') {
      const s = num(c.step)
      const step = s !== null && s > 0 ? s : 1
      const q = (v - (min ?? 0)) / step
      if (Math.abs(q - Math.round(q)) > 1e-9) out.add('stepMismatch')
    }
  }
  return out
}

/** the browser's (Chrome's, English) message for a flag, when the schema gives none */
export function defaultMessage(c: Constraints, flag: Flag, text: string): string {
  switch (flag) {
    case 'valueMissing':
      return c.type === 'checkbox' ? 'Please check this box if you want to proceed.' : c.type === 'select' ? 'Please select an item in the list.' : 'Please fill out this field.'
    case 'typeMismatch':
      return c.type === 'email' ? 'Please enter an email address.' : 'Please enter a URL.'
    case 'patternMismatch':
      return 'Please match the requested format.'
    case 'tooLong':
      return `Please shorten this text to ${c.maxlength} characters or less (you are currently using ${text.length} characters).`
    case 'tooShort':
      return `Please lengthen this text to ${c.minlength} characters or more (you are currently using ${text.length} characters).`
    case 'rangeUnderflow':
      return `Value must be greater than or equal to ${c.min}.`
    case 'rangeOverflow':
      return `Value must be less than or equal to ${c.max}.`
    case 'stepMismatch':
      return 'Please enter a valid value.'
    case 'badInput':
      return c.type === 'number' ? 'Please enter a number.' : 'Please enter a valid value.'
    default:
      return 'invalid'
  }
}

/** one form of a pass, as `@qatjs/form` reports it */
interface Rec {
  self: any
  schema: Record<string, any>
  values: any
  forced: any
  els: Map<string, SNode>
}

/**
 * The posted form, validated once the pass has run its `field()` refs: from its elements'
 * attributes (the schema's and the markup's, as in the browser) and the schema's `validate`.
 * Returns the messages and the plain values (what the handler gets).
 */
async function validate(r: Rec, data: FormData, request: Request) {
  const values: Record<string, unknown> = {}
  const texts: Record<string, string> = {}
  const cons: Record<string, Constraints> = {}
  for (const [name, el] of r.els) {
    const c = (cons[name] = constraints(el))
    // (field() set the schema's type as a property: the attribute is written after the pass)
    if (el.localName === 'input' && !el.hasAttribute('type') && r.schema[name]?.type) c.type = r.schema[name].type
    const s = sanitize(c.type, c.type === 'checkbox' ? data.has(name) : String(data.get(name) ?? ''))
    texts[name] = s.text
    values[name] = s.value
  }
  const messages: Record<string, string> = {}
  for (const [name] of r.els) {
    const rule = r.schema[name] ?? {}
    const c = cons[name]
    const flags = validity(c, c.type === 'checkbox' ? !!values[name] : texts[name])
    // (a rule may answer later — it is awaited here as in the browser, a failure its message, D376)
    const custom = await Promise.resolve(rule.validate?.(values[name], values, request.signal)).catch((e) => String(e?.message ?? e))
    if (typeof custom === 'string' || custom === false) flags.add('customError')
    const flag = FLAGS.find((f) => flags.has(f))
    const m = rule.message
    messages[name] = !flag ? '' : typeof custom === 'string' ? custom : typeof m === 'string' ? m : m?.[flag] || (flag === 'customError' ? 'invalid' : defaultMessage(c, flag, texts[name]))
  }
  return { messages, values }
}

// every form a pass creates reports here (positional ids: creation order); the posted one starts
// with the posted values, its messages and the handler's errors, as after a submit in the browser
serverForms((self, schema, values, messages, forced, attempted, els) => {
  const ctx = current()
  if (!ctx) return
  const id = (ctx.forms ??= []).push({ self, schema, values, forced, els } satisfies Rec) - 1
  const sub = ctx.sub
  if (sub?.id !== id) return
  for (const k in schema) {
    const t = schema[k].type ?? 'textarea'
    values[k] = sub.values ? sub.values[k] : sanitize(t, t === 'checkbox' ? sub.data.has(k) : String(sub.data.get(k) ?? '')).value
  }
  Object.assign(messages, sub.messages)
  Object.assign(forced, sub.errors)
  attempted.set(true)
})

/** after the pass: every form's attributes, for the browser's own submit */
ext.done = (ctx) => {
  ctx.forms?.forEach((r: Rec, id) => {
    const first = r.els.values().next().value
    const el = first?.closest('form')
    if (el) {
      el.hasAttribute('method') || el.setAttribute('method', 'post')
      const to = new URL(ctx.url)
      to.searchParams.set('qat-form', String(id))
      el.setAttribute('action', to.pathname + to.search)
    }
    for (const [name, f] of r.els) {
      const rule = r.schema[name] ?? {}
      f.hasAttribute('name') || f.setAttribute('name', name)
      if (f.localName === 'input' && rule.type && !f.hasAttribute('type')) f.setAttribute('type', rule.type)
      const type = constraints(f).type
      const v = r.values[name]
      // (radios, D356: the name's inputs are several and `els` holds the last — each one field()
      // was given keeps its own value, gets the name, and is checked when the field's value is its)
      if (type === 'radio') {
        for (const x of el?.querySelectorAll('input') ?? []) if (x.name === name) x.setAttribute('name', name), x.getAttribute('value') == v ? x.setAttribute('checked', '') : x.removeAttribute('checked')
      } else if (type === 'checkbox') v ? f.setAttribute('checked', '') : f.removeAttribute('checked')
      else if (v != null && v !== '' && type !== 'password' && type !== 'file') setProp(f, 'value', v)
      if (ctx.sub?.id === id) f.setAttribute('aria-invalid', String(!!r.self.errors[name]))
    }
  })
}

/** where a handler run on the server navigated (`navigate(to)`): its redirect */
const nav = new AsyncLocalStorage<(to: string) => void>()
navigateHook((to) => nav.getStore()?.(to))

const see = (to: URL | string) => new Response(null, { status: 303, headers: { location: String(to) } })

ext.post = async (request, url, render, pass) => {
  // (the post must be the page's own. A browser that sends Sec-Fetch-Site says so: same-origin only
  // — a page's own post under `Referrer-Policy: no-referrer` says Origin: null, and same-origin.
  // Without it (Safari before 16.4, a client that is not a browser), its Origin, else its
  // Referer's origin, must be the app's: none of them, or `null`, is refused, D324)
  const h = request.headers, site = h.get('sec-fetch-site')
  if (site ? site != 'same-origin' : (h.get('origin') ?? h.get('referer')?.replace(/^(\w+:\/\/[^/]+).*/, '$1')) != url.origin) return new Response('Forbidden: a cross-site form post', { status: 403 })
  const id = Number(url.searchParams.get('qat-form'))
  if (!url.searchParams.has('qat-form') || !Number.isInteger(id)) return render()
  const type = request.headers.get('content-type') ?? ''
  if (!/^(application\/x-www-form-urlencoded|multipart\/form-data)/.test(type)) return new Response('Unsupported Media Type', { status: 415 })
  const sub: NonNullable<Context['sub']> = { id, data: await request.formData(), errors: {} }
  const back = new URL(url)
  back.searchParams.delete('qat-form')
  // 1. the page with the posted values: does the form pass its own schema?
  const ctx = context(url, request)
  ctx.sub = sub
  try {
    await pass(ctx)
    const r: Rec | undefined = ctx.forms?.[id]
    if (!r) return render()
    Object.assign(sub, await validate(r, sub.data, request))
    if (Object.values(sub.messages!).every((m) => !m)) {
      // 2. valid: its handler, here; then where it navigated, or back to the page (POST/redirect/GET)
      let to: string | undefined
      if (r.self.qh) await nav.run((t) => void (to ??= t), () => r.self.qh(sub.values))
      for (const [k, v] of Object.entries(r.forced as Record<string, string>)) if (v) sub.errors[k] = v
      if (!Object.keys(sub.errors).length) return see(to ? new URL(to, url) : back)
    }
  } finally {
    ctx.dispose?.()
  }
  // 3. invalid (or the handler set errors): the page again, with them
  return render(sub)
}
