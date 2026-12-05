// @vitest-environment happy-dom
// Forms from a backend contract and from Standard Schema validators (Phase 9a B2, additions §6.4):
// each constraint kind as native validation, nested fields as a nested body, the submit calling the
// operation, 422 problem details mapped back to fields by path, and zod and valibot schemas.
import { root } from '@qatjs/core'
import { afterEach, describe, expect, it, vi } from 'vitest'
import * as v from 'valibot'
import { z } from 'zod'
import { type Contract, formFor, problems } from '../src/contract'

afterEach(() => (document.body.innerHTML = ''))
const input = (attrs = '') => {
  document.body.insertAdjacentHTML('beforeend', `<input ${attrs}>`)
  return document.body.lastElementChild as HTMLInputElement
}
const type = (el: HTMLInputElement, value: string) => {
  el.value = value
  el.dispatchEvent(new Event('input'))
  el.dispatchEvent(new Event('blur'))
}
/** an ApiError as the generated client throws it */
const apiError = (status: number, body: unknown) => Object.assign(new Error(`HTTP ${status}`), { status, body })

// (the shape `qatjs api` writes for POST /users with an address)
const USERS_CREATE: Contract = {
  op: 'users.create',
  body: 'json',
  fields: {
    email: { required: true, type: 'email', maxLength: 40 },
    name: { required: true, minLength: 2, maxLength: 20 },
    age: { type: 'number', min: 13, max: 130, step: 1 },
    id: { pattern: '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}' },
    role: { required: true, enum: ['admin', 'member'] },
    newsletter: { type: 'checkbox' },
    'address.city': { required: true },
    'address.zip': { pattern: '[0-9]{5}' },
  },
  skipped: ['tags'],
}
const mount = (f: ReturnType<typeof formFor>, names: string[]) => {
  const els = Object.fromEntries(names.map((n) => [n, input(n === 'newsletter' ? 'type="checkbox"' : '')]))
  root(() => names.forEach((n) => f.field(n)(els[n])))
  return els
}

describe('form(api.users.create): the contract as native constraint validation', () => {
  it('each constraint kind lands on the element: required, type, length, range, step, pattern', () => {
    const f = formFor(async () => {}, USERS_CREATE)
    const el = mount(f, Object.keys(USERS_CREATE.fields))
    expect([el.email.type, el.email.required, el.email.maxLength]).toEqual(['email', true, 40])
    expect([el.name.minLength, el.name.maxLength]).toEqual([2, 20])
    expect([el.age.type, el.age.min, el.age.max, el.age.step]).toEqual(['number', '13', '130', '1'])
    expect(el.id.getAttribute('pattern')).toMatch(/^\[0-9a-fA-F\]\{8\}/)
    expect(el.newsletter.type).toBe('checkbox')
    expect(el['address.city'].required).toBe(true)
  })
  it('an enum member outside the list is invalid, with the list as the message', async () => {
    const f = formFor(async () => {}, USERS_CREATE)
    const el = mount(f, ['role'])
    type(el.role, 'owner')
    expect(f.errors.role).toBe('admin, member')
    type(el.role, 'member')
    expect(f.errors.role).toBe('')
  })
  it('submit(): the operation with the nested body and the other params; no call while invalid', async () => {
    const calls: any[] = []
    const f = formFor(async (p: any) => calls.push(p), USERS_CREATE, { params: () => ({ org: 'acme' }) })
    const el = mount(f, ['email', 'name', 'role', 'age', 'address.city', 'address.zip'])
    await f.submit()()
    expect(calls).toEqual([])
    type(el.email, 'ada@example.com')
    type(el.name, 'Ada')
    type(el.role, 'admin')
    type(el.age, '36')
    type(el['address.city'], 'Baku')
    await f.submit()()
    expect(calls).toEqual([{ org: 'acme', body: { email: 'ada@example.com', name: 'Ada', role: 'admin', age: 36, newsletter: false, address: { city: 'Baku' } } }])
  })
  it('submit(handler): the handler gets the nested body instead', async () => {
    let got: any
    const f = formFor(async () => {}, { op: 'x', body: 'json', fields: { 'a.b': {}, c: {} }, skipped: [] }, { initial: { 'a.b': 'B', c: 'C' } })
    mount(f, ['a.b', 'c'])
    await f.submit((body) => (got = body))()
    expect(got).toEqual({ a: { b: 'B' }, c: 'C' })
  })
})

describe('422 problem details mapped back to the fields by path', () => {
  const failing = (body: unknown) => async () => {
    throw apiError(422, body)
  }
  const valid = async (f: ReturnType<typeof formFor>) => {
    const el = mount(f, ['email', 'name', 'role', 'address.city'])
    type(el.email, 'ada@example.com')
    type(el.name, 'Ada')
    type(el.role, 'admin')
    type(el['address.city'], 'Baku')
  }
  it('ASP.NET ValidationProblemDetails: PascalCase keys, nested paths', async () => {
    const f = formFor(failing({ title: 'One or more validation errors occurred.', status: 422, errors: { Email: ['The email is taken.'], 'Address.City': ['Unknown city.'] } }), USERS_CREATE)
    await valid(f)
    await f.submit()()
    expect([f.errors.email, f.errors['address.city']]).toEqual(['The email is taken.', 'Unknown city.'])
  })
  it('FastAPI: detail[].loc after "body"', async () => {
    const f = formFor(failing({ detail: [{ loc: ['body', 'address', 'city'], msg: 'field required', type: 'missing' }] }), USERS_CREATE)
    await valid(f)
    await f.submit()()
    expect(f.errors['address.city']).toBe('field required')
  })
  it('RFC 9457 errors[].pointer and JSON:API source.pointer', async () => {
    expect(problems({ errors: [{ pointer: '#/address/city', detail: 'bad' }] })).toEqual([['address.city', 'bad']])
    expect(problems({ errors: [{ source: { pointer: '/data/attributes/email' }, detail: 'taken' }] })).toEqual([['email', 'taken']])
    expect(problems({ 'invalid-params': [{ name: 'age', reason: 'too young' }] })).toEqual([['age', 'too young']])
  })
  it('Laravel and Rails maps; array indexes as dots', () => {
    expect(problems({ message: 'The given data was invalid.', errors: { email: ['The email has already been taken.'] } })).toEqual([['email', 'The email has already been taken.']])
    expect(problems({ name: ["can't be blank"], 'lines[0].sku': ['unknown'] })).toEqual([
      ['name', "can't be blank"],
      ['lines.0.sku', 'unknown'],
    ])
  })
  it('a 422 that names no field of the form, and any other error, are thrown on', async () => {
    const f = formFor(failing({ errors: { other: ['x'] } }), USERS_CREATE)
    await valid(f)
    await expect(f.submit()()).rejects.toMatchObject({ status: 422 })
    const g = formFor(async () => {
      throw apiError(500, null)
    }, USERS_CREATE)
    await valid(g)
    await expect(g.submit()()).rejects.toMatchObject({ status: 500 })
  })
})

describe('Standard Schema: zod and valibot', () => {
  it('form({ schema: zod }): fields from its shape, its messages on the fields', async () => {
    const S = z.object({ email: z.string().email('Enter an email'), nick: z.string().min(3, 'Three letters at least').optional() })
    const f = formFor(null, null, { schema: S })
    const el = mount(f, ['email', 'nick'])
    expect([el.email.required, el.nick.required]).toEqual([true, false])
    type(el.email, 'nope')
    type(el.nick, 'ab')
    expect([f.errors.email, f.errors.nick]).toEqual(['Enter an email', 'Three letters at least'])
    type(el.email, 'a@b.co')
    type(el.nick, 'abc')
    expect([f.errors.email, f.errors.nick]).toEqual(['', ''])
  })
  it('form({ schema: valibot }): the same', async () => {
    const S = v.object({ email: v.pipe(v.string(), v.email('Enter an email')), age: v.optional(v.number()) })
    const f = formFor(null, null, { schema: S as any })
    const el = mount(f, ['email'])
    expect(el.email.required).toBe(true)
    type(el.email, 'nope')
    expect(f.errors.email).toBe('Enter an email')
    let got: any
    type(el.email, 'a@b.co')
    await f.submit((b) => (got = b))()
    expect(got).toEqual({ email: 'a@b.co' })
  })
  it('form(api.users.create, { schema }): the contract first, the schema refines it', async () => {
    const S = z.object({ name: z.string().refine((s) => s !== 'root', 'That name is reserved') }).passthrough()
    const f = formFor(async () => {}, USERS_CREATE, { schema: S })
    const el = mount(f, ['name', 'email'])
    expect(el.email.type).toBe('email')
    type(el.name, 'root')
    expect(f.errors.name).toBe('That name is reserved')
    type(el.name, 'x')
    // (the contract's own rule, minLength 2: native)
    expect(f.errors.name).not.toBe('')
  })
  it('form(api.x.create, { schema }) of some fields: what the schema made of them is laid over the body, the contract’s others stay (D369)', async () => {
    const C: Contract = { op: 'items.create', body: 'Item', fields: { qty: { required: true }, code: { required: true }, 'place.city': {} }, skipped: [] }
    const S = z.object({ qty: z.string().transform(Number) })
    const calls: any[] = []
    const f = formFor(async (p: any) => calls.push(p), C, { schema: S })
    const el = mount(f, ['qty', 'code', 'place.city'])
    type(el.qty, '12')
    type(el.code, 'A')
    type(el['place.city'], 'Baku')
    await f.submit()()
    expect(calls).toEqual([{ body: { qty: 12, code: 'A', place: { city: 'Baku' } } }])
  })
  describe('what nobody writes on purpose (D356)', () => {
    it('an issue of the whole form (zod’s refine() with no path) is not swallowed: the submit rejects with it — it returned, and nothing was said or sent', async () => {
      const S = z.object({ password: z.string(), again: z.string() }).refine((d) => d.password === d.again, 'The passwords differ')
      const f = formFor(null, null, { schema: S as any })
      const el = mount(f, ['password', 'again'])
      type(el.password, 'a')
      type(el.again, 'b')
      const handler = vi.fn()
      await expect(f.submit(handler)()).rejects.toThrow('The passwords differ')
      expect(handler).not.toHaveBeenCalled()
      type(el.again, 'a')
      await f.submit(handler)()
      expect(handler).toHaveBeenCalledTimes(1)
    })
    it('problems(): a body that is not what its shape promised gives what it can, and never throws (the 422 itself was lost behind a TypeError)', () => {
      for (const body of [{ errors: [null] }, { detail: [null] }, { detail: [{ loc: 'body', msg: 'm' }] }, { 'invalid-params': [{}] }, { 'invalid-params': [null] }]) expect(() => problems(body)).not.toThrow()
      expect(problems({ errors: { email: [], name: null, city: { message: 'Unknown city' }, zip: ['Bad zip', 'x'] } })).toEqual([
        ['city', 'Unknown city'],
        ['zip', 'Bad zip'],
      ])
      expect(problems({ detail: [{ loc: 'email', msg: 'm' }] })).toEqual([['email', 'm']])
    })
    it('a field named __proto__.x writes no prototype', async () => {
      const f = formFor(null, { op: 'x', body: 'X', fields: { '__proto__.polluted': {}, name: {} }, skipped: [] })
      const el = mount(f, ['__proto__.polluted', 'name'])
      type(el['__proto__.polluted'], 'yes')
      type(el.name, 'n')
      let got: any
      await f.submit((b) => (got = b))()
      expect([({} as any).polluted, got]).toEqual([undefined, { name: 'n' }])
      delete (Object.prototype as any).polluted
    })
    it('a field named constructor.prototype.x writes no prototype either (D375)', async () => {
      const f = formFor(null, { op: 'x', body: 'X', fields: { 'constructor.prototype.polluted': {}, name: {} }, skipped: [] })
      const el = mount(f, ['constructor.prototype.polluted', 'name'])
      type(el['constructor.prototype.polluted'], 'yes')
      type(el.name, 'n')
      let got: any
      await f.submit((b) => (got = b))()
      expect([({} as any).polluted, got]).toEqual([undefined, { name: 'n' }])
      delete (Object.prototype as any).polluted
    })
  })

  it('the handler is given what the schema made of the values: a text zod turned into a number (D368)', async () => {
    const S = z.object({ count: z.string().transform(Number) })
    const got: unknown[] = []
    const f = formFor(null, null, { schema: S })
    const el = mount(f, ['count'])
    type(el.count, '12')
    await f.submit((body: unknown) => got.push(body))()
    expect(got).toEqual([{ count: 12 }])
  })
})
