// qatjs compress, security and budgets (D132, D133): SRI on what the page loads and an integrity map
// for lazy chunks, csp.json with the inline hashes (and a nonce variant), audit.json, and route
// budgets (page(p, { budget })) that fail the build.
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { compress } from '../src/compress.js'
import { NONCE, addIntegrity } from '../src/secure.js'

const root = join(process.cwd(), 'packages/toolchain/test/.out/secure-app')
const write = (f: string, text: string) => (mkdirSync(dirname(join(root, f)), { recursive: true }), writeFileSync(join(root, f), text))
const routes = (budget: string) =>
  `import { page, router } from '@qatjs/router'\nexport default router({\n  '/': page('./pages/home.qx'),\n  '/big': page('./pages/big.qx', { budget: '${budget}' }),\n})\n`

beforeAll(() => {
  rmSync(root, { recursive: true, force: true })
  write('package.json', JSON.stringify({ name: 'secure-app', private: true, type: 'module', dependencies: { '@qatjs/core': '*', '@qatjs/router': '*' } }))
  write('.env', 'PUBLIC_API_URL=runtime\n')
  write('index.html', '<!doctype html><html><head><title>x</title></head><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>')
  write('src/main.js', "import { render } from '@qatjs/core'\nimport routes from './routes.js'\nrender(routes, document.getElementById('app'))\n")
  write('src/routes.js', routes('1kb'))
  write('src/pages/home.qx', 'export default function Home() {\n  return <h1>{import.meta.env.PUBLIC_API_URL}</h1>\n}\n')
  write('src/pages/big.qx', `export default function Big() {\n  const words = ${JSON.stringify(Array.from({ length: 400 }, (_, i) => 'word' + i * 7919))}\n  return <ul>{words.map((w) => <li>{w}</li>)}</ul>\n}\n`)
})

describe('qatjs compress: security outputs and budgets', () => {
  let out: string
  it('a route over its budget fails the build, naming the route and the sizes', async () => {
    await expect(compress({ root, log: null })).rejects.toThrow(/over budget:\n  \/big: \d+\.\d\d kB of 1\.00 kB \(page\(…, \{ budget \}\)\)/)
  })

  it('within budget: --analyze lists each route’s initial JS and its budget', async () => {
    write('src/routes.js', routes('200kb'))
    const logs: string[] = []
    const r = await compress({ root, analyze: true, log: (l: string) => logs.push(l) })
    out = r.outDir
    expect(r.routes!.find((x: any) => x.path === '/big')).toMatchObject({ budget: 200_000 })
    expect(logs.join('\n')).toMatch(/\/big\s+\d+\.\d\d kB\s+200\.00 kB ok/)
    expect(logs.join('\n')).toMatch(/^\/\s+\d+\.\d\d kB\s+—$/m)
  })

  it('SRI: each script and preload the page references carries its sha384; lazy chunks are in the import map', () => {
    const html = readFileSync(join(out, 'index.html'), 'utf8')
    const refs = [...html.matchAll(/<(?:script|link)\b[^>]*?(?:src|href)="(\/assets\/[^"]+)"[^>]*integrity="([^"]+)"/g)]
    expect(refs.length).toBeGreaterThan(0)
    for (const [, url, sri] of refs) expect(sri).toBe('sha384-' + createHash('sha384').update(readFileSync(join(out, url))).digest('base64'))
    const map = JSON.parse(/<script type="importmap"[^>]*>(.*?)<\/script>/.exec(html)![1])
    const lazy = Object.keys(map.integrity)
    expect(lazy.some((u) => /\/assets\/big-/.test(u))).toBe(true)
    // (before the first module load: here the env loader's import())
    expect(html.indexOf('type="importmap"')).toBeLessThan(html.indexOf('import("/assets/'))
    expect(html.indexOf('import("/assets/')).toBeGreaterThan(0)
  })

  it('csp.json: the inline scripts’ hashes, no unsafe-*, and a nonce variant whose placeholder the page carries', () => {
    const html = readFileSync(join(out, 'index.html'), 'utf8')
    const csp = JSON.parse(readFileSync(join(out, 'csp.json'), 'utf8'))
    const inline = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].filter(([, a]) => !/src=|application\/json/.test(a)).map(([, , body]) => `'sha256-${createHash('sha256').update(body).digest('base64')}'`)
    expect(inline.length).toBeGreaterThanOrEqual(2) // the env bootstrap and the import map, at least
    for (const h of inline) expect(csp.directives['script-src']).toContain(h)
    expect(csp.policy).not.toMatch(/unsafe-/)
    expect(csp.directives['object-src']).toEqual(["'none'"])
    expect(csp.nonce.policy).toContain(`'nonce-${NONCE}'`)
    expect(html).toContain(`nonce="${NONCE}"`)
    // the runtime env element is JSON: not script, no nonce, and filling it changes no hash
    expect(html).toMatch(/<script type="application\/json" id="qat-env">\{\}<\/script>/)
  })

  it('audit.json: every bundled package with its version and license', () => {
    const audit = JSON.parse(readFileSync(join(out, 'audit.json'), 'utf8'))
    const names = audit.packages.map((p: any) => p.name)
    expect(names).toEqual(expect.arrayContaining(['@qatjs/core', '@qatjs/router']))
    for (const p of audit.packages) expect(p).toMatchObject({ version: expect.any(String), license: 'MIT', chunks: expect.any(Array) })
  })
})

describe('addIntegrity', () => {
  it('a self-closed <link … /> keeps its slash at the end, after integrity', () => {
    const dir = join(root, 'sri-only')
    mkdirSync(join(dir, 'assets'), { recursive: true })
    writeFileSync(join(dir, 'assets/a-12345678.css'), 'p{}')
    const html = addIntegrity('<link rel="stylesheet" href="/assets/a-12345678.css" /><link rel="stylesheet" href="/assets/a-12345678.css">', dir, { importMap: false })
    const sri = 'sha384-' + createHash('sha384').update('p{}').digest('base64')
    expect(html).toBe(`<link rel="stylesheet" href="/assets/a-12345678.css" integrity="${sri}" /><link rel="stylesheet" href="/assets/a-12345678.css" integrity="${sri}">`)
  })

  it('the integrity map goes after <meta charset> (which must stay within the first 1024 bytes)', () => {
    const dir = join(root, 'sri-map')
    mkdirSync(join(dir, 'assets'), { recursive: true })
    writeFileSync(join(dir, 'assets/lazy-12345678.js'), 'export {}')
    const html = addIntegrity('<html><head>\n  <meta charset="utf-8" />\n<title>x</title></head></html>', dir)
    expect(html).toMatch(/^<html><head>\n {2}<meta charset="utf-8" \/><script type="importmap">\{"integrity":\{"\/assets\/lazy-12345678\.js":"sha384-/)
    expect(addIntegrity('<html><head><title>x</title></head></html>', dir)).toMatch(/^<html><head><script type="importmap">/)
  })
})
