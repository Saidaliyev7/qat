// Env across builds and deployments (Phase 5 item 8): precedence (files > process env), mode flags,
// runtime variables filled at deploy time (#qat-env) under qatjs preview, the boot error for a
// missing one, `qatjs env`. (A non-PUBLIC_ reference is a compile error: dev.test.ts, QX-ENV-PRIVATE.)
import { execFileSync } from 'node:child_process'
import { createServer } from 'node:http'
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { chromium } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { compress } from '../src/compress.js'
import { dev } from '../src/dev.js'
import { envTypes, loadEnv } from '../src/env.js'
import { checkFederationEnv } from '../src/federation.js'
import { preview } from '../src/preview.js'

const root = join(process.cwd(), 'packages/toolchain/test/.out/env-app')
const bin = join(process.cwd(), 'packages/toolchain/bin/qatjs.js')
const write = (f: string, text: string) => (mkdirSync(dirname(join(root, f)), { recursive: true }), writeFileSync(join(root, f), text))

beforeAll(() => {
  rmSync(root, { recursive: true, force: true })
  write('package.json', JSON.stringify({ name: 'env-app', private: true, type: 'module', dependencies: { '@qatjs/core': '*' } }))
  write('.env', 'PUBLIC_TITLE=Base title\nPUBLIC_API_URL=runtime\nPUBLIC_LEVEL=env\nDATABASE_URL=postgres://secret@db\n')
  write('.env.local', 'PUBLIC_LEVEL=env.local\n')
  write('.env.production', 'PUBLIC_TITLE=Production title\nPUBLIC_LEVEL=env.production\n')
  write('.env.production.local', 'PUBLIC_LEVEL=env.production.local\n')
  write('index.html', '<!doctype html><html><head><title>env</title></head><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>')
  write('src/main.js', "import { render } from '@qatjs/core'\nimport App from './app.qx'\nrender(App, document.getElementById('app'))\n")
  write('src/app.qx', 'export default function App() {\n  return <p><b class="title">{import.meta.env.PUBLIC_TITLE}</b> <i class="api">{import.meta.env.PUBLIC_API_URL}</i> <u class="mode">{import.meta.env.MODE} {String(import.meta.env.PROD)}</u></p>\n}\n')
})

describe('precedence', () => {
  it('.env.<mode>.local > .env.<mode> > .env.local > .env > process env (QAT_PUBLIC_*)', () => {
    const env = (mode: string, processEnv = {}) => loadEnv(root, mode, { command: 'build', processEnv })
    expect(env('production').client.PUBLIC_LEVEL).toBe('env.production.local')
    expect(env('staging').client.PUBLIC_LEVEL).toBe('env.local')
    rmSync(join(root, '.env.local'))
    expect(env('staging').client.PUBLIC_LEVEL).toBe('env')
    // the process environment only fills what no file gives
    expect(env('staging', { QAT_PUBLIC_LEVEL: 'ci', QAT_PUBLIC_REGION: 'eu', PUBLIC_IGNORED: 'x', QAT_SECRET: 'no' }).client).toMatchObject({ PUBLIC_LEVEL: 'env', PUBLIC_REGION: 'eu' })
    expect(env('staging', { QAT_PUBLIC_REGION: 'eu' }).sources.PUBLIC_REGION).toBe('process env QAT_PUBLIC_REGION')
    expect(env('staging', { PUBLIC_IGNORED: 'x' }).client.PUBLIC_IGNORED).toBeUndefined()
    write('.env.local', 'PUBLIC_LEVEL=env.local\n')
  })

  it('mode flags follow the command: compress --mode staging is MODE staging, PROD true; dev is DEV', () => {
    expect(loadEnv(root, 'staging', { command: 'build' }).client).toMatchObject({ MODE: 'staging', PROD: true, DEV: false })
    expect(loadEnv(root, 'staging', { command: 'serve' }).client).toMatchObject({ MODE: 'staging', PROD: false, DEV: true })
  })

  it('a runtime variable is public, typed, and not a value', () => {
    const env = loadEnv(root, 'production', { command: 'build' })
    expect(env.runtime).toEqual(['PUBLIC_API_URL'])
    expect(env.client.PUBLIC_API_URL).toBeUndefined()
    expect(env.names.public).toContain('PUBLIC_API_URL')
  })
})

describe('env.d.ts is the repository’s, not the machine’s (D356)', () => {
  it('a name the process alone gives is not written — the file changed with whoever ran the command; declared in a file with no value, it is typed, and the process’s value is its value', () => {
    const env = (mode: string, processEnv = {}) => loadEnv(root, mode, { command: 'build', processEnv })
    write('.env.local', 'PUBLIC_LEVEL=env.local\n')
    const ci = { QAT_PUBLIC_REGION: 'eu', QAT_PUBLIC_DECLARED: 'from-ci' }
    expect(envTypes(env('staging', ci))).not.toContain('PUBLIC_REGION')
    expect(envTypes(env('staging', ci))).toBe(envTypes(env('staging', {})))
    // (the value still reaches the app)
    expect(env('staging', ci).client.PUBLIC_REGION).toBe('eu')
    write('.env.staging', 'PUBLIC_DECLARED=\n')
    const e = env('staging', ci)
    expect([envTypes(e).includes('readonly PUBLIC_DECLARED: string'), e.client.PUBLIC_DECLARED, e.sources.PUBLIC_DECLARED]).toEqual([true, 'from-ci', 'process env QAT_PUBLIC_DECLARED'])
    expect(env('staging', {}).client.PUBLIC_DECLARED).toBe('')
    // (and the file is the same whether the process gave it or not: its names in the files' order)
    expect(envTypes(e)).toBe(envTypes(env('staging', {})))
    rmSync(join(root, '.env.staging'))
  })
})

// (Windows runners: one Chrome launch took 12 s there, D234 — one browser for the file, and room for it)
const WIN = process.platform === 'win32'
const T = WIN ? 60_000 : 30_000
const WAIT = WIN ? 20_000 : 10_000

describe('runtime variables: one build, filled at deploy time', () => {
  let out: string
  let server: Awaited<ReturnType<typeof preview>> | undefined
  let browser: any
  const browserTest = async (fill: Record<string, string> | null, check: (page: any) => Promise<void>) => {
    const html = readFileSync(join(out, 'index.html'), 'utf8')
    try {
      if (fill) writeFileSync(join(out, 'index.html'), html.replace('<script type="application/json" id="qat-env">{}</script>', `<script type="application/json" id="qat-env">${JSON.stringify(fill)}</script>`))
      // (where the time goes, printed: Windows timed out here twice, D233)
      const at = performance.now()
      const times: string[] = []
      const lap = (what: string) => times.push(`${what} ${Math.round(performance.now() - at)} ms`)
      // (127.0.0.1 named and bound: on Windows `localhost` resolves to ::1 first)
      server = await preview({ root, port: 0, log: null, host: '127.0.0.1' })
      lap('preview')
      const context = await browser.newContext()
      lap('context')
      const page = await context.newPage()
      lap('page')
      const goto = page.goto.bind(page)
      page.goto = async (u: string, o?: any) => {
        const r = await goto(u, o)
        lap('goto')
        return r
      }
      // (what the page got, when a wait fails: the status of each response and the page's HTML — a
      // bare timeout said nothing on Windows, D233)
      const got: string[] = []
      page.on('response', (r: any) => got.push(`${r.status()} ${new URL(r.url()).pathname}`))
      page.on('pageerror', (e: any) => got.push('pageerror: ' + e.message))
      try {
        await check(page)
        lap('checked')
      } catch (e) {
        throw new Error(`${(e as Error).message}\n  times: ${times.join(', ')}\n  responses: ${got.join(', ')}\n  html: ${(await page.content().catch(() => '?')).slice(0, 800)}`)
      } finally {
        await context.close()
        console.log(`env.test browser: ${times.join(', ')} (${server?.url})`)
      }
    } finally {
      await server?.close()
      writeFileSync(join(out, 'index.html'), html)
    }
  }
  beforeAll(async () => {
    const t0 = performance.now()
    out = (await compress({ root, log: null })).outDir
    const built = performance.now()
    browser = await chromium.launch({ channel: 'chrome' })
    console.log(`env.test build: ${Math.round(built - t0)} ms, chrome launch: ${Math.round(performance.now() - built)} ms`)
  }, T)
  // (the browser closes before the server, whose close waits for its connections; under the full
  // suite's load Chrome's close took longer than the default 10 s hook timeout: the launch's T here
  // too, Phase 10 A1)
  afterAll(async () => {
    await browser?.close()
    await server?.close()
  }, T)

  it('compress inlines the build-time variables and leaves the runtime one to the page', () => {
    const js = readdirSync(join(out, 'assets')).filter((f) => f.endsWith('.js')).map((f) => readFileSync(join(out, 'assets', f), 'utf8'))
    const all = readFileSync(join(out, 'index.html'), 'utf8') + js.join('\n')
    expect(all).toContain('Production title')
    expect(all).toContain('globalThis.__qat_env.PUBLIC_API_URL')
    expect(all).not.toContain('postgres://secret')
    expect(readFileSync(join(out, 'index.html'), 'utf8')).toContain('<script type="application/json" id="qat-env">{}</script>')
  })

  it('dist/env.json lists every variable with its source, runtime ones as runtime', () => {
    expect(JSON.parse(readFileSync(join(out, 'env.json'), 'utf8'))).toEqual({
      $schema: 'https://qat.dev/schema/env/v1.json',
      version: 1,
      MODE: { source: 'qatjs compress --mode production', value: 'production' },
      DEV: { source: 'qatjs compress --mode production', value: false },
      PROD: { source: 'qatjs compress --mode production', value: true },
      BASE_URL: { source: 'qatjs compress --mode production', value: '/' },
      PUBLIC_TITLE: { source: '.env.production', value: 'Production title' },
      PUBLIC_LEVEL: { source: '.env.production.local', value: 'env.production.local' },
      PUBLIC_API_URL: { source: 'runtime' },
    })
  })

  it('under qatjs preview with #qat-env filled: both read identically through import.meta.env', async () => {
    await browserTest({ PUBLIC_API_URL: 'https://api.staging.example' }, async (page) => {
      await page.goto(server!.url + '/')
      await page.locator('.title').waitFor({ timeout: WAIT })
      expect(await page.locator('.title').textContent()).toBe('Production title')
      expect(await page.locator('.api').textContent()).toBe('https://api.staging.example')
      expect(await page.locator('.mode').textContent()).toBe('production true')
    })
  }, T)

  it('a runtime variable missing at boot: QatEnvError naming it, and the app does not start', async () => {
    await browserTest(null, async (page) => {
      const errors: string[] = []
      page.on('console', (m: any) => m.type() === 'error' && errors.push(m.text()))
      await page.goto(server!.url + '/')
      await page.locator('[data-qat-env-error]').waitFor({ timeout: WAIT })
      expect(await page.locator('[data-qat-env-error]').textContent()).toBe('qatjs env: runtime variable PUBLIC_API_URL not set: fill #qat-env when deploying (docs/dev.md#env)')
      expect(await page.locator('#app').innerHTML()).toBe('')
      expect(errors.join('\n')).toContain('QatEnvError')
    })
  }, T)
})

describe('qatjs dev with runtime variables', () => {
  it('fills #qat-env from the process environment (QAT_PUBLIC_X)', async () => {
    process.env.QAT_PUBLIC_API_URL = 'http://localhost:3000'
    const s = await dev({ root, port: 0, log: null })
    try {
      const html = await (await fetch(s.url + '/')).text()
      expect(html).toContain('<script type="application/json" id="qat-env">{"PUBLIC_API_URL":"http://localhost:3000"}</script>')
      expect(await (await fetch(s.url + '/src/app.qx')).text()).toContain('import.meta.env = globalThis.__qat_env || {')
    } finally {
      delete process.env.QAT_PUBLIC_API_URL
      await s.close()
    }
  })
})

describe('a remote cannot have runtime variables', () => {
  it('the error names them and says how values reach a remote', async () => {
    write('qat.federate.js', "export default { name: 'envremote', exposes: { './x': './src/main.js' } }\n")
    try {
      await expect(compress({ root, log: null })).rejects.toThrow(/a remote cannot have runtime variables \(PUBLIC_API_URL\): the shell passes values with federate\(\{ env \}\)/)
    } finally {
      rmSync(join(root, 'qat.federate.js'))
    }
  })
})

describe('qatjs check on a shell: what its remotes expect from it', () => {
  it('QX-FEDERATION-ENV for a name a remote expects that the shell does not pass', async () => {
    const shell = join(root, '../env-shell')
    mkdirSync(shell, { recursive: true })
    const server = createServer((_, res) => res.end(JSON.stringify({ name: 'payments', exposes: {}, shared: {}, env: ['PUBLIC_API_URL', 'PUBLIC_REGION'] })))
    await new Promise<void>((r) => server.listen(0, r))
    const url = `http://localhost:${(server.address() as any).port}/qat.json`
    try {
      writeFileSync(join(shell, '.env'), 'PUBLIC_API_URL=https://api.example\n')
      writeFileSync(join(shell, 'qat.federate.js'), `export default { name: 'shop', remotes: { payments: '${url}' }, env: ['PUBLIC_API_URL'] }\n`)
      expect((await checkFederationEnv(shell)).map((d) => [d.code, d.message])).toEqual([['QX-FEDERATION-ENV', 'remote payments expects PUBLIC_REGION from the shell: add it to env in qat.federate.js (env: ["PUBLIC_REGION"])']])
      writeFileSync(join(shell, 'qat.federate.js'), `export default { name: 'shop', remotes: { payments: '${url}' }, env: ['PUBLIC_API_URL', 'PUBLIC_REGION'] }\n`)
      expect(await checkFederationEnv(shell)).toEqual([])
    } finally {
      server.close()
    }
  })
})

describe('qatjs env', () => {
  it('prints every variable, its value (secrets masked) and its source', () => {
    const out = execFileSync(process.execPath, [bin, 'env', root, '--mode', 'production', '--build'], { encoding: 'utf8', env: { ...process.env, QAT_PUBLIC_CI: '1' } })
    expect(out).toBe(`qatjs env — mode production (qatjs compress); precedence: .env.production.local > .env.production > .env.local > .env > process env (QAT_PUBLIC_*)
MODE            production            qatjs compress --mode production
DEV             false                 qatjs compress --mode production
PROD            true                  qatjs compress --mode production
BASE_URL        /                     qatjs compress --mode production
PUBLIC_CI       1                     process env QAT_PUBLIC_CI
PUBLIC_TITLE    Production title      .env.production
PUBLIC_LEVEL    env.production.local  .env.production.local
PUBLIC_API_URL  runtime               .env  (supplied at deploy time (#qat-env))
DATABASE_URL    ••••••                .env  (not public: never reaches the browser)
`)
    expect(execFileSync(process.execPath, [bin, 'env', root, '--show'], { encoding: 'utf8' })).toContain('postgres://secret@db')
  })

  it('--mode staging (qatjs dev): its files, DEV true, the precedence line for the mode', () => {
    write('.env.staging', 'PUBLIC_TITLE=Staging title\n')
    try {
      const out = execFileSync(process.execPath, [bin, 'env', root, '--mode', 'staging'], { encoding: 'utf8', env: Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('QAT_PUBLIC_'))) })
      expect(out).toMatchInlineSnapshot(`
        "qatjs env — mode staging (qatjs dev); precedence: .env.staging.local > .env.staging > .env.local > .env > process env (QAT_PUBLIC_*)
        MODE            staging        qatjs dev --mode staging
        DEV             true           qatjs dev --mode staging
        PROD            false          qatjs dev --mode staging
        BASE_URL        /              qatjs dev --mode staging
        PUBLIC_TITLE    Staging title  .env.staging
        PUBLIC_LEVEL    env.local      .env.local
        PUBLIC_API_URL  runtime        .env  (supplied at deploy time (#qat-env))
        DATABASE_URL    ••••••         .env  (not public: never reaches the browser)
        "
      `)
    } finally {
      rmSync(join(root, '.env.staging'))
    }
  })
})
