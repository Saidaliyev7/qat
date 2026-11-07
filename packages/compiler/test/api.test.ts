// `qatjs api`'s client in the compiler (Phase 9a B1): a load of an operation is keyed by the operation
// and its params unless `key` is written; the generated module's operations are program-graph
// nodes, and the handlers and loads that call them have `calls` to them (`qatjs check --api-drift`
// names the callers from these).
import { describe, expect, it } from 'vitest'
import { compile, moduleGraph } from '../src/index'

const code = (src: string) => {
  const r = compile(src, { filename: 'src/user.qx' })
  const errors = r.diagnostics.filter((d) => d.severity === 'error')
  if (errors.length) throw new Error(errors.map((d) => `${d.code} ${d.message}`).join('\n'))
  return r.code
}

describe('load of an operation: keyed by operation and params', () => {
  it('no key: the operation and its params, read reactively; the load ctx passed on', () => {
    const out = code(`import { api } from './api'
export default function User({ id }) {
  let page = state(1)
  let u = load((c) => api.users.get({ id, page }, c))
  return <p on:click={() => page++}>{u.data?.name}</p>
}`)
    expect(out).toContain(`createLoad((c) => _u$1(api).users.get({ id: props.id, page: page() }, c), { key: () => ["users.get", { id: props.id, page: page() }] })`)
  })
  it('no params: the operation alone; other options kept', () => {
    const out = code(`import { api } from './api/index'
export default function L() {
  let all = load(() => api.users.list(), { stale: 1000 })
  return <p>{all.data?.length}</p>
}`)
    expect(out).toContain(`{ key: () => ["users.list"], stale: 1000 }`)
  })
  it('a written key wins; anything else is left as it is', () => {
    const out = code(`import { api } from './api'
import { other } from './other'
import * as remote from 'some-package'
export default function U({ id }) {
  let a = load(() => api.users.get({ id }), { key: ['mine', id] })
  let b = load(() => other.users.get({ id }))
  let c = load(() => api.users.get({ id }).then((x) => x.name))
  let d = load(async () => api.users.get({ id }))
  let e = load(() => remote.api.users.get({ id }))
  return <p>{a.data}{b.data}{c.data}{d.data}{e.data}</p>
}`)
    expect(out).toContain(`{ key: () => ['mine', props.id] }`)
    expect(out.match(/"users\.get"/g)).toBeNull()
  })
})

describe('the program graph: operations as nodes, their callers', () => {
  const client = `function operation<P, R>(id: string, method: string, path: string, spec: unknown, optional: boolean) {
  return async (p: P): Promise<R> => { void id; void method; void path; void spec; void optional; void p; return undefined as R }
}
export const api = {
  users: {
    get: operation<{ id: string }, { name: string }>("users.get", "GET", "/users/{id}", {}, false),
    create: operation<{ body: { name: string } }, { id: string }>("users.create", "POST", "/users", {}, false),
  },
  orders: { list: operation<{}, unknown[]>("orders.list", "GET", "/orders", {}, true) },
}
export const meta = { schema: 1 } as const`
  it('the generated module: a node per operation, named by method and path', () => {
    const g = moduleGraph('src/api/index.ts', client)!
    const ops = g.nodes.filter((n) => n.kind === 'operation')
    expect(ops.map((n) => [n.id, n.name])).toEqual([
      ['api.users.get', 'GET /users/{id}'],
      ['api.users.create', 'POST /users'],
      ['api.orders.list', 'GET /orders'],
    ])
    expect(g.exports.api).toBe('api')
  })
  it("a handler's and a load's calls name the operation (resolved across files by the toolchain)", () => {
    const r = compile(
      `import { api } from './api'
export default function User({ id }) {
  let u = load((c) => api.users.get({ id }, c))
  return <button on:click={() => api.users.create({ body: { name: 'x' } })}>{u.data?.name}</button>
}`,
      { filename: 'src/user.qx', program: true },
    )
    const g = r.meta.program!
    const load = g.nodes.find((n) => n.id === 'User.u')!
    expect(load.calls).toEqual([{ spec: './api', name: 'api', path: ['users', 'get'] }])
    const handler = g.nodes.find((n) => n.kind === 'handler')!
    expect(handler.calls).toEqual([{ spec: './api', name: 'api', path: ['users', 'create'] }])
  })
})

describe('form(api.x.y) and form({ schema }): written as formFor from @qatjs/form/contract', () => {
  it('an operation: its generated form passed along; a Standard Schema alone; any other form untouched', () => {
    const out = code(`import { form } from '@qatjs/form'
import { api } from './api'
import { z } from 'zod'
const S = z.object({ name: z.string() })
export default function Signup() {
  let f = form(api.users.create)
  let g = form(api.users.findOne, { schema: S })
  let h = form({ schema: S })
  let k = form({ email: { type: 'email' } })
  let m = form({ schema: { type: 'text' } })
  return <form on:submit={f.submit()}><input ref={f.field('email')} />{g.valid}{h.valid}{k.valid}{m.valid}</form>
}`)
    expect(out).toContain(`import { formFor } from '@qatjs/form/contract'`)
    expect(out).toContain(`import { UsersCreateForm, UsersFindOneForm } from './api'`)
    expect(out).toContain('let f = formFor(api.users.create, UsersCreateForm)')
    expect(out).toContain('let g = formFor(api.users.findOne, UsersFindOneForm, { schema: S })')
    expect(out).toContain('let h = formFor(null, null, { schema: S })')
    expect(out).toContain("let k = form({ email: { type: 'email' } })")
    // (a field named schema, with its rule: form()'s own)
    expect(out).toContain("let m = form({ schema: { type: 'text' } })")
  })
  it('the graph: the form calls the operation and binds its fields; the operation carries its contract', () => {
    const r = compile(
      `import { form } from '@qatjs/form'
import { api } from './api'
export default function Signup() {
  let f = form(api.users.create)
  return <form on:submit={f.submit()}><input ref={f.field('email')} /><input ref={f.field('nickname')} /></form>
}`,
      { filename: 'src/signup.qx', program: true },
    )
    const fnode = r.meta.program!.nodes.find((n) => n.kind === 'form')!
    expect(fnode).toMatchObject({ calls: [{ spec: './api', name: 'api', path: ['users', 'create'] }], fields: ['email', 'nickname'] })
    const g = moduleGraph(
      'src/api/index.ts',
      `function operation(id: string, method: string, path: string, spec: unknown, optional: boolean) { return async () => [id, method, path, spec, optional] }
export const UsersCreateForm = { op: "users.create", body: "json", fields: {"email":{"required":true,"type":"email"},"role":{"required":true,"enum":["admin","member"]},"age":{"type":"number","min":13}}, skipped: [] } as const
export const api = { users: { create: operation("users.create", "POST", "/users", {}, false) } }`,
    )!
    expect(g.nodes.find((n) => n.id === 'api.users.create')).toMatchObject({
      fields: ['email', 'role', 'age'],
      contract: { email: { type: 'email', required: true }, role: { type: 'enum', required: true, enum: ['admin', 'member'] }, age: { type: 'number', required: false } },
    })
  })
})
