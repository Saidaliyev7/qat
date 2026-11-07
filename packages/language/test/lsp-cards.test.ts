// The editor surface's templates on examples/shop (9b B6, D249): every inlay hint is `· text`, at
// most 24 characters, one per position; every hover is a card — the name in mono on the title line,
// then only a table, a code block or the footer of links; no paragraph of prose.
import { type ChildProcess, spawn } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

const pkg = process.cwd() + '/packages/language/'
const shop = join(process.cwd(), 'examples/shop')
const files = ['src/pages', 'src/components', 'src/layouts'].flatMap((d) => readdirSync(join(shop, d)).filter((f) => f.endsWith('.qx')).map((f) => join(shop, d, f)))

/** a minimal LSP client */
class Client {
  private buf = Buffer.alloc(0)
  private id = 0
  private pending = new Map<number, (r: any) => void>()
  constructor(private proc: ChildProcess) {
    proc.stdout!.on('data', (chunk: Buffer) => {
      this.buf = Buffer.concat([this.buf, chunk])
      for (;;) {
        const head = this.buf.indexOf('\r\n\r\n')
        if (head < 0) return
        const len = Number(/Content-Length: (\d+)/i.exec(this.buf.subarray(0, head).toString())![1])
        if (this.buf.length < head + 4 + len) return
        const msg = JSON.parse(this.buf.subarray(head + 4, head + 4 + len).toString())
        this.buf = this.buf.subarray(head + 4 + len)
        if (msg.id !== undefined && msg.method) this.send({ jsonrpc: '2.0', id: msg.id, result: msg.method === 'workspace/configuration' ? msg.params.items.map(() => null) : null })
        else if (msg.id !== undefined) this.pending.get(msg.id)?.(msg.error ? Promise.reject(new Error(msg.error.message)) : msg.result)
      }
    })
  }
  private send(msg: object) {
    const body = JSON.stringify(msg)
    this.proc.stdin!.write(`Content-Length: ${Buffer.byteLength(body)}\r\n\r\n${body}`)
  }
  request<T = any>(method: string, params: object): Promise<T> {
    const id = ++this.id
    return new Promise((resolve) => {
      this.pending.set(id, resolve)
      this.send({ jsonrpc: '2.0', id, method, params })
    })
  }
  notify(method: string, params: object) {
    this.send({ jsonrpc: '2.0', method, params })
  }
}



/** a hover's Markdown is a card: title line, then tables, at most one code block, the links */
function isCard(md: string) {
  const blocks = md.split(/\n\n(?![^`]*```)/)
  const [title, ...rest] = blocks
  const problems: string[] = []
  if (!/^`[^`\n]+`( · [\w -]+)?$/.test(title)) problems.push('title: ' + title)
  let code = 0
  for (const b of rest) {
    if (b.startsWith('|')) continue
    if (b.startsWith('```')) code++
    else if (/^(\[[A-Z][\w ]*\]\([^)]+\))( · \[[A-Z][\w ]*\]\([^)]+\))*$/.test(b)) continue
    else problems.push('prose: ' + b.slice(0, 60))
  }
  if (code > 1) problems.push('more than one code block')
  return problems
}

describe('qatjs lsp: hovers and inlay hints on the shop, as the templates say', () => {
  let proc: ChildProcess
  let client: Client
  beforeAll(async () => {
    proc = spawn(process.execPath, [pkg + 'dist/server.js', '--stdio'], { cwd: shop, stdio: ['pipe', 'pipe', 'inherit'] })
    client = new Client(proc)
    await client.request('initialize', { processId: process.pid, rootUri: pathToFileURL(shop).href, workspaceFolders: [{ uri: pathToFileURL(shop).href, name: 'shop' }], capabilities: {} })
    client.notify('initialized', {})
    for (const f of files) client.notify('textDocument/didOpen', { textDocument: { uri: pathToFileURL(f).href, languageId: 'qat', version: 1, text: readFileSync(f, 'utf8') } })
  }, 60_000)
  afterAll(() => proc?.kill())

  it('every inlay hint: `· text`, ≤ 24 characters, one per position; every hover at a hinted name: a card', async () => {
    let hints = 0
    let hovers = 0
    const problems: string[] = []
    for (const f of files) {
      const uri = pathToFileURL(f).href
      const text = readFileSync(f, 'utf8')
      const lines = text.split('\n').length
      const all: any[] = (await client.request('textDocument/inlayHint', { textDocument: { uri }, range: { start: { line: 0, character: 0 }, end: { line: lines, character: 0 } } })) ?? []
      const seen = new Set<string>()
      for (const h of all) {
        hints++
        const at = `${h.position.line}:${h.position.character}`
        if (seen.has(at)) problems.push(`${f}:${at} stacked`)
        seen.add(at)
        if (!/^· \S/.test(h.label) || h.label.length > 24) problems.push(`${f}:${at} hint ${JSON.stringify(h.label)}`)
        // (the hover of what the hint stands after: a name, or a t('key') call)
        const line = text.split('\n')[h.position.line]
        const before = line.slice(0, h.position.character)
        const back = /t\(['"][^'"]+['"]\)?$/.test(before) ? before.lastIndexOf('t(') + 3 : Math.max(0, h.position.character - 1)
        const r: any = await client.request('textDocument/hover', { textDocument: { uri }, position: { line: h.position.line, character: back } })
        if (!r) continue
        // (the editor joins TypeScript's own hover — the type — and Qat's card with a rule: the card is Qat's part)
        const card = String(r.contents.value ?? r.contents).split(/\n\n---\n\n/).find((s) => /^`[^`]/.test(s))
        if (!card) continue
        hovers++
        for (const p of isCard(card)) problems.push(`${f}:${at} ${p}`)
      }
    }
    expect(problems).toEqual([])
    expect(hints).toBeGreaterThan(20)
    expect(hovers).toBeGreaterThan(10)
  }, 120_000)

  it('a component qat/test rendered golden states for: a CodeLens `golden states (n)` that opens their snapshots (9c B3)', async () => {
    const index = join(shop, 'node_modules/.qat/golden.json')
    mkdirSync(join(shop, 'node_modules/.qat'), { recursive: true })
    writeFileSync(index, JSON.stringify({ 'src/components/likes.qx#Likes': { test: 'tests/likes.test.ts', snapshot: '/x/__snapshots__/likes.test.ts.snap', states: 3 } }))
    try {
      const uri = pathToFileURL(join(shop, 'src/components/likes.qx')).href
      const lenses: any[] = await client.request('textDocument/codeLens', { textDocument: { uri } })
      const titles = lenses.map((l) => l.command?.title)
      // (the Explain lenses name the source file, not the embedded document)
      // (a Windows path from the document's URI: the editor writes its drive lowercase — the same file, 14)
      const same = (p: string) => (process.platform === 'win32' ? p.toLowerCase() : p)
      const [file, name] = lenses.find((l) => l.command?.title === 'explain').command.arguments
      expect([same(file), name]).toEqual([same(join(shop, 'src/components/likes.qx')), 'Likes'])
      expect(titles).toContain('golden states (3)')
      expect(lenses.find((l) => l.command?.title === 'golden states (3)').command).toMatchObject({ command: 'qat.golden', arguments: ['/x/__snapshots__/likes.test.ts.snap', 'src/components/likes.qx#Likes'] })
      // (another component of the file set has none: no lens for it)
      const other: any[] = await client.request('textDocument/codeLens', { textDocument: { uri: pathToFileURL(join(shop, 'src/components/tabs.qx')).href } })
      expect(other.map((l) => l.command?.title).some((t) => /^golden/.test(t))).toBe(false)
    } finally {
      rmSync(index, { force: true })
    }
  }, 60_000)
})
