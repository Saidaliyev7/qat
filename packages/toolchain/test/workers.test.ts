// Workers (Phase 7b): `new Worker(new URL('./w.ts', import.meta.url), { type: 'module' })` served
// for a worker in `qatjs dev` (no import map there: specifiers resolved on the server) and built as
// its own hashed entry by `qatjs compress` (SRI in the import map and manifest, worker-src in the CSP).
// The browser half: examples/build-targets (dev and preview) and examples/ssr (a server route).
import { mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { compress } from '../src/compress.js'
import { dev } from '../src/dev.js'
import { devWorkers, workerModule } from '../src/workers.js'

const root = join(process.cwd(), 'packages/toolchain/test/.out/workers-app')
const write = (file: string, text: string) => (mkdirSync(dirname(join(root, file)), { recursive: true }), writeFileSync(join(root, file), text))

beforeAll(() => {
  rmSync(root, { recursive: true, force: true })
  write('package.json', JSON.stringify({ name: 'workers-app', private: true, type: 'module', dependencies: { '@qatjs/core': '*' } }))
  mkdirSync(join(root, 'node_modules'), { recursive: true })
  // (the workspace's qat, as an app installs it)
  symlinkSync(join(process.cwd(), 'packages/qat'), join(root, 'node_modules/qat'), 'junction')
  write('index.html', '<!doctype html><html><head><meta charset="utf-8"><title>w</title></head><body><script type="module" src="/src/main.ts"></script></body></html>')
  write('src/main.ts', "const w = new Worker(new URL('./w.ts', import.meta.url), { type: 'module' })\nconst c = new Worker(new URL('./classic.js', import.meta.url))\nexport { w, c }\n")
  write('src/w.ts', "import { signal } from '@qatjs/core'\nimport { twice } from './util.ts'\nconst n = signal(1)\nself.onmessage = (e: MessageEvent<number>) => (n.set(e.data), self.postMessage(twice(n())))\n")
  write('src/util.ts', 'export const twice = (x: number) => x * 2\n')
  write('src/classic.js', "import { twice } from './util.ts'\nself.onmessage = (e) => self.postMessage(twice(e.data))\n")
})

describe('workers in qatjs dev', () => {
  it('the worker URL gets ?worker; other `new URL`s are left alone', () => {
    expect(devWorkers("new Worker(new URL('./w.ts', import.meta.url), { type: 'module' })")).toBe("new Worker(new URL('./w.ts?worker', import.meta.url), { type: 'module' })")
    expect(devWorkers("new SharedWorker(new URL(\"./s.js?x=1\", import.meta.url))")).toBe('new SharedWorker(new URL("./s.js?x=1&worker", import.meta.url))')
    expect(devWorkers("const u = new URL('./a.png', import.meta.url)")).toBe("const u = new URL('./a.png', import.meta.url)")
  })

  it('a worker module: bare specifiers through the page’s import map, every import marked ?worker, no HMR client', () => {
    const map = { imports: { '@qatjs/core': '/@modules/@qatjs/core/dist/index.js', '@qatjs/core/': '/@modules/@qatjs/core/' } }
    const code = "import { hot as __qat_hot } from '/@qatjs/hmr.js';import { signal } from '@qatjs/core'\nimport { deep } from '@qatjs/core/deep'\nimport { x } from './x.ts'\nexport const s = __qat_hot.signal(import.meta.url, \"s\", signal, 1)\nimport('./lazy.js')\n"
    expect(workerModule(code, map)).toBe("import { signal } from '/@modules/@qatjs/core/dist/index.js?worker'\nimport { deep } from '/@modules/@qatjs/core/deep?worker'\nimport { x } from './x.ts?worker'\nexport const s = signal(1)\nimport('./lazy.js?worker')\n")
  })

  it('the server: the worker and what it imports, with bare specifiers resolved', async () => {
    const s = await dev({ root, port: 0, log: null, hmr: false })
    try {
      const main = await (await fetch(s.url + '/src/main.ts')).text()
      expect(main).toMatch(/new URL\(["']\.\/w\.ts\?worker["'], import\.meta\.url\)/)
      const w = await (await fetch(s.url + '/src/w.ts?worker')).text()
      expect(w).toMatch(/from ['"]\/@modules\/@qatjs\/core\/[^'"]+\?worker['"]/)
      expect(w).toMatch(/from ['"]\.\/util\.ts\?worker['"]/)
      const pkg = /from ['"](\/@modules\/@qatjs\/core\/[^'"]+)['"]/.exec(w)![1]
      const r = await fetch(s.url + pkg)
      expect(r.status).toBe(200)
      expect(await r.text()).not.toMatch(/from ['"](?![./])/) // (nothing bare left in the package either)
    } finally {
      await s.close()
    }
  })
})

describe('workers in qatjs compress', () => {
  let out: string
  beforeAll(async () => {
    await compress({ root, out: 'dist', log: null })
    out = join(root, 'dist')
  }, 30_000)

  it('each worker is its own entry: one hashed file with what it imports, its URL rewritten in the chunk', () => {
    const files = readdirSync(join(out, 'assets'))
    const w = files.find((f) => /^w-[\w-]{8}\.js$/.test(f))!
    const classic = files.find((f) => /^classic-[\w-]{8}\.js$/.test(f))!
    const main = readFileSync(join(out, 'assets', files.find((f) => f.startsWith('main-'))!), 'utf8')
    expect(main).toMatch(new RegExp(`new Worker\\(new URL\\([\`"']\\./${w}[\`"'],import\\.meta\\.url\\)`))
    const code = readFileSync(join(out, 'assets', w), 'utf8')
    expect(code).not.toMatch(/\bimport\b[^(]/) // (one file: no imports of the page's chunks)
    expect(code).toContain('postMessage')
    // a classic worker (no type: 'module') is an IIFE: no module syntax
    expect(readFileSync(join(out, 'assets', classic), 'utf8')).not.toMatch(/\bexport\b|\bimport\b/)
  })

  it('SRI: the import map and manifest.json carry its sha384; csp.json allows workers from self', () => {
    const manifest = JSON.parse(readFileSync(join(out, 'manifest.json'), 'utf8'))
    expect(manifest['src/w.ts']).toMatchObject({ file: expect.stringMatching(/^assets\/w-/), worker: 'esm', integrity: expect.stringMatching(/^sha384-/) })
    expect(manifest['src/classic.js']).toMatchObject({ worker: 'iife' })
    const html = readFileSync(join(out, 'index.html'), 'utf8')
    expect(html).toContain(`"/${manifest['src/w.ts'].file}":"${manifest['src/w.ts'].integrity}"`)
    const csp = JSON.parse(readFileSync(join(out, 'csp.json'), 'utf8'))
    expect(csp.directives['worker-src']).toEqual(["'self'"])
    expect(csp.policy).toContain("worker-src 'self'")
  })

  it('a worker URL that names no file is a build error', async () => {
    write('src/main.ts', "new Worker(new URL('./missing.ts', import.meta.url), { type: 'module' })\n")
    await expect(compress({ root, out: 'dist2', log: null })).rejects.toThrow(/missing\.ts does not exist/)
  })
})
