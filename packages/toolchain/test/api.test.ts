// `qatjs api` (Phase 9a B1, additions §6.4): a typed client from an OpenAPI document. The corpus is
// twelve documents in the shapes their generators write (NestJS, .NET Swashbuckle, Spring springdoc,
// FastAPI, Go oapi-codegen, Rails rswag, Laravel l5-swagger, a Stripe-style API, Swagger 2.0,
// oneOf with discriminators, circular references, binary uploads): each generates, and the
// clients type-check under `strict`. A URL source's token is used and never written; drift names
// the changed operations and their callers from the program graph; `--validate` is dev only.
import { spawn, spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { transformSync } from 'esbuild'
import { api, apiDrift, generate, hashOf, loadSource, operations, sourceHeaders } from '../src/api.js'
import { compress } from '../src/compress.js'

const repo = join(import.meta.dirname, '../../..')
const bin = join(import.meta.dirname, '../bin/qatjs.js')
const corpus = join(import.meta.dirname, 'fixtures/openapi')
const out = join(import.meta.dirname, '.out/api')
// (the workspace's TypeScript's own bin, through node — node_modules/.bin/tsc is a shell shim, not
// runnable on Windows; through its package.json's `bin`: TypeScript 7 does not export ./bin/tsc)
const tsPkg = createRequire(join(repo, 'package.json')).resolve('typescript/package.json')
const tsc = join(dirname(tsPkg), JSON.parse(readFileSync(tsPkg, 'utf8')).bin.tsc)
const run = (args: string[], o: { cwd: string; env?: Record<string, string> }) => spawnSync(process.execPath, [bin, ...args], { cwd: o.cwd, encoding: 'utf8', env: { ...process.env, ...o.env } })
/** the same, without blocking this process (its own HTTP server must answer the child) */
const runAsync = (args: string[], o: { cwd: string; env?: Record<string, string> }) =>
  new Promise<{ status: number | null; stdout: string; stderr: string }>((resolve) => {
    const c = spawn(process.execPath, [bin, ...args], { cwd: o.cwd, env: { ...process.env, ...o.env } })
    let stdout = ''
    let stderr = ''
    c.stdout.on('data', (d) => (stdout += d))
    c.stderr.on('data', (d) => (stderr += d))
    c.on('close', (status) => resolve({ status, stdout, stderr }))
  })
const write = (dir: string, files: Record<string, string>) => {
  rmSync(dir, { recursive: true, force: true })
  for (const [f, t] of Object.entries(files)) mkdirSync(join(dir, f, '..'), { recursive: true }), writeFileSync(join(dir, f), t)
  return dir
}
/** every file under `dir`, as text */
const texts = (dir: string): string[] => readdirSync(dir, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => readFileSync(join(e.parentPath, e.name), 'utf8'))

beforeAll(() => mkdirSync(out, { recursive: true }))
afterAll(() => rmSync(out, { recursive: true, force: true }))

describe('the corpus: twelve documents, generated and type-checked', () => {
  const docs = readdirSync(corpus).sort()
  it('has the twelve kinds', () => expect(docs).toHaveLength(12))
  it('each generates; all type-check together under strict (with a usage file per kind)', async () => {
    const dir = join(out, 'corpus')
    rmSync(dir, { recursive: true, force: true })
    const counts: Record<string, number> = {}
    for (const f of docs) {
      const { doc, warnings } = await loadSource(f, { root: corpus })
      if (f === 'swagger2.json') expect(warnings[0]).toMatch(/^QX-API-SWAGGER2/)
      else expect(warnings).toEqual([])
      const g = generate(doc, { source: f, hash: hashOf(doc), validate: true })
      counts[f] = g.operations.length
      const d = join(dir, f.replace(/\.\w+$/, ''))
      mkdirSync(d, { recursive: true })
      for (const [n, t] of Object.entries(g.files)) writeFileSync(join(d, n), t)
    }
    expect(Object.values(counts).every((n) => n >= 3)).toBe(true)
    // (what an app writes: typed results, the error union, a required param, binary in and out)
    writeFileSync(
      join(dir, 'use.ts'),
      `import { api as nest, ApiError, type ErrorOf } from './nestjs/index'
import { api as files } from './upload/index'
import { api as shelter, type Animal } from './discriminator/index'
import { api as tree, type TreeNode } from './circular/index'
import { api as pets } from './swagger2/index'
import { api as fast } from './fastapi/index'
import { api as dotnet } from './dotnet/index'
export async function use(signal: AbortSignal) {
  const u = await nest.users.findOne({ id: '1' }, { signal })
  u.role satisfies 'admin' | 'member'
  // @ts-expect-error a required param is required
  await nest.users.findOne()
  // @ts-expect-error an enum member that does not exist
  await nest.users.create({ body: { email: 'a@b.c', name: 'Ada', role: 'owner' } })
  try { await nest.users.findOne({ id: '2' }) } catch (e) { if (e instanceof ApiError) (e as ErrorOf<'users.findOne'>).body.statusCode satisfies number }
  const blob: Blob = await files.files.downloadFile({ id: 'x' })
  await files.files.uploadFile({ body: { file: new Blob(['x']), tags: ['a'] } })
  const notes: string = await files.files.notes({ id: 'x' })
  const a: Animal[] = await shelter.animals.listAnimals()
  for (const x of a) if (x.species === 'dog') x.breed satisfies string
  const t: TreeNode = await tree.catalog.categoryTree()
  t.children[0]?.children satisfies TreeNode[]
  const p = await pets.pet.getPetById({ petId: 1 })
  p.photoUrls satisfies string[]
  await pets.pet.uploadFile({ petId: 1, body: { file: new Blob([]) } })
  const item = await fast.default.readItemItemsItemIdGet({ item_id: 1, q: null })
  item.price satisfies number
  const orders = await dotnet.orders.getApiOrders({ status: 'Paid' })
  void blob, void notes, void orders
}
`,
    )
    writeFileSync(join(dir, 'env.d.ts'), 'interface ImportMeta { readonly env?: { DEV?: boolean } }\n')
    writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify({ compilerOptions: { strict: true, noEmit: true, target: 'es2022', module: 'esnext', moduleResolution: 'bundler', allowImportingTsExtensions: true, lib: ['es2023', 'dom', 'dom.iterable'], skipLibCheck: true, types: [] }, include: ['**/*.ts'] }))
    const r = spawnSync(process.execPath, [tsc, '-p', join(dir, 'tsconfig.json')], { encoding: 'utf8' })
    expect(r.stdout + r.stderr).toBe('')
    expect(r.status).toBe(0)
  }, 120_000)
  it('names: a tag per namespace, framework operationIds made readable, a path when there is none', async () => {
    const names = async (f: string) => operations((await loadSource(f, { root: corpus })).doc).map((o) => o.id)
    expect(await names('nestjs.json')).toEqual(['users.findAll', 'users.create', 'users.findOne', 'users.remove', 'users.update', 'auth.login'])
    expect(await names('rails.yaml')).toEqual(['blogs.getApiV1Blogs', 'blogs.postApiV1Blogs', 'blogs.getApiV1BlogsById', 'blogs.deleteApiV1BlogsById', 'blogs.patchApiV1BlogsById'])
    expect(await names('fastapi.json')).toContain('default.readItemItemsItemIdGet')
    expect(await names('fastapi.json')).toContain('items.createItemItemsPost')
  })
})

describe('qatjs api: the command, package.json#qat.api, a URL with a token never written', () => {
  let server: ReturnType<typeof createServer>
  let url: string
  const SECRET = 's3cret-token-for-the-test'
  beforeAll(async () => {
    const doc = readFileSync(join(corpus, 'nestjs.json'), 'utf8')
    server = createServer((req, res) => {
      if (req.headers.authorization !== `Bearer ${SECRET}`) return void res.writeHead(401).end('no')
      res.writeHead(200, { 'content-type': 'application/json' }).end(doc)
    })
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r))
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/swagger/v1/swagger.json`
  })
  afterAll(() => server.close())

  it('a URL that needs auth: refused without the token, generated with QAT_API_TOKEN, the token nowhere on disk', async () => {
    const dir = write(join(out, 'url-app'), { 'package.json': '{ "name": "url-app", "private": true, "type": "module" }\n' })
    const no = await runAsync(['api', url], { cwd: dir, env: { QAT_API_TOKEN: '' } })
    expect(no.status).toBe(1)
    expect(no.stderr).toMatch(/401.*QAT_API_TOKEN/)
    const yes = await runAsync(['api', url], { cwd: dir, env: { QAT_API_TOKEN: SECRET } })
    expect(yes.stderr).toBe('')
    expect(yes.stdout).toMatch(/qatjs api: 6 operations → src\/api\//)
    expect(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).qat.api).toEqual({ source: url, out: 'src/api' })
    for (const t of texts(dir)) expect(t).not.toContain(SECRET)
    // (with --header, the same; then `qatjs api` alone regenerates from the recorded source)
    const again = await runAsync(['api', '--header', `Authorization: Bearer ${SECRET}`], { cwd: dir, env: { QAT_API_TOKEN: '' } })
    expect(again.status).toBe(0)
    for (const t of texts(dir)) expect(t).not.toContain(SECRET)
  })
  it('a file, YAML: written under --out; the header comment carries schema 1 and the source hash', () => {
    const dir = write(join(out, 'file-app'), { 'package.json': '{ "name": "file-app", "private": true, "type": "module" }\n' })
    cpSync(join(corpus, 'go-oapi.yaml'), join(dir, 'openapi.yaml'))
    const r = run(['api', 'openapi.yaml', '--out', 'src/backend'], { cwd: dir })
    expect(r.status).toBe(0)
    const head = readFileSync(join(dir, 'src/backend/index.ts'), 'utf8').split('\n').slice(0, 2).join('\n')
    expect(head).toMatch(/^\/\/ Generated by `qatjs api` from openapi\.yaml\. Do not edit/)
    expect(head).toMatch(/schema: 1 · source sha256: [0-9a-f]{64}$/)
    expect(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).qat.api).toEqual({ source: 'openapi.yaml', out: 'src/backend' })
  })
  it('sourceHeaders: QAT_API_TOKEN is a bearer token; --header wins', () => {
    expect(sourceHeaders([], { QAT_API_TOKEN: 't' })).toEqual({ authorization: 'Bearer t' })
    expect(sourceHeaders(['Authorization: Basic x', 'X-Api-Key: k'], { QAT_API_TOKEN: 't' })).toEqual({ authorization: 'Basic x', 'x-api-key': 'k' })
  })
})

describe('qatjs check --api-drift: the changed operations and who calls them', () => {
  it('an operation changed, one removed, one added: QX-API-DRIFT each, with the callers from the graph', async () => {
    const doc = JSON.parse(readFileSync(join(corpus, 'nestjs.json'), 'utf8'))
    const dir = write(join(out, 'drift-app'), {
      'package.json': '{ "name": "drift-app", "private": true, "type": "module" }\n',
      'index.html': '<!doctype html><html><head><title>t</title></head><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>',
      'openapi.json': JSON.stringify(doc, null, 2),
      'src/main.js': "import { render } from '@qatjs/core'\nimport User from './user.qx'\nimport List from './list.qx'\nrender(User, document.getElementById('app'))\nrender(List, document.body)\n",
      'src/user.qx': "import { api } from './api'\nexport default function User({ id }) {\n  let u = load((c) => api.users.findOne({ id }, c))\n  return <button on:click={() => api.users.remove({ id })}>{u.data?.name}</button>\n}\n",
      'src/list.qx': "import { api } from './api'\nexport default function List() {\n  let all = load(() => api.users.findAll())\n  return <p>{all.data?.length}</p>\n}\n",
    })
    expect(run(['api', 'openapi.json'], { cwd: dir }).status).toBe(0)
    // unchanged: nothing
    expect((await apiDrift({ root: dir, graph: null })).drift).toBe(false)
    const clean = run(['check', '--api-drift', '--no-types', '--json'], { cwd: dir })
    expect(JSON.parse(clean.stdout).diagnostics.filter((d: any) => d.code === 'QX-API-DRIFT')).toEqual([])
    // the backend changes: a field's type (UserEntity.name → number: findOne, findAll, create, update), DELETE removed, an operation added
    doc.components.schemas.UserEntity.properties.name = { type: 'number' }
    delete doc.paths['/users/{id}'].delete
    doc.paths['/users/{id}/avatar'] = { get: { operationId: 'UsersController_avatar', tags: ['users'], parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }], responses: { 200: { description: '', content: { 'image/png': { schema: { type: 'string', format: 'binary' } } } } } } }
    writeFileSync(join(dir, 'openapi.json'), JSON.stringify(doc, null, 2))
    const r = run(['check', '--api-drift', '--no-types', '--json'], { cwd: dir })
    const drift = JSON.parse(r.stdout).diagnostics.filter((d: any) => d.code === 'QX-API-DRIFT')
    const by = Object.fromEntries(drift.map((d: any) => [d.message.split(' ')[0], d.message]))
    expect(Object.keys(by).sort()).toEqual(['users.avatar', 'users.create', 'users.findAll', 'users.findOne', 'users.remove', 'users.update'])
    expect(by['users.findOne']).toBe('users.findOne changed in openapi.json; called by src/user.qx#User — run `qatjs api` to regenerate')
    expect(by['users.remove']).toBe('users.remove removed in openapi.json; called by src/user.qx#User — run `qatjs api` to regenerate')
    expect(by['users.findAll']).toBe('users.findAll changed in openapi.json; called by src/list.qx#List — run `qatjs api` to regenerate')
    expect(by['users.avatar']).toBe('users.avatar added in openapi.json — run `qatjs api` to regenerate')
    // (the library call has the structured fields)
    const lib = await apiDrift({ root: dir, graph: null })
    expect(lib.diagnostics.find((d: any) => d.op === 'users.remove')).toMatchObject({ change: 'removed' })
    // (without the flag: no fetch, no drift check)
    const plain = run(['check', '--no-types', '--json'], { cwd: dir })
    expect(JSON.parse(plain.stdout).diagnostics.filter((d: any) => d.code === 'QX-API-DRIFT')).toEqual([])
  }, 120_000)
})

describe('qatjs api --validate: a response checked against its schema in dev, nothing of it in a build', () => {
  it('dev: a mismatch is QX-API-CONTRACT with the JSON path', async () => {
    const { doc } = await loadSource('nestjs.json', { root: corpus })
    const g = generate(doc, { source: 'nestjs.json', hash: hashOf(doc), validate: true })
    const js = transformSync(g.files['validate.ts'], { loader: 'ts', format: 'esm' }).code
    const file = join(out, 'validate.mjs')
    writeFileSync(file, js)
    const { check } = await import(file)
    const warn = console.warn
    const seen: string[] = []
    console.warn = (m: string) => seen.push(m)
    try {
      check('users.findOne', 200, { id: '1', email: 'a', name: 'Ada', role: 'admin', createdAt: 'x' })
      expect(seen).toEqual([])
      check('users.findOne', 200, { id: 1, email: 'a', role: 'owner', createdAt: 'x' })
      expect(seen[0]).toMatch(/^QX-API-CONTRACT users\.findOne \(200\): \$\.name: required, missing; \$\.id: expected string, got number; \$\.role: "owner" is not one of \["admin","member"\]/)
      check('users.findOne', 404, { statusCode: 'x', message: 'gone' })
      expect(seen[1]).toMatch(/\$\.statusCode: expected number, got string/)
    } finally {
      console.warn = warn
    }
  })
  it('compress: no validation code and no schema table in the build', async () => {
    const dir = write(join(out, 'validate-app'), {
      'package.json': '{ "name": "validate-app", "private": true, "type": "module" }\n',
      'index.html': '<!doctype html><html><head><title>t</title></head><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>',
      'src/main.js': "import { render } from '@qatjs/core'\nimport User from './user.qx'\nrender(User, document.getElementById('app'))\n",
      'src/user.qx': "import { api } from './api'\nexport default function User() {\n  let u = load((c) => api.users.findOne({ id: '1' }, c))\n  return <p>{u.data?.name}</p>\n}\n",
    })
    cpSync(join(corpus, 'nestjs.json'), join(dir, 'openapi.json'))
    // (`load` compiles to @qatjs/load: the app has it, as `qatjs init` installs it)
    mkdirSync(join(dir, 'node_modules/@qatjs'), { recursive: true })
    symlinkSync(join(repo, 'packages/load'), join(dir, 'node_modules/@qatjs/load'), 'junction')
    await api({ root: dir, source: 'openapi.json', validate: true })
    expect(existsSync(join(dir, 'src/api/validate.ts'))).toBe(true)
    await compress({ root: dir, log: null })
    const built = texts(join(dir, 'dist/assets')).join('\n')
    expect(built).toContain('/users/{id}')
    expect(built).not.toMatch(/QX-API-CONTRACT|HttpException|matches none of/)
  }, 120_000)
})


describe('idempotent operations (Phase 11a A3, D295): what @qatjs/load/retry may retry', () => {
  it('its method’s (GET, PUT, DELETE: yes; POST, PATCH: no), or the document’s x-idempotent; retry() retries only those', async () => {
    const op = (extra = {}) => ({ responses: { 200: { description: 'ok' } }, ...extra })
    const doc = { openapi: '3.1.0', info: { title: 't', version: '1' }, paths: { '/o': { get: op({ operationId: 'list' }), post: op({ operationId: 'create' }), put: op({ operationId: 'replace', 'x-idempotent': false }), patch: op({ operationId: 'edit' }) }, '/o/pay': { post: op({ operationId: 'pay', 'x-idempotent': true }) }, '/o/{id}': { delete: op({ operationId: 'remove', parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }] }) } } }
    const g = generate(doc, { source: 'inline.json', hash: hashOf(doc) })
    const file = join(out, 'idempotent.mjs')
    writeFileSync(file, transformSync(g.files['index.ts'], { loader: 'ts', format: 'esm' }).code)
    const { api: a, configure } = await import(file)
    expect(Object.fromEntries(Object.entries(a.default).map(([k, f]: [string, any]) => [k, f.idempotent]))).toEqual({ list: true, create: false, replace: false, edit: false, pay: true, remove: true })
    // (each call answered 503: a write is tried once; one declared idempotent, again)
    let calls = 0
    configure({ fetch: async () => (calls++, new Response('{}', { status: 503, headers: { 'content-type': 'application/json' } })) })
    const { retry } = await import('../../load/src/retry')
    const tries = async (f: any) => ((calls = 0), await retry(f, { write: true, count: 1, delay: 1 })({}).catch(() => {}), calls)
    expect([await tries(a.default.create), await tries(a.default.pay)]).toEqual([1, 2])
  })
})

describe('forms on the contract: QX-FORM-UNKNOWN-FIELD and QX-FORM-SCHEMA-DRIFT', () => {
  const app = (doc: any) =>
    write(join(out, 'form-app'), {
      'package.json': '{ "name": "form-app", "private": true, "type": "module" }\n',
      'index.html': '<!doctype html><html><head><title>t</title></head><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>',
      'openapi.json': JSON.stringify(doc, null, 2),
      'src/main.js': "import { render } from '@qatjs/core'\nimport Signup from './signup.qx'\nrender(Signup, document.getElementById('app'))\n",
      'src/signup.qx':
        "import { form } from '@qatjs/form'\nimport { api } from './api'\nexport default function Signup() {\n  let f = form(api.users.create)\n  return (\n    <form novalidate on:submit={f.submit()}>\n      <input ref={f.field('email')} />\n      <input ref={f.field('name')} />\n      <input ref={f.field('age')} />\n      <select ref={f.field('role')}></select>\n    </form>\n  )\n}\n",
    })
  const base = () => JSON.parse(readFileSync(join(corpus, 'nestjs.json'), 'utf8'))

  it('a field the operation does not have: QX-FORM-UNKNOWN-FIELD on every qatjs check', () => {
    const dir = app(base())
    expect(run(['api', 'openapi.json'], { cwd: dir }).status).toBe(0)
    const ok = JSON.parse(run(['check', '--no-types', '--json'], { cwd: dir }).stdout).diagnostics
    expect(ok.filter((d: any) => /^QX-FORM-/.test(d.code))).toEqual([])
    writeFileSync(join(dir, 'src/signup.qx'), readFileSync(join(dir, 'src/signup.qx'), 'utf8').replace("f.field('name')", "f.field('nickname')"))
    const r = JSON.parse(run(['check', '--no-types', '--json'], { cwd: dir }).stdout).diagnostics.filter((d: any) => d.code === 'QX-FORM-UNKNOWN-FIELD')
    expect(r).toHaveLength(1)
    expect(r[0]).toMatchObject({ file: 'src/signup.qx', line: 4, severity: 'error' })
    expect(r[0].message).toMatch(/binds the field 'nickname', which users\.create \(POST \/users\) has no counterpart for in its request body; its fields: email, name, age, role/)
  }, 120_000)

  it('each kind of drift under a bound form: required added, type changed, removed, enum member removed', async () => {
    const doc = base()
    const dir = app(doc)
    expect(run(['api', 'openapi.json'], { cwd: dir }).status).toBe(0)
    const dto = doc.components.schemas.CreateUserDto
    dto.required.push('age') // required added
    dto.properties.email = { type: 'string' } // type changed: email → text
    delete dto.properties.name // removed
    dto.required = dto.required.filter((x: string) => x !== 'name')
    dto.properties.role.enum = ['admin'] // enum member removed
    writeFileSync(join(dir, 'openapi.json'), JSON.stringify(doc, null, 2))
    const r = JSON.parse(run(['check', '--api-drift', '--no-types', '--json'], { cwd: dir }).stdout).diagnostics.filter((d: any) => d.code === 'QX-FORM-SCHEMA-DRIFT')
    expect(r.map((d: any) => d.message).sort()).toEqual(
      [
        "src/signup.qx#Signup.f: the field 'age' of users.create: now required — run `qatjs api` and update the form",
        "src/signup.qx#Signup.f: the field 'email' of users.create: type email → text — run `qatjs api` and update the form",
        "src/signup.qx#Signup.f: the field 'name' of users.create: removed — run `qatjs api` and update the form",
        `src/signup.qx#Signup.f: the field 'role' of users.create: enum member "member" removed — run \`qatjs api\` and update the form`,
      ].sort(),
    )
    expect(r[0]).toMatchObject({ file: 'src/signup.qx', line: 4, severity: 'warning' })
    // (regenerating reports the same, once; the client then has the new contract)
    const regen = run(['api'], { cwd: dir })
    expect(regen.stderr.match(/QX-FORM-SCHEMA-DRIFT/g)).toHaveLength(4)
    expect(readFileSync(join(dir, 'src/api/index.ts'), 'utf8')).toContain('"role":{"required":true,"enum":["admin"]}')
    // (and now the form binds a field the operation lost)
    const after = JSON.parse(run(['check', '--no-types', '--json'], { cwd: dir }).stdout).diagnostics.filter((d: any) => d.code === 'QX-FORM-UNKNOWN-FIELD')
    expect(after[0].message).toMatch(/'name'/)
  }, 120_000)
})

describe('the shop on its contract: drift and validate (examples/shop, openapi.json → src/contract/)', () => {
  const shop = join(repo, 'examples/shop')
  // (a copy beside the shop, so its node_modules resolve; test-results/ is ignored)
  const copy = join(shop, 'test-results/contract-drift')
  beforeAll(() => {
    rmSync(copy, { recursive: true, force: true })
    for (const f of ['index.html', 'package.json', 'openapi.json', 'tsconfig.json', 'src', 'public']) cpSync(join(shop, f), join(copy, f), { recursive: true })
  })
  afterAll(() => rmSync(copy, { recursive: true, force: true }))

  it('the client is current: no drift', async () => {
    expect((await apiDrift({ root: copy, graph: null })).drift).toBe(false)
  })
  it('the backend changes the order body: QX-API-DRIFT names Checkout, QX-FORM-SCHEMA-DRIFT names the field', () => {
    const doc = JSON.parse(readFileSync(join(copy, 'openapi.json'), 'utf8'))
    doc.components.schemas.OrderRequest.properties.zip = { type: 'integer' }
    writeFileSync(join(copy, 'openapi.json'), JSON.stringify(doc, null, 2))
    const d = JSON.parse(run(['check', '--api-drift', '--no-types', '--json'], { cwd: copy }).stdout).diagnostics
    expect(d.filter((x: any) => x.code === 'QX-API-DRIFT').map((x: any) => x.message)).toEqual(['orders.create changed in openapi.json; called by src/pages/checkout.qx#Checkout — run `qatjs api` to regenerate'])
    expect(d.filter((x: any) => x.code === 'QX-FORM-SCHEMA-DRIFT').map((x: any) => x.message)).toEqual(["src/pages/checkout.qx#Checkout.f: the field 'zip' of orders.create: type text → number — run `qatjs api` and update the form"])
  }, 120_000)
  it('--validate: dev checks each response; the build has none of it', async () => {
    expect(JSON.parse(readFileSync(join(shop, 'package.json'), 'utf8')).qat.api).toEqual({ source: 'openapi.json', out: 'src/contract', validate: true })
    expect(readFileSync(join(shop, 'src/contract/index.ts'), 'utf8')).toContain("if (import.meta.env?.DEV) (await import('./validate.ts')).check(id, res.status, data)")
    rmSync(join(copy, 'openapi.json'))
    cpSync(join(shop, 'openapi.json'), join(copy, 'openapi.json'))
    await compress({ root: copy, log: null })
    const built = texts(join(copy, 'dist/assets')).join('\n')
    expect(built).toContain('/orders')
    expect(built).not.toMatch(/QX-API-CONTRACT|matches none of|ValidationProblem/)
  }, 120_000)
})
