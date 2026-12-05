// SPDX-License-Identifier: MIT
/**
 * `form(schema)` (main spec §12 Phase 3): forms on the browser's own constraint validation.
 *
 *   let f = form({ email: { type: 'email', required: true }, age: { type: 'number', min: 18 } })
 *   <form on:submit={f.submit(save)}>
 *     <input ref={f.field('email')} />
 *     {if (f.errors.email)}<p class="error">{f.errors.email}</p>{/if}
 *   </form>
 *
 * `field(name)` is a `ref` that sets the schema's attributes on the element (`required`,
 * `minlength`, `pattern`, …), keeps it and `values[name]` in sync both ways, and reads its native
 * validity into `errors[name]` (the browser's localized message unless the schema gives one).
 * A field's error shows once it was touched (blurred) or a submit was attempted. `validate`
 * functions add custom rules through `setCustomValidity`, so `:invalid` CSS works for them too; one
 * may answer later, as a promise (`checking[name]` meanwhile, and submit waits for it).
 */
import { effect, onCleanup, signal } from '@qatjs/core'
import { deep, raw } from '@qatjs/core/deep'
import type { ContractForm, ContractOptions, OutputOf, StandardSchema } from './contract'

type Messages = string | Partial<Record<Exclude<keyof ValidityState, 'valid'>, string>>

export interface FieldRule<T = unknown> {
  /** the input type (when the element has none) */
  type?: 'text' | 'email' | 'number' | 'url' | 'tel' | 'password' | 'date' | 'checkbox' | 'search'
  /** initial value */
  value?: T
  required?: boolean
  min?: number | string
  max?: number | string
  step?: number | string
  minLength?: number
  maxLength?: number
  pattern?: string | RegExp
  /** custom message(s) instead of the browser's: one for any failure, or per validity flag */
  message?: Messages
  /**
   * A custom rule: return a message (or false) when invalid — at once, or as a promise (a check
   * with the server). A promise is asked for once a value of the field; `signal` is aborted when
   * the field's value changes before it answered (pass it to `fetch`).
   */
  validate?: (value: T, values: Record<string, unknown>, signal: AbortSignal) => Verdict | Promise<Verdict>
}
type Verdict = string | boolean | null | undefined | void
export type Schema = Record<string, FieldRule<any>>
type Value<R> = R extends FieldRule<infer T> ? (unknown extends T ? (R extends { type: 'number' } ? number : R extends { type: 'checkbox' } ? boolean : string) : T) : never
export type Values<S extends Schema> = { [K in keyof S]: Value<S[K]> }

export interface Form<S extends Schema> {
  /** current values (deep state) */
  readonly values: Values<S>
  /** the message of each invalid field once shown ('' when valid or not yet shown) */
  readonly errors: { [K in keyof S]: string }
  readonly touched: { [K in keyof S]: boolean }
  /** a field's `validate` gave a promise that has not answered yet */
  readonly checking: { [K in keyof S]: boolean }
  /** every field is valid, and none is being checked */
  readonly valid: boolean
  /** a submit handler is running */
  readonly submitting: boolean
  /** a `ref` for the field's input, select or textarea */
  field(name: keyof S & string): (el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement) => void
  /** an `on:submit` handler: validates, then runs `handler` with the plain values (unless invalid) */
  submit(handler: (values: Values<S>) => unknown): (event?: Event) => Promise<void>
  /** set a field's error (e.g. from the server); '' clears it */
  setError(name: keyof S & string, message: string): void
  /** back to the initial values, nothing touched */
  reset(): void
}

type Control = HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement
const ATTRS = ['required', 'min', 'max', 'step', 'minLength', 'maxLength', 'pattern'] as const
const FLAGS = ['valueMissing', 'typeMismatch', 'patternMismatch', 'tooLong', 'tooShort', 'rangeUnderflow', 'rangeOverflow', 'stepMismatch', 'badInput', 'customError'] as const

/**
 * Progressive forms (additions §6.2.0): `@qatjs/server/form` is told of each form a server pass
 * creates — its schema, state and fields — so a submit without JavaScript is validated with the
 * same schema and handled by the same `submit(handler)` on the server. Nothing runs in the browser.
 */
let server: ((...a: any[]) => void) | undefined
/** (@qatjs/server/form) */
export const serverForms = (fn: typeof server) => void (server = fn)

/**
 * A form of an operation's contract (`qatjs api`'s client, Phase 9a B2): the compiler writes it as
 * `formFor` from `@qatjs/form/contract` (types only here: no byte of it in this entry).
 */
export function form<P>(op: (params: P, init?: any) => Promise<unknown>, options?: ContractOptions): ContractForm<P extends { body?: infer B } ? NonNullable<B> : Record<string, unknown>>
/** a form of a Standard Schema validator (zod, valibot, arktype): written as `formFor` too */
export function form<S extends StandardSchema>(options: ContractOptions & { schema: S }): ContractForm<OutputOf<S>>
export function form<S extends Schema>(schema: S, options?: { initial?: Partial<Values<S>> }): Form<S>
export function form(schema: any, options: { initial?: any } = {}): any {
  const names = Object.keys(schema)
  const initial = () => Object.fromEntries(names.map((k) => [k, options.initial?.[k] ?? schema[k].value ?? (schema[k].type === 'checkbox' ? false : schema[k].type === 'number' ? undefined : '')]))
  const values = deep(initial()) as any
  const messages = deep(Object.fromEntries(names.map((k) => [k, '']))) as any
  const forced = deep({} as Record<string, string>) as any
  const touched = deep(Object.fromEntries(names.map((k) => [k, false]))) as any
  const attempted = signal(false)
  const submitting = signal(false)
  const checking = deep(Object.fromEntries(names.map((k) => [k, false]))) as any
  /** a field's rule that answers later: the value it was asked of, its answer ('' until it comes), the wait */
  const asked: Record<string, { v: unknown; m: unknown; c: AbortController; p?: Promise<unknown> } | undefined> = {}
  const els = new Map<string, Control>()
  /** a field with a message: its own, or the server's (setError) */
  const bad = (k: string) => messages[k] || forced[k]

  /** read the element's validity into messages[name] */
  const check = (name: string) => {
    const el = els.get(name)
    const rule = schema[name]
    if (!el) return
    // (a rule may answer later — is this name taken? — D376: it is asked once a value of its field
    // and awaited, the field `checking` meanwhile; a newer value drops what the older one asked.
    // A promise was neither a message nor false, so such a rule passed whatever it would find.)
    let custom: any
    const v = values[name]
    const a = asked[name]
    if (a && Object.is(a.v, v)) custom = a.m
    else if (rule.validate) {
      a?.c.abort()
      const c = new AbortController()
      custom = rule.validate(v, values, c.signal)
      if (typeof custom?.then == 'function') {
        const mine: NonNullable<(typeof asked)[string]> = (asked[name] = { v, m: '', c })
        // (a check that fails — the network — is the field's error, in the failure's words)
        mine.p = custom.then(
          (r: unknown) => r,
          (e: any) => String(e?.message ?? e),
        ).then((r: unknown) => {
          if (asked[name] != mine) return
          mine.m = r
          mine.p = undefined
          checking[name] = false
          check(name)
        })
        checking[name] = true
        custom = ''
      } else (asked[name] = undefined), (checking[name] = false)
    }
    el.setCustomValidity(typeof custom === 'string' ? custom : custom === false ? 'invalid' : '')
    let msg = ''
    if (!el.validity.valid) {
      const m = rule.message
      const flag = FLAGS.find((f) => el.validity[f]) ?? ''
      // (a message that is '' is no message, not no rule: the browser's own then, D356)
      msg = typeof custom === 'string' && el.validity.customError ? custom : (typeof m === 'string' ? m : m?.[flag as keyof typeof m]) || el.validationMessage || 'invalid'
    }
    messages[name] = msg
    el.setAttribute('aria-invalid', '' + !!bad(name)) // a server error (setError) counts too
  }

  const self: Form<Schema> = {
    values,
    errors: new Proxy(messages, { get: (m, k: string) => forced[k] || (touched[k] || attempted() ? m[k] : '') }),
    touched,
    checking,
    get valid() {
      return !names.some((k) => bad(k) || checking[k])
    },
    get submitting() {
      return submitting()
    },
    field: (name) => (el) => {
      const rule = schema[name]
      // (dev: a name the schema has not, said with the names it has; 0 B in builds, D356)
      if (import.meta.env?.DEV && !rule) throw new Error(`@qatjs/form: field("${name}") is not in this form's schema (it has: ${names.join(', ')})`)
      els.set(name, el)
      // (the schema's type first: a plain <input> whose schema says checkbox was read as text, its value put out, D367)
      if (rule.type && el.localName == 'input' && !el.getAttribute('type')) (el as HTMLInputElement).type = rule.type
      const box = el.type === 'checkbox'
      // (D356: a radio is one of several inputs of the name — the field is the checked one's value,
      // and each keeps its own; a <select multiple> is the list of what is selected)
      const radio = el.type === 'radio'
      const many = (el as HTMLSelectElement).multiple && (el as HTMLSelectElement).options
      el.name ||= name
      // (a pattern the browser cannot compile is ignored by it — the field is then valid whatever
      // is typed, and only the console says so, in the browser's own words. Said in a build too,
      // since D354: it was `qatjs dev`'s alone, and a pattern that comes from data is first wrong
      // where the users are)
      if (rule.pattern !== undefined)
        try {
          new RegExp(`^(?:${rule.pattern instanceof RegExp ? rule.pattern.source : rule.pattern})$`, 'v')
        } catch (e) {
          console.error(`@qatjs/form: the pattern of "${name}" is not valid, so the browser ignores it (a pattern is compiled with the v flag: in a class, escape ( ) [ ] { } / - |): ${(e as Error).message}`)
        }
      for (const a of ATTRS) {
        const v = rule[a]
        if (v !== undefined && v !== false) el.setAttribute(a.toLowerCase(), v instanceof RegExp ? v.source : v === true ? '' : String(v))
      }
      const read = () => ((el as HTMLInputElement).type === 'checkbox' ? (el as HTMLInputElement).checked : (el as HTMLInputElement).type === 'number' ? (el as HTMLInputElement).valueAsNumber : many ? [...many].filter((o) => o.selected).map((o) => o.value) : el.value)
      const onInput = () => {
        if (radio && !(el as HTMLInputElement).checked) return
        const v = read()
        values[name] = v !== v ? undefined : v // (NaN, an empty number field: no value)
        forced[name] = ''
      }
      const onBlur = () => (touched[name] = true)
      // (resumed: what the user typed before the page resumed is kept)
      if (box || radio ? (el as HTMLInputElement).checked != (el as HTMLInputElement).defaultChecked : el.value != ((el as HTMLInputElement).defaultValue ?? el.value)) onInput()
      const type = box || radio || el.tagName === 'SELECT' ? 'change' : 'input'
      el.addEventListener(type, onInput)
      el.addEventListener('blur', onBlur)
      // values → element, and validity whenever any value changes (rules may compare fields)
      const show = () => {
        const v = values[name]
        if (box) (el as HTMLInputElement).checked = !!v
        else if (radio) (el as HTMLInputElement).checked = el.value == v
        else if (many) for (const o of many) o.selected = [].concat(v ?? []).includes(o.value as never)
        else if (read() !== v) el.value = v ?? ''
      }
      effect(() => {
        show()
        for (const k of names) void values[k]
        check(name)
      })
      // (a select's options that come after it — a load's: the value it could not show, shown, D356)
      const late = (el as HTMLSelectElement).options && new MutationObserver(show)
      late && late.observe(el, { childList: true, subtree: true })
      onCleanup(() => {
        late && late.disconnect()
        el.removeEventListener(type, onInput)
        el.removeEventListener('blur', onBlur)
        // (a field no longer on the page holds no error: it cannot keep the form invalid — unless
        // another input has the name by now: a second layout's, D356)
        if (els.get(name) == el) els.delete(name), (messages[name] = '')
      })
    },
    // (the handler is kept for the server: it runs there when the form is posted without JavaScript)
    // (a submit while one is pending — Enter in a field, the button disabled — is ignored: `submitting`
    // is the only state, D262)
    submit: (handler) => (((self as any).qh = handler), async (event) => {
      event?.preventDefault()
      if (submitting()) return
      attempted.set(true)
      names.forEach(check)
      // (a rule that has not answered: waited for, `submitting` meanwhile — a second submit is ignored)
      if (names.some((k) => checking[k])) {
        submitting.set(true)
        await Promise.all(names.map((k) => asked[k]?.p))
        submitting.set(false)
      }
      const first = names.find(bad)
      if (first) return els.get(first)?.focus()
      submitting.set(true)
      try {
        await handler(JSON.parse(JSON.stringify(raw(values))))
      } finally {
        submitting.set(false)
      }
    }),
    setError: (name, message) => void (forced[name] = message),
    reset() {
      Object.assign(values, initial())
      for (const k of names) (touched[k] = false), (forced[k] = ''), asked[k]?.c.abort(), (asked[k] = undefined), (checking[k] = false)
      attempted.set(false)
    },
  }
  server?.(self, schema, values, messages, forced, attempted, els)
  // (dev, with the devtools on the page: why a field is invalid, down to its constraint; 0 B in builds)
  if (import.meta.env?.DEV) (globalThis as any).__qat_dev_form?.(self, { schema, values, messages, forced, touched, attempted, submitting, els })
  return self
}
