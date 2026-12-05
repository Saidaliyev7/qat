// The language server over its real protocol (stdio, JSON-RPC): what VS Code sees — in a
// workspace on TypeScript 6, and in one on TypeScript 7 (native: no JavaScript API, so the server
// uses its own TypeScript 6 for the language service; the editor's tsdk points at 7, D121).
import { type ChildProcess, spawn } from 'node:child_process'
import { mkdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { generateRoutes } from '../src/typecheck'

const pkg = process.cwd() + '/packages/language/'

const files: Record<string, string> = {
  'card.qx': `export default function Card({ title }: { title: string }) {\n  return <h2>{title}</h2>\n}\n`,
  'app.qx': [
    `import Card from './card.qx'`,
    `export default function App() {`,
    `  let count = state(0)`,
    `  let label: string = count`,
    `  return <div className="box" on:click={() => count++}><Card title="x" />{cou}</div>`,
    `}`,
    ``,
  ].join('\n'),
  'index.html': `<link rel="stylesheet" href="/global.css"><script type="module" src="/main.js"></script>`,
  'global.css': `:root { --brand: red; }\n.btn { padding: 4px; }\n.btn-primary { color: var(--brand); }\n`,
  'styled.qx': `export default function S() {\n  return <p class="btn ">x</p>\n}\n<style>\n.note { color: var(--b) }\n</style>\n`,
  'tabs.qx': `function Tab({ label }: { label: string }) {\n  return <button>{label}</button>\n}\nexport default function Tabs() {\n  return <div />\n}\nTabs.Tab = Tab\n`,
  'compound.qx': `import Tabs from './tabs.qx'\nexport default function C() {\n  return <Tabs.Tab label="x" />\n}\n`,
  'impact.qx': `export default function Impact() {\n  let n = state(1)\n  let twice = derived(n * 2)\n  let idle = state('x')\n  return <p title={twice}>{n} {twice}<button on:click={() => ((idle = 'y'), (n = 2))}>+</button></p>\n}\n`,
  // (typed routes: routes.d.ts is written beside routes.js before the server starts, as `qatjs dev` and `qatjs check` write it)
  'routes.js': `import { router, page } from '@qatjs/router'\nexport default router({\n  '/': page('./card.qx'),\n  '/catalog': page('./card.qx'),\n  '/users/:id': page('./card.qx'),\n})\n`,
  'link.qx': `export default function Link() {\n  return <nav><a href="/cataloge">typo</a><a href="/catalog">ok</a></nav>\n}\n`,
  'tsconfig.json': JSON.stringify({ compilerOptions: { strict: true, jsx: 'preserve', jsxImportSource: '@qatjs/core', module: 'esnext', moduleResolution: 'bundler', noEmit: true, skipLibCheck: true } }),
}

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

describe.each([
  ['TypeScript 6', false],
  ['TypeScript 7 workspace', true],
] as const)('%s', (_, native) => {
  const dir = pkg + (native ? 'test/.lsp7/' : 'test/.lsp/')
  const uri = (f: string) => pathToFileURL(dir + f).href
  /** a file URL compared across platforms: the server's are vscode-uri's (on Windows `file:///d%3A/…`) */
  const norm = (u: string) => decodeURIComponent(u).replace(/^file:\/\/\/([A-Za-z]):/, (_, d) => `file:///${d.toLowerCase()}:`)
  let proc: ChildProcess
  let client: Client
  const at = (file: string, needle: string, offset = 0) => {
    const text = files[file]
    const i = text.indexOf(needle) + offset
    const before = text.slice(0, i)
    return { line: before.split('\n').length - 1, character: i - before.lastIndexOf('\n') - 1 }
  }

  beforeAll(async () => {
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(dir, { recursive: true })
    for (const [f, src] of Object.entries(files)) writeFileSync(dir + f, src)
    generateRoutes(dir)
    if (native) mkdirSync(dir + 'node_modules'), symlinkSync(realpathSync(pkg + 'node_modules/typescript-7'), dir + 'node_modules/typescript', 'junction'), writeFileSync(dir + 'package.json', '{ "name": "lsp7", "private": true }\n')
    proc = spawn(process.execPath, [pkg + 'dist/server.js', '--stdio'], { cwd: dir, stdio: ['pipe', 'pipe', 'inherit'] })
    client = new Client(proc)
    // (killed at the end: code null; anything else is the server dying under a test)
    proc.on('exit', (code) => code !== null && console.error('server exited', code))
    await client.request('initialize', {
      processId: process.pid,
      rootUri: pathToFileURL(dir).href,
      workspaceFolders: [{ uri: pathToFileURL(dir).href, name: 'lsp' }],
      capabilities: { textDocument: { diagnostic: {}, completion: { completionItem: { snippetSupport: true } }, definition: { linkSupport: false } } },
      // (as VS Code sends it with the workspace's TypeScript selected)
      ...(native ? { initializationOptions: { typescript: { tsdk: dir + 'node_modules/typescript/lib' } } } : {}),
    })
    client.notify('initialized', {})
    for (const f of ['app.qx', 'card.qx']) client.notify('textDocument/didOpen', { textDocument: { uri: uri(f), languageId: 'qat', version: 1, text: files[f] } })
  }, 60_000)

  afterAll(() => proc?.kill())

  describe(`qatjs lsp: a link to no route (D351)`, () => {
    it('is said as qatjs check says it, not as the type of every route', async () => {
      client.notify('textDocument/didOpen', { textDocument: { uri: uri('link.qx'), languageId: 'qat', version: 1, text: files['link.qx'] } })
      const items: any[] = (await client.request('textDocument/diagnostic', { textDocument: { uri: uri('link.qx') } })).items
      const d = items.find((x) => x.range.start.line === 1 && (x.code === 2322 || x.code === 2820))
      expect(d?.message).toBe('"/cataloge" is not a route of this app. The nearest is /catalog. (routes.d.ts lists them; an external link starts with its scheme: https://…; a link to what is no route — a folder of public/, another app here — takes `data-no-router`)')
      // (one error on that line: the link that is a route has none)
      expect(items.filter((x) => x.range.start.line === 1).length).toBe(1)
    }, 60_000)
  })

  describe(`qatjs lsp: styles (additions §5.1)`, () => {
    it('completes class names in class="…" (this file and the global stylesheets)', async () => {
      client.notify('textDocument/didOpen', { textDocument: { uri: uri('styled.qx'), languageId: 'qat', version: 1, text: files['styled.qx'] } })
      const r = await client.request('textDocument/completion', { textDocument: { uri: uri('styled.qx') }, position: at('styled.qx', 'btn ', 4) })
      const labels = (Array.isArray(r) ? r : r.items).map((i: any) => i.label)
      expect(labels).toEqual(expect.arrayContaining(['btn', 'btn-primary', 'note']))
    }, 60_000)
    it('completes tokens after var(-- in <style>', async () => {
      const r = await client.request('textDocument/completion', { textDocument: { uri: uri('styled.qx') }, position: at('styled.qx', 'var(--b', 7) })
      expect((Array.isArray(r) ? r : r.items).map((i: any) => i.label)).toContain('--brand')
    }, 60_000)
    it('hover over a class shows its rules', async () => {
      const r = await client.request('textDocument/hover', { textDocument: { uri: uri('styled.qx') }, position: at('styled.qx', 'btn ', 1) })
      expect(JSON.stringify(r.contents)).toContain('.btn { padding: 4px; }')
    }, 60_000)
  })

  describe(`qatjs lsp: reactive impact (inlay hints, hover)`, () => {
    it('an inlay hint after each state/derived: what updates with it', async () => {
      client.notify('textDocument/didOpen', { textDocument: { uri: uri('impact.qx'), languageId: 'qat', version: 1, text: files['impact.qx'] } })
      const hints = await client.request('textDocument/inlayHint', { textDocument: { uri: uri('impact.qx') }, range: { start: { line: 0, character: 0 }, end: { line: 6, character: 0 } } })
      const at = (l: number) => hints.find((h: any) => h.position.line === l)
      // (B6's inlay hint: `· text`, the reader count)
      // (n: the text, twice and the handler that writes it — a state nothing writes is a constant, 10a (a))
      expect(at(1)).toMatchObject({ label: '· 3 readers', position: { line: 1, character: 7 } })
      expect(at(2)).toMatchObject({ label: '· 2 readers', position: { line: 2, character: 11 } })
      expect(at(3).label).toMatch(/^· (no readers|1 reader)$/)
    }, 60_000)
    it('hover over the name lists what reads it, and where', async () => {
      const r = await client.request('textDocument/hover', { textDocument: { uri: uri('impact.qx') }, position: { line: 2, character: 8 } })
      const text = JSON.stringify(r.contents)
      // (B6's hover card: the name, a table of who reads it and where, Explain · Docs)
      expect(text).toContain('`twice` · derived')
      expect(text).toContain('| attribute <p> title | line 5 |')
      expect(text).toContain('| text <p> | line 5 |')
      expect(text).toMatch(/\[Explain\]\(command:qat\.explain\?[^)]+\) · \[Docs\]/)
    }, 60_000)
  })

  describe(`qatjs lsp`, () => {
    const pos = (p: { line: number; character: number }) => `${p.line + 1}:${p.character + 1}`
    let diagnostics: any[]
    it('diagnostics: TypeScript errors and the compiler\'s own, on the .qx source', async () => {
      diagnostics = (await client.request('textDocument/diagnostic', { textDocument: { uri: uri('app.qx') } })).items
      const ds = diagnostics.map((d: any) => `${pos(d.range.start)} ${d.code}`)
      expect(ds).toContain(`${pos(at('app.qx', 'label'))} 2322`) // let label: string = count
      expect(ds).toContain(`${pos(at('app.qx', 'cou}'))} 2304`) // cannot find name 'cou'
      expect(ds).toContain(`${pos(at('app.qx', 'className'))} QX-REACT-ATTR`)
    }, 60_000)

    it('code actions: the compiler\'s fix-its', async () => {
      const d = diagnostics.find((x) => x.code === 'QX-REACT-ATTR')
      const r = await client.request('textDocument/codeAction', { textDocument: { uri: uri('app.qx') }, range: d.range, context: { diagnostics: [d] } })
      const edits = r.flatMap((a: any) => Object.entries(a.edit?.changes ?? {}).flatMap(([u, e]: [string, any]) => (norm(u) === norm(uri('app.qx')) ? e : [])))
      expect(edits.map((e: any) => e.newText)).toContain('class')
    }, 60_000)

    it('completion: state variables and macros', async () => {
      const r = await client.request('textDocument/completion', { textDocument: { uri: uri('app.qx') }, position: at('app.qx', '{cou}', 4) })
      const labels = (Array.isArray(r) ? r : r.items).map((i: any) => i.label)
      expect(labels).toContain('count')
      expect(labels).toContain('derived')
    }, 60_000)

    it('go to definition: a component tag lands in its .qx file', async () => {
      const r = await client.request('textDocument/definition', { textDocument: { uri: uri('app.qx') }, position: at('app.qx', '<Card', 2) })
      const locs = (Array.isArray(r) ? r : [r]).map((l: any) => l.uri ?? l.targetUri)
      expect(locs.some((u: string) => u.endsWith('/card.qx'))).toBe(true)
    }, 60_000)

    it('go to definition: a compound part (Tabs.Tab) lands on its function', async () => {
      client.notify('textDocument/didOpen', { textDocument: { uri: uri('compound.qx'), languageId: 'qat', version: 1, text: files['compound.qx'] } })
      const r = await client.request('textDocument/definition', { textDocument: { uri: uri('compound.qx') }, position: at('compound.qx', 'Tabs.Tab', 6) })
      const locs = (Array.isArray(r) ? r : [r]).map((l: any) => [(l.uri ?? l.targetUri).replace(/^.*\//, ''), (l.range ?? l.targetSelectionRange).start.line])
      expect(locs).toContainEqual(['tabs.qx', 0])
    }, 60_000)

    it('go to definition: a state variable within the file', async () => {
      const r = await client.request('textDocument/definition', { textDocument: { uri: uri('app.qx') }, position: at('app.qx', 'count++', 1) })
      const locs = (Array.isArray(r) ? r : [r]).map((l: any) => [norm(l.uri ?? l.targetUri), (l.range ?? l.targetSelectionRange).start.line])
      expect(locs).toContainEqual([norm(uri('app.qx')), 2])
    }, 60_000)
  })
})
