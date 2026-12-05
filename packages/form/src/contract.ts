// SPDX-License-Identifier: MIT
/**
 * Forms from a backend contract and from Standard Schema validators (Phase 9a B2, additions §6.4),
 * over `form()` unchanged:
 *
 *   form(api.users.create)                 the operation's request schema (`qatjs api`): fields,
 *                                          required, length, range, enum, format; submit calls it
 *   form(api.users.create, { schema })     the contract first, the schema refines it
 *   form({ schema: zodSchema })            a Standard Schema validator alone (zod, valibot, arktype)
 *
 * The compiler writes these calls as `formFor(op, contract, options)` from this entry: the app pays
 * for it only where it binds such a form. Messages land on native constraint validation
 * (`setCustomValidity`), as `form()`'s do. A 422 response with a problem-details body (RFC 9457
 * `errors`, ASP.NET `errors` map, FastAPI `detail[].loc`, Laravel/Rails maps, JSON:API pointers) is
 * mapped back to the fields by path.
 *
 * @example
 * let f = form(api.users.create)
 * <form novalidate on:submit={f.submit()}> <input ref={f.field('email')} /> … </form>
 */
import { type FieldRule, type Form, form } from '@qatjs/form'

/** one field of an operation's body, as `qatjs api` writes it */
export interface ContractField {
  type?: FieldRule['type']
  required?: boolean
  minLength?: number
  maxLength?: number
  min?: number
  max?: number
  step?: number
  pattern?: string
  enum?: readonly (string | number | boolean)[]
}
/** an operation's form (`UsersCreateForm` in the generated client) */
export interface Contract {
  readonly op: string
  readonly body: string
  readonly fields: Readonly<Record<string, ContractField>>
  readonly skipped: readonly string[]
}
/** the Standard Schema interface (v1): what zod, valibot and arktype implement */
export interface StandardSchema<Output = unknown> {
  readonly '~standard': {
    readonly version: 1
    readonly vendor: string
    validate(value: unknown): { value?: unknown; issues?: readonly { message: string; path?: readonly (PropertyKey | { key: PropertyKey })[] }[] } | Promise<unknown>
    /** the validated value's type (zod, valibot and arktype give it): the form's fields */
    readonly types?: { readonly input: unknown; readonly output: Output }
  }
}
/** what a Standard Schema validator gives: its output type, else any record */
export type OutputOf<S> = S extends { readonly '~standard': { readonly types?: { readonly output: infer O } } } ? (unknown extends O ? Record<string, unknown> : O) : Record<string, unknown>
export interface ContractOptions {
  /** a Standard Schema validator: refines the contract's fields, or alone gives them */
  schema?: StandardSchema
  /** messages per field, as `form()` takes them */
  messages?: Record<string, FieldRule['message']>
  /** initial values, by field name (`address.city` for a nested one) */
  initial?: Record<string, unknown>
  /** the operation's other params (path, query) for the submit: `() => ({ id })` */
  params?: () => Record<string, unknown>
}
type Op = ((params: any, init?: any) => Promise<unknown>) | null

/** a body's field names: its keys, nested objects' as `address.city` */
export type Paths<T> = T extends readonly unknown[] ? never : string extends keyof T ? string : T extends object ? { [K in keyof T & string]: NonNullable<T[K]> extends readonly unknown[] ? K : NonNullable<T[K]> extends Blob ? never : NonNullable<T[K]> extends object ? `${K}.${Paths<NonNullable<T[K]>>}` : K }[keyof T & string] : never
type Rules = Record<string, FieldRule<any>>
/** `form()`'s form, over a body `B`: `submit()` calls the operation, `submit(handler)` the handler with the body */
export interface ContractForm<B> extends Omit<Form<Rules>, 'submit' | 'field' | 'errors' | 'touched' | 'setError'> {
  readonly errors: Record<Paths<B> & string, string>
  readonly touched: Record<Paths<B> & string, boolean>
  field(name: Paths<B> & string): (el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement) => void
  setError(name: Paths<B> & string, message: string): void
  submit(handler?: (body: B) => unknown): (event?: Event) => Promise<void>
}

const { entries, fromEntries, keys } = Object

/** a part of a field's path that names an object's prototype, not a field */
const unsafe = (k: string) => k == '__proto__' || k == 'constructor' || k == 'prototype'

/** `a.b` field names → `{ a: { b } }` (the body the operation takes) */
const nest = (values: Record<string, unknown>) => {
  const out: any = {}
  for (const [k, v] of entries(values)) {
    const path = k.split('.')
    let o = out
    // (a name that would write the prototype of every object is no field, D356 — and
    // `constructor.prototype.x` reaches it as `__proto__.x` does: it wrote Object.prototype, D375)
    if (path.some(unsafe)) continue
    for (const p of path.slice(0, -1)) o = o[p] ??= {}
    if (v !== '' && v !== undefined) o[path[path.length - 1]] = v
  }
  return out
}
const issuePath = (i: { path?: readonly (PropertyKey | { key: PropertyKey })[] }) => (i.path ?? []).map((p) => String(typeof p === 'object' ? p.key : p)).join('.')
/** a Standard Schema object's fields and whether each is required: zod's `shape`, valibot's `entries` */
const shapeOf = (s: any): Record<string, boolean> => {
  const shape = s?.shape ?? s?.entries ?? s?._def?.shape?.() ?? {}
  return fromEntries(keys(shape).map((k) => [k, !!(shape[k]?.['~standard']?.validate(undefined) as any)?.issues]))
}

/** `b` laid over `a`: a record into a record, field by field; anything else is `b` */
const over = (a: any, b: any): any => {
  if (!(a && b && a.constructor == Object && b.constructor == Object)) return b
  for (const k of keys(b)) if (!unsafe(k)) a[k] = over(a[k], b[k])
  return a
}

/** a 422 body's errors as `[path, message]`, whatever the backend's shape */
export function problems(body: any): [string, string][] {
  const out: [string, string][] = []
  // (D356: a body is the server's, and not always what its shape promises — an entry that is null,
  // a `loc` that is one name, a message that is a list of none or a record: each gives what it can)
  const text = (v: any): string => (Array.isArray(v) ? text(v[0]) : v && typeof v === 'object' ? text(v.message ?? v.detail ?? v.msg) : v == null ? '' : String(v))
  const push = (path: unknown, message: unknown) => text(message) && out.push([String(path ?? ''), text(message)])
  const map = (m: any) => m && typeof m === 'object' && !Array.isArray(m) && entries(m).forEach(([k, v]) => push(k, v))
  if (Array.isArray(body?.detail)) for (const d of body.detail) push([].concat(d?.loc ?? []).filter((x: any) => x !== 'body').join('.'), d?.msg ?? d)
  else if (Array.isArray(body?.errors)) for (const e of body.errors) push(String(e?.pointer ?? e?.source?.pointer ?? e?.name ?? e?.field ?? '').replace(/^#?\/(data\/attributes\/)?/, '').replaceAll('/', '.'), e?.detail ?? e?.message ?? e?.reason)
  else if (body?.errors) map(body.errors)
  else if (Array.isArray(body?.['invalid-params'])) for (const e of body['invalid-params']) push(e?.name, e?.reason)
  else if (body && typeof body === 'object' && entries(body).length && entries(body).every(([, v]) => Array.isArray(v))) map(body)
  return out.map(([p, m]) => [p.replace(/\[(\d+)\]/g, '.$1'), m])
}

/**
 * A form over an operation's contract (or a Standard Schema validator): `form()`'s fields and
 * errors, `submit()` calling the operation with the typed body and mapping a 422 to the fields.
 */
export function formFor(op: Op, contract: Contract | null, options: ContractOptions = {}): ContractForm<any> {
  const std = options.schema?.['~standard']
  const fields: Record<string, ContractField> = { ...contract?.fields }
  if (std && !contract) for (const [k, required] of entries(shapeOf(options.schema))) fields[k] = required ? { required } : {}
  const names = keys(fields)
  /** the schema's message for `name` with these values ('' when none; an async validator is checked at submit) */
  const refined = (name: string, values: Record<string, unknown>) => {
    if (!std) return ''
    const r = std.validate(nest(values)) as any
    return (r?.issues ?? []).find((i: any) => issuePath(i) === name)?.message ?? ''
  }
  const schema = fromEntries(
    names.map((k) => {
      const { enum: list, ...rule } = fields[k]
      const one: FieldRule<any> = {
        ...rule,
        message: options.messages?.[k],
        validate: (v, all) => (list && v !== '' && v != null && !list.some((x) => String(x) === String(v)) ? `${list.join(', ')}` : refined(k, all) || true),
      }
      return [k, one]
    }),
  )
  const f = form(schema, { initial: options.initial as any })
  const run = f.submit
  // (submit(): the operation; submit(handler): the handler, with the nested body)
  ;(f as any).submit = (handler?: (body: any) => unknown) =>
    run(async (values) => {
      let body = nest(values)
      // (an async Standard Schema validator: checked here, its issues shown on their fields)
      if (std) {
        const r = (await std.validate(body)) as any
        if (r?.issues?.length) {
          // (an issue of no field — zod's refine() with no path, "the passwords differ" — has
          // nowhere to show: the submit rejects with it, as with a 422 that names no field. It
          // returned, and nothing was said or sent, D356)
          const lost = r.issues.filter((i: any) => !(names.includes(issuePath(i)) && (f.setError(issuePath(i), i.message), 1)))
          if (lost.length == r.issues.length) throw Object.assign(new Error(lost[0].message), { issues: r.issues })
          return
        }
        // (what the schema made of the values — a text it turned into a number — is what the
        // handler's type says it is given: it was given the values as typed, D368)
        // (beside a contract the schema says more about some fields, not what the body is: its
        // output is laid over the body — a schema of one field left the contract's others out
        // of what was sent, D369)
        if (r && 'value' in r) body = contract ? over(body, r.value) : r.value
      }
      try {
        return await (handler ? handler(body) : op?.({ ...options.params?.(), body }))
      } catch (e: any) {
        if (e?.status !== 422) throw e
        const mapped = problems(e.body).filter(([p, m]) => {
          const name = names.find((n) => n === p) ?? names.find((n) => n.toLowerCase() === p.toLowerCase())
          return name && (f.setError(name, m), true)
        })
        if (!mapped.length) throw e
      }
    })
  return f as unknown as ContractForm<any>
}
