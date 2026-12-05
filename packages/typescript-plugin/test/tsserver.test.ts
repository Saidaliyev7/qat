// The plugin inside a real tsserver (what VS Code's built-in TypeScript runs): a .ts file importing
// a .qx component sees its types and navigates into the .qx source.
import { type ChildProcess, spawn } from 'node:child_process'
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { generateRoutes } from '../../language/src/typecheck'

const pkg = process.cwd() + '/packages/typescript-plugin/'
const dir = pkg + 'test/.out/'
const files: Record<string, string> = {
  'card.qx': `export default function Card({ title }: { title: string }) {\n  let emit = emits<{ pick: number }>()\n  return <h2 on:click={() => emit('pick', 1)}>{title}</h2>\n}\n`,
  'main.tsx': `import Card from './card.qx'\nexport const view = <Card title="x" on:pick={(n) => n.toFixed()} />\nexport const bad = <Card title={1} />\n`,
  // (typed routes: routes.d.ts written beside routes.js, as `qatjs dev` and `qatjs check` write it)
  'routes.js': `import { router, page } from '@qatjs/router'\nexport default router({\n  '/': page('./card.qx'),\n  '/catalog': page('./card.qx'),\n})\n`,
  'link.tsx': `export const link = <a href="/cataloge">typo</a>\n`,
  'tsconfig.json': JSON.stringify({
    compilerOptions: { strict: true, jsx: 'preserve', jsxImportSource: '@qatjs/core', module: 'esnext', moduleResolution: 'bundler', noEmit: true, skipLibCheck: true, plugins: [{ name: '@qatjs/typescript-plugin' }] },
    include: ['*.tsx', 'routes.d.ts'],
  }),
}

let proc: ChildProcess
let seq = 0
const waiting = new Map<number, (body: any) => void>()
const events: any[] = []
const request = (command: string, args: object) =>
  new Promise<any>((resolve) => {
    const s = ++seq
    waiting.set(s, resolve)
    proc.stdin!.write(JSON.stringify({ seq: s, type: 'request', command, arguments: args }) + '\n')
  })
const at = (file: string, needle: string, offset = 0) => {
  const i = files[file].indexOf(needle) + offset
  const before = files[file].slice(0, i)
  return { file: dir + file, line: before.split('\n').length, offset: i - before.lastIndexOf('\n') }
}

beforeAll(async () => {
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  for (const [f, src] of Object.entries(files)) writeFileSync(dir + f, src)
  generateRoutes(dir)
  // the plugin is found through a probe location, as an editor's typescriptServerPlugins provide
  mkdirSync(dir + 'probe/node_modules/@qatjs', { recursive: true })
  symlinkSync(pkg.slice(0, -1), dir + 'probe/node_modules/@qatjs/typescript-plugin', 'junction') // (no symlink privilege needed on Windows)
  // (a tsserver plugin runs in TypeScript 6's tsserver: TypeScript 7's native server loads no JavaScript plugins)
  const tsserver = createRequire(pkg + 'package.json').resolve('typescript-6/lib/tsserver.js')
  proc = spawn(process.execPath, [tsserver, '--disableAutomaticTypingAcquisition', '--pluginProbeLocations', dir + 'probe'], { stdio: ['pipe', 'pipe', 'inherit'] })
  let buf = ''
  proc.stdout!.on('data', (chunk: Buffer) => {
    buf += chunk.toString()
    for (;;) {
      const m = /Content-Length: (\d+)\r\n\r\n/.exec(buf)
      if (!m) return
      const start = m.index + m[0].length
      const body = Buffer.from(buf.slice(start))
      const len = Number(m[1])
      if (body.length < len) return
      const msg = JSON.parse(body.subarray(0, len).toString())
      buf = body.subarray(len).toString()
      if (msg.type === 'response') waiting.get(msg.request_seq)?.(msg.body)
      else events.push(msg)
    }
  })
  await request('open', { file: dir + 'main.tsx', projectRootPath: dir })
}, 60_000)

afterAll(() => proc?.kill())

describe('@qatjs/typescript-plugin in tsserver', () => {
  it('a .tsx consumer gets the component\'s prop and event types', async () => {
    const ds = await request('semanticDiagnosticsSync', { file: dir + 'main.tsx' })
    expect(ds.map((d: any) => `${d.start.line}:${d.start.offset} TS${d.code}`)).toEqual([`${at('main.tsx', 'title={1}').line}:${at('main.tsx', 'title={1}').offset} TS2322`])
  }, 60_000)

  it('a link to no route is said as qatjs check says it (D351)', async () => {
    await request('open', { file: dir + 'link.tsx', projectRootPath: dir })
    const ds = await request('semanticDiagnosticsSync', { file: dir + 'link.tsx' })
    expect(ds.map((d: any) => d.text)).toEqual(['"/cataloge" is not a route of this app. The nearest is /catalog. (routes.d.ts lists them; an external link starts with its scheme: https://…; a link to what is no route — a folder of public/, another app here — takes `data-no-router`)'])
  }, 60_000)

  it('quick info on an event handler parameter', async () => {
    const q = await request('quickinfo', at('main.tsx', '(n)', 1))
    expect(q.displayString).toBe('(parameter) n: number')
  }, 60_000)

  it('go to definition lands in the .qx source', async () => {
    const d = await request('definition', at('main.tsx', '<Card', 2))
    expect(d.map((x: any) => [x.file.slice(dir.length), x.start.line])).toContainEqual(['card.qx', 1])
  }, 60_000)
})
