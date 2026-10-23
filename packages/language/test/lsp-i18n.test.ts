// qat/i18n in the language server (Phase 9a B4) on examples/shop: after each t('key') the source
// locale's text as an inlay hint (≤ 24 characters), and on hover every locale's text, a missing
// one marked, each linked to its line in locales/<locale>.json.
import { type ChildProcess, spawn } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { catalogOf, tCalls } from '../src/i18n'

const pkg = process.cwd() + '/packages/language/'
const shop = join(process.cwd(), 'examples/shop')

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


describe('qat lsp: qat/i18n on the shop', () => {
  let proc: ChildProcess
  let client: Client
  const file = join(shop, 'src/pages/checkout.qx')
  const text = readFileSync(file, 'utf8')
  const uri = pathToFileURL(file).href
  const pos = (needle: string, off = 0) => {
    const i = text.indexOf(needle) + off
    const before = text.slice(0, i)
    return { line: before.split('\n').length - 1, character: i - before.lastIndexOf('\n') - 1 }
  }
  /** a file URL compared across platforms: decoded, the drive letter lowercased */
  const norm = (u: string) => decodeURIComponent(u).replace(/^file:\/\/\/([A-Za-z]):/, (_, d) => `file:///${d.toLowerCase()}:`)
  beforeAll(async () => {
    proc = spawn(process.execPath, [pkg + 'dist/server.js', '--stdio'], { cwd: shop, stdio: ['pipe', 'pipe', 'inherit'] })
    client = new Client(proc)
    await client.request('initialize', { processId: process.pid, rootUri: pathToFileURL(shop).href, workspaceFolders: [{ uri: pathToFileURL(shop).href, name: 'shop' }], capabilities: {} })
    client.notify('initialized', {})
    client.notify('textDocument/didOpen', { textDocument: { uri, languageId: 'qat', version: 1, text } })
  }, 60_000)
  afterAll(() => proc?.kill())

  it("an inlay hint after each t('key'): the source locale's (index.html's lang, en) text", async () => {
    const hints = await client.request('textDocument/inlayHint', { textDocument: { uri }, range: { start: { line: 0, character: 0 }, end: { line: 60, character: 0 } } })
    const words = hints.filter((h: any) => h.kind === 2)
    expect(words.find((h: any) => h.position.line === pos("t('checkout.place')").line)).toMatchObject({ label: 'en: Place order', position: pos("t('checkout.place')", "t('checkout.place'".length) })
    expect(words.find((h: any) => h.position.line === pos("t('title.checkout')").line).label).toBe('en: Checkout · Qat Shop')
    // (at most 24 characters)
    for (const h of words) expect(h.label.length).toBeLessThanOrEqual('en: '.length + 24)
  }, 60_000)
  it('hover: every locale, linked to its catalog line', async () => {
    const r = await client.request('textDocument/hover', { textDocument: { uri }, position: pos("t('checkout.zip')", 4) })
    const md = r.contents.value as string
    // (once: the .qx file's embedded TSX does not answer too)
    expect(md.split("**t('checkout.zip')**")).toHaveLength(2)
    const az = readFileSync(join(shop, 'locales/az.json'), 'utf8')
    const line = catalogOf(az, 'az.json').lines.get('checkout.zip')!
    expect(az.split('\n')[line - 1]).toContain('"zip": "Poçt indeksi"')
    // (the link's file URL as the server builds it from the workspace folder: on Windows, vscode-uri's lowercase drive)
    const link = /\| az \| Poçt indeksi \| \[locales\/az\.json:(\d+)\]\((file:\/\/\/[^#)]+)#L(\d+)\) \|/.exec(md)!
    expect([+link[1], +link[3]]).toEqual([line, line])
    expect(norm(link[2])).toBe(norm(pathToFileURL(join(shop, 'locales/az.json')).href))
    expect(md).toContain('| en (source) | ZIP |')
  }, 60_000)
})

describe('the pieces', () => {
  it("a catalog's keys and their lines (nested objects as dotted keys)", () => {
    const c = catalogOf('{\n  "a": {\n    "b": "x"\n  }\n}\n', 'en.json')
    expect([...c.messages]).toEqual([['a.b', 'x']])
    expect(c.lines.get('a.b')).toBe(3)
  })
  it("tCalls: only qat/i18n's t, renamed too", () => {
    expect(tCalls(`import { t } from 'qat/i18n'\nt('a.b'); x.t('no'); t("c")`).map((c) => c.key)).toEqual(['a.b', 'c'])
    expect(tCalls(`import { t as tr } from 'qat/i18n'\ntr('k'); t('no')`).map((c) => c.key)).toEqual(['k'])
    expect(tCalls(`import { t } from './mine'\nt('k')`)).toEqual([])
  })
})
