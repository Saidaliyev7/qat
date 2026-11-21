// `qatjs mcp` over its real transport (stdio, JSON-RPC lines), `qatjs explain`, and `qatjs migrate --ai`
// through a running `qatjs mcp`: the test is the agent — it answers the server's sampling requests.
import { type ChildProcess, execFile, execFileSync, spawn } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const bin = join(process.cwd(), 'packages/toolchain/bin/qatjs.js')
const dir = join(process.cwd(), 'packages/toolchain/test/.out/mcp-app')
const write = (f: string, text: string) => (mkdirSync(dirname(join(dir, f)), { recursive: true }), writeFileSync(join(dir, f), text))

const CART = `import Badge from './badge.qx'

export default function Cart({ items }: { items: { price: number }[] }) {
  let count = state(0)
  let total = derived(items.reduce((a, x) => a + x.price, 0) * count)
  effect(() => console.log(total))
  return (
    <section>
      <h2>{total}</h2>
      {if (count > 0)}<Badge n={count} />{/if}
      <button on:click={() => count++}>+</button>
    </section>
  )
}
`

/** an MCP client over the server's stdio; `onSample` answers sampling/createMessage */
class Client {
  private id = 0
  private pending = new Map<number, (m: any) => void>()
  onSample: (params: any) => string = () => ''
  constructor(private proc: ChildProcess) {
    createInterface({ input: proc.stdout! }).on('line', (line) => {
      const m = JSON.parse(line)
      if (m.method === 'sampling/createMessage') return this.send({ id: m.id, result: { role: 'assistant', model: 'test', content: { type: 'text', text: this.onSample(m.params) } } })
      if (m.id !== undefined) this.pending.get(m.id)?.(m), this.pending.delete(m.id)
    })
  }
  send(m: object) {
    this.proc.stdin!.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n')
  }
  request(method: string, params: object = {}): Promise<any> {
    const id = ++this.id
    return new Promise((ok) => (this.pending.set(id, ok), this.send({ id, method, params })))
  }
  async call(name: string, args: object = {}) {
    const r = (await this.request('tools/call', { name, arguments: args })).result
    return { ...r, data: r.structuredContent?.items ?? r.structuredContent }
  }
}

let proc: ChildProcess
let client: Client
beforeAll(async () => {
  rmSync(dir, { recursive: true, force: true })
  write('package.json', JSON.stringify({ name: 'mcp-app', private: true, type: 'module', dependencies: { react: '^18.0.0', zod: '^3.0.0', 'react-router-dom': '^6.0.0' } }))
  write('src/cart.qx', CART)
  write('src/badge.qx', 'export default function Badge({ n }: { n: number }) {\n  return <b>{n}</b>\n}\n')
  write('src/broken.qx', 'export default function B() {\n  return <div className="x" />\n}\n')
  write('src/notes.tsx', "// TODO:qat NavLink: the active class (original: <NavLink to='/'>)\nexport const note = 1\n")
  proc = spawn(process.execPath, [bin, 'mcp'], { cwd: dir, stdio: ['pipe', 'pipe', 'inherit'] })
  client = new Client(proc)
  const init = await client.request('initialize', { protocolVersion: '2025-06-18', capabilities: { sampling: {} }, clientInfo: { name: 'test', version: '1' } })
  expect(init.result.serverInfo.name).toBe('qat')
  client.send({ method: 'notifications/initialized' })
}, 60_000)
afterAll(() => proc?.kill())

describe('qatjs mcp', () => {
  it('lists its five tools, each with an input schema', async () => {
    const { result } = await client.request('tools/list')
    expect(result.tools.map((t: any) => t.name)).toEqual(['check', 'compile', 'explain', 'migrate_audit', 'docs_search'])
    for (const t of result.tools) expect(t.inputSchema.type).toBe('object')
  })

  it('check: the project’s diagnostics as JSON, with fix-its', async () => {
    const r = await client.call('check', { types: false })
    const d = r.data.find((x: any) => x.code === 'QX-REACT-ATTR')
    expect(d).toMatchObject({ file: 'src/broken.qx', line: 2, severity: 'error' })
    expect(d.fix).toBeTruthy()
  }, 60_000)

  it('compile: a source string to Qat’s output and its diagnostics', async () => {
    const r = await client.call('compile', { source: 'export default function A() {\n  let n = state(1)\n  return <p>{n}</p>\n}\n', filename: 'a.qx' })
    expect(r.data.code).toContain("from '@qatjs/core'")
    expect(r.data.diagnostics).toEqual([])
  })

  it('explain: the reactive graph, as text and as data', async () => {
    const r = await client.call('explain', { file: 'src/cart.qx' })
    expect(r.content[0].text).toContain('state count')
    const count = r.data.graph[0].reactive.find((x: any) => x.name === 'count')
    expect(count.readers.map((x: any) => x.kind)).toEqual(['derived', 'block', 'prop', 'handler'])
  })

  it('migrate_audit and docs_search', async () => {
    const audit = await client.call('migrate_audit')
    expect(Object.fromEntries(audit.data.map((r: any) => [r.name, r.verdict]))).toMatchObject({ react: 'replaced by', zod: 'works as is' })
    const docs = await client.call('docs_search', { query: 'useState state' })
    expect(docs.data[0].page).toBeTruthy()
    // (the rarer word leads: the first section is one about useState, not one that says state often, 14)
    expect(docs.data[0].text).toMatch(/useState/)
  })

  it('an unknown tool is an error result, not a crash', async () => {
    const r = await client.call('nope')
    expect(r.isError).toBe(true)
  })

  // D344: found by driving the server as a client would
  it('a path outside the project is refused; one that is not there is said, not a clean project', async () => {
    for (const [tool, args] of [['compile', { file: '../../../../package.json' }], ['compile', { file: '/etc/hosts' }], ['check', { dir: '..' }], ['migrate_audit', { dir: '../..' }]] as const) {
      const r = await client.call(tool, args)
      expect([tool, r.isError, /outside the project/.test(r.content[0].text)]).toEqual([tool, true, true])
    }
    const none = await client.call('check', { dir: 'nope', types: false })
    expect([none.isError, none.content[0].text]).toEqual([true, expect.stringContaining('no nope in the project')])
  })
  it('a tool without what it needs says what that is', async () => {
    expect((await client.call('compile')).content[0].text).toContain('give `file`')
    expect((await client.call('explain')).content[0].text).toContain('give `file`')
    expect((await client.call('docs_search', { query: 'state', limit: -3 })).data.length).toBeGreaterThan(0)
  })
  it('JSON that is no message is answered, and the server goes on', async () => {
    // (a server of its own: its output read here line by line)
    const p = spawn(process.execPath, [bin, 'mcp'], { cwd: join(dir, 'src'), stdio: ['pipe', 'pipe', 'inherit'] })
    const got: any[] = []
    const two = new Promise((ok) => createInterface({ input: p.stdout! }).on('line', (line) => got.push(JSON.parse(line)) === 2 && ok(null)))
    p.stdin!.write('null\n' + JSON.stringify({ jsonrpc: '2.0', id: 5, method: 'ping' }) + '\n')
    await two
    p.kill()
    expect(got).toEqual([{ jsonrpc: '2.0', id: null, error: { code: -32600, message: expect.any(String) } }, { jsonrpc: '2.0', id: 5, result: {} }])
  }, 30_000)
  it('the client gone, the server exits cleanly: code 0, nothing on stderr', async () => {
    const p = spawn(process.execPath, [bin, 'mcp'], { cwd: join(dir, 'src'), stdio: ['pipe', 'pipe', 'pipe'] })
    let err = ''
    p.stderr!.on('data', (d) => (err += d))
    const c = new Client(p)
    await c.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } })
    p.stdin!.end()
    const code = await new Promise((ok) => p.on('exit', ok))
    expect([code, err]).toEqual([0, ''])
  }, 30_000)
})

describe('qatjs explain', () => {
  it('prints each reactive value and what reads it', () => {
    const out = execFileSync(process.execPath, [bin, 'explain', 'src/cart.qx', 'Cart'], { cwd: dir, encoding: 'utf8' })
    expect(out).toBe(`Cart  src/cart.qx:3
  prop items  3:32  — 1 derived
    → derived total  5:23
  state count  4:7  — 1 node · 1 derived · 1 component
    → derived total  5:64
    → block {if}  10:12
    → prop of Badge n  10:33
    · on:click on <button> (read when it runs)  11:31
  derived total  5:7  — 1 node · 1 effect
    → effect  6:28
    → text in <h2>  9:12

`)
  })
  it('an unknown component is an error naming the ones there are', () => {
    expect(() => execFileSync(process.execPath, [bin, 'explain', 'src/cart.qx', 'Nope'], { cwd: dir, encoding: 'utf8', stdio: 'pipe' })).toThrow(/no component Nope in src\/cart\.qx \(Cart\)/)
  })
})

describe('qatjs migrate --ai, through the running qatjs mcp', () => {
  it('each TODO:qat goes to the agent; its proposal is applied (--yes), then qatjs check runs', async () => {
    const prompts: string[] = []
    client.onSample = (p) => (prompts.push(p.messages[0].content.text), "```tsx\nexport const note = 1 // the active class: class:active\n```")
    const { stdout } = await promisify(execFile)(process.execPath, [bin, 'migrate', dir, '--ai', '--yes', '--dry'].filter((a) => a !== '--dry'), { cwd: dir, encoding: 'utf8' }).catch((e) => e)
    expect(prompts).toHaveLength(1)
    expect(prompts[0]).toContain('TODO:qat NavLink: the active class')
    expect(readFileSync(join(dir, 'src/notes.tsx'), 'utf8')).toBe('export const note = 1 // the active class: class:active\n')
    expect(stdout).toMatch(/qatjs migrate --ai: 1 proposed, 1 applied; qatjs check: \d+ errors?/)
  }, 120_000)
})
