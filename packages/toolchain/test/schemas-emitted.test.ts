// Every emitted file validates (Phase 7b, @qatjs/schemas): the shop (client, server and static
// modes), the SSR example, the federation example (Qat, React and Angular remotes and the shell),
// the docs site (the static adapter), one app under each deploy adapter (node with --static,
// static, edge) and the bundle cases (in full, and as two audience builds) are built, and every
// JSON file in their outputs is either Qat's — then it
// starts with `$schema` and `version` and validates against that schema — or the app's own,
// named below with the reason. The CLI's --json outputs and the dev qat.json are checked too, and
// the readers take the old unversioned form as well as the new one.
import { execFileSync, spawn } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { join, relative } from 'node:path'
import { pathToFileURL } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CURRENT, readManifest, validate } from '@qatjs/schemas'
import { devManifest } from '../src/federation.js'

const repo = join(import.meta.dirname, '../../..')
const bin = join(import.meta.dirname, '../bin/qatjs.js')
const out = join(import.meta.dirname, '.out/schemas')
const examples = join(repo, 'examples')

/** Qat's files, by their path in an output */
const QAT: [RegExp, string][] = [
  [/^qat\.json$/, 'qat'],
  [/^env\.json$/, 'env'],
  [/^csp\.json$/, 'csp'],
  [/^audit\.json$/, 'audit'],
  [/^core\.json$/, 'core'],
  [/^manifest\.json$/, 'manifest'],
  [/^report\.json$/, 'report'],
  [/^proof\.json$/, 'proof'],
  [/^server\/routes\.json$/, 'routes'],
  [/^server\/cache\.json$/, 'cache'],
  [/^shake\.json$/, 'shake-report'],
  [/^i18n\.json$/, 'i18n'],
  [/^assets\/i18n\/[\w-]+\.[\w-]+-[\w-]{8}\.json$/, 'messages'],
  [/^static\.json$/, 'static'],
  // (11b B2: this build and the earlier ones a deploy keeps)
  [/^versions\.json$/, 'versions'],
  // the program graph (additions §6.3): the full graph, the slices' index and the slices (routes and chunk parts)
  [/^graph\.json$/, 'graph'],
  [/^graph\/(index\.json|(routes|chunks)\/.+\.json)$/, 'graph'],
]
/** an audience build's files: dist/<name>/… is a whole build, plus its audience.json */
const AUDIENCE: [RegExp, string] = [/^audience\.json$/, 'audience']
/** the app's own JSON files: [output, path pattern, why it is not Qat's] */
const OWN: [string, RegExp, string][] = [
  ['docs', /^assets\/search-[\w-]+\.json$/, "the docs site's search index, emitted by its own plugin (plugins/docs.js)"],
  // (`qatjs federate`, B5: the standard Custom Elements Manifest, not a Qat format; custom-elements.test.ts validates it)
  ...['federation-widgets', 'federation-angular-widgets', 'federation-vue-widgets', 'federation-vue-dates', 'federation-ng-orders'].map((b): [string, RegExp, string] => [b, /^custom-elements\.json$/, 'the Custom Elements Manifest (schema 2.1.0)']),
]

/** a small app with a route of each kind, built under each deploy adapter (package.json#qat.adapter) */
const DEPLOY: Record<string, string> = {
  'index.html': '<!doctype html><html><head><title>t</title></head><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>',
  'src/main.js': "import { render } from '@qatjs/core'\nimport routes from './routes.js'\nrender(routes, document.getElementById('app'))\n",
  'src/routes.js': "import { page, router } from '@qatjs/router'\nexport default router({\n  '/': page('./pages/home.qx', { mode: 'static' }),\n  '/now': page('./pages/home.qx', { mode: 'server' }),\n  '/p/:id': page('./pages/home.qx', { mode: 'static', paths: () => [{ id: 'a' }] }),\n  '/app': page('./pages/home.qx'),\n  '*': page('./pages/home.qx', { mode: 'static' }),\n})\n",
  'src/pages/home.qx': "export default function Home() {\n  let n = load(async () => 42, { cache: 'static' })\n  return <p>{n.data}</p>\n}\n",
}

const qat = (args: string[], env: Record<string, string> = {}) => execFileSync(process.execPath, [bin, ...args], { encoding: 'utf8', stdio: 'pipe', env: { ...process.env, ...env }, maxBuffer: 64 << 20 })
/** every .json file under dir, relative, with `/` */
const jsonFiles = (dir: string, base = dir): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = join(dir, f)
    return statSync(p).isDirectory() ? jsonFiles(p, base) : f.endsWith('.json') ? [relative(base, p).replaceAll('\\', '/')] : []
  })

/** output name → [its directory, the app it was built from] */
const builds: Record<string, [string, string]> = {}
let servers: (Server | null)[] = []

beforeAll(async () => {
  rmSync(out, { recursive: true, force: true })
  mkdirSync(out, { recursive: true })
  const build = (name: string, app: string, args: string[] = [], env: Record<string, string> = {}, cmd = 'compress') => {
    qat([cmd, app, '--out', join(out, name), ...args], env)
    builds[name] = [join(out, name), app]
  }
  const shop = join(examples, 'shop')
  build('shop-client', shop, [], { QAT_MODE: 'client' })
  build('shop-server', shop, [], { QAT_MODE: 'server' })
  build('shop-static', shop, [], { QAT_MODE: 'static' })
  build('ssr', join(examples, 'ssr'))
  build('docs', join(examples, 'docs'))
  // the deploy adapters (under examples/ssr: its node_modules has qat, @qatjs/router and @qatjs/load)
  for (const adapter of ['node', 'static', 'edge']) {
    const app = join(examples, 'ssr/.out/schemas-deploy-' + adapter)
    rmSync(app, { recursive: true, force: true })
    for (const [f, text] of Object.entries(DEPLOY)) mkdirSync(join(app, f, '..'), { recursive: true }), writeFileSync(join(app, f), text)
    writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'schemas-deploy', private: true, type: 'module', qat: { adapter, site: 'https://example.test' } }))
    build('deploy-' + adapter, app, adapter === 'node' ? ['--static'] : [])
  }
  // federation: the remotes (Qat, React; the Angular one from a stand-in for its CLI's output)
  const fed = join(examples, 'federation')
  for (const app of ['payments', 'account', 'widgets', 'vue-widgets', 'vue-dates', 'ng-orders']) build('federation-' + app, join(fed, app), [], {}, 'federate')
  const ng = join(out, 'angular-widgets')
  mkdirSync(join(ng, 'dist/angular/browser'), { recursive: true })
  cpSync(join(fed, 'angular-widgets/qat.federate.js'), join(ng, 'qat.federate.js'))
  writeFileSync(join(ng, 'package.json'), JSON.stringify({ name: 'ngwidgets', private: true, type: 'module' }))
  writeFileSync(join(ng, 'dist/angular/browser/main-ABC123.js'), 'export {}\n')
  qat(['federate', ng])
  builds['federation-angular-widgets'] = [join(ng, 'dist'), ng]
  // the shell reads its remotes' (v1) qat.json at their URLs while it builds, as build.js serves them
  const ports: Record<string, number> = { payments: 4301, widgets: 4302, account: 4303, 'angular-widgets': 4304, 'vue-widgets': 4305, 'vue-dates': 4306, 'ng-orders': 4307 }
  servers = await Promise.all(
    Object.entries(ports).map(
      ([app, port]) =>
        new Promise<Server | null>((resolve) => {
          const s = createServer((req, res) => {
            const f = join(builds['federation-' + app][0], 'qat.json')
            if (req.url !== '/qat.json') return res.writeHead(404).end()
            res.writeHead(200, { 'content-type': 'application/json' }).end(readFileSync(f))
          })
          s.once('error', () => resolve(null)) // (taken: a preview server of the e2e suite answers instead)
          s.listen(port, 'localhost', () => resolve(s))
        }),
    ),
  )
  const shellOut = join(out, 'federation-shell')
  await new Promise((resolve, reject) =>
    spawn(process.execPath, [bin, 'federate', join(fed, 'shell'), '--out', shellOut], { stdio: 'pipe' }).on('exit', (code) => (code ? reject(new Error('qatjs federate shell: ' + code)) : resolve(code))),
  )
  builds['federation-shell'] = [shellOut, join(fed, 'shell')]
  // the bundle cases: in full, and `--audience officer --audience admin` (dist/officer/, dist/admin/)
  const cases = join(examples, 'bundle-cases')
  build('bundle-cases', cases)
  qat(['compress', cases, '--out', join(out, 'bundle-cases-audiences'), '--audience', 'officer', '--audience', 'admin'])
  for (const a of ['officer', 'admin']) builds['bundle-cases-' + a] = [join(out, 'bundle-cases-audiences', a), cases]
}, 300_000)

afterAll(() => {
  for (const s of servers) s?.close()
})

describe('every JSON file in the outputs', () => {
  it('was built: the shop in three modes, the SSR example, the docs site, seven remotes and the shell', () => {
    expect(Object.keys(builds).sort()).toEqual(['bundle-cases', 'bundle-cases-admin', 'bundle-cases-officer', 'deploy-edge', 'deploy-node', 'deploy-static', 'docs', 'federation-account', 'federation-angular-widgets', 'federation-ng-orders', 'federation-payments', 'federation-shell', 'federation-vue-dates', 'federation-vue-widgets', 'federation-widgets', 'shop-client', 'shop-server', 'shop-static', 'ssr'])
  })

  it("is Qat's and validates against its schema, or is the app's own (named)", () => {
    const seen: Record<string, number> = {}
    const unknown: string[] = []
    for (const [name, [dir, app]] of Object.entries(builds))
      for (const file of jsonFiles(dir)) {
        const schema = [...QAT, ...(name.startsWith('bundle-cases-') ? [AUDIENCE] : [])].find(([re]) => re.test(file))?.[1]
        if (!schema) {
          // copied from the app's public/ as it is, or listed as the app's own
          if (existsSync(join(app, 'public', file)) || OWN.some(([o, re]) => o === name && re.test(file))) continue
          unknown.push(`${name}/${file}`)
          continue
        }
        const json = JSON.parse(readFileSync(join(dir, file), 'utf8'))
        expect([name, file, Object.keys(json).slice(0, 2)]).toEqual([name, file, ['$schema', 'version']])
        expect([name, file, json.$schema]).toEqual([name, file, `https://qat.dev/schema/${schema}/v${CURRENT[schema as keyof typeof CURRENT]}.json`])
        expect([name, file, validate(json)]).toEqual([name, file, []])
        expect(readManifest(json)).toEqual(json)
        seen[schema] = (seen[schema] ?? 0) + 1
      }
    expect(unknown).toEqual([])
    // every Qat format these builds write (report and proof arrive with the bundler's 7b items)
    for (const s of ['qat', 'env', 'csp', 'audit', 'core', 'manifest', 'routes', 'cache', 'shake-report', 'i18n', 'messages', 'audience', 'static', 'versions']) expect([s, seen[s] > 0]).toEqual([s, true])
    // (static.json: the docs site, and the node --static and static adapter builds)
    expect(seen.static).toBe(3)
    // (each audience build has its audience.json; the fixture's ten message files per full build, five chunks × two locales; the shop's 26 in each of
    // its three builds, thirteen chunks × en and az; the docs' 26, B5's landing and qat/ui pages among them, 9c's /ui/form,
    // 11b B3's archived page)
    expect(seen.audience).toBe(2)
    expect(seen.messages).toBe(10 + 8 + 10 + 3 * 26 + 26)
  })

  it("the deploy adapters' outputs: what each wrote, and the edge worker's JSON inside it", () => {
    const [node] = builds['deploy-node']
    expect(JSON.parse(readFileSync(join(node, 'static.json'), 'utf8'))).toMatchObject({ adapter: 'node', shell: null, sitemap: 'sitemap.xml' })
    expect(existsSync(join(node, 'server/pages/p/a.html'))).toBe(true)
    const [stat] = builds['deploy-static']
    expect(existsSync(join(stat, 'server'))).toBe(false)
    expect(JSON.parse(readFileSync(join(stat, 'static.json'), 'utf8'))).toMatchObject({ adapter: 'static', shell: '200.html' })
    // the edge build has no static.json (no --static): its server files are bundled into the worker
    const [edge] = builds['deploy-edge']
    expect(existsSync(join(edge, '_worker.js'))).toBe(true)
    expect(existsSync(join(edge, 'static.json'))).toBe(false)
    const worker = readFileSync(join(edge, '_worker.js'), 'utf8')
    expect(worker).not.toContain('qat.dev/schemas/')
  })

  it("a federation remote's fragment (GET /__qat/fragment, ssr: 'fragment') validates, and so does its redirect form", async () => {
    const [account] = builds['federation-account']
    const { handler } = await import(pathToFileURL(join(account, 'server/entry.mjs')).href)
    const res = await handler(new Request('http://localhost/__qat/fragment?expose=./routes&path=/'))
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(Object.keys(json).slice(0, 2)).toEqual(['$schema', 'version'])
    expect(json.$schema).toBe('https://qat.dev/schema/fragment/v1.json')
    expect(validate(json)).toEqual([])
    expect(readManifest(json)).toEqual(json)
    expect(validate({ $schema: 'https://qat.dev/schema/fragment/v1.json', version: 1, redirect: '/login' })).toEqual([])
  })

  it("the bundle cases' library declaration (vendor/tiny-date/qat.shake.json) validates", () => {
    const json = JSON.parse(readFileSync(join(examples, 'bundle-cases/vendor/tiny-date/qat.shake.json'), 'utf8'))
    expect(Object.keys(json).slice(0, 2)).toEqual(['$schema', 'version'])
    expect(json.$schema).toBe('https://qat.dev/schema/shake/v1.json')
    expect(validate(json)).toEqual([])
    expect(readManifest(json)).toEqual(json)
  })

  it('the shell read its remotes’ v1 qat.json: its core is trimmed to their uses', () => {
    if (servers.some((s) => !s)) return // (another process served them: not ours to assert)
    const core = JSON.parse(readFileSync(join(builds['federation-shell'][0], 'core.json'), 'utf8'))
    expect(core.note).toBeNull()
    expect(core.removed.length).toBeGreaterThan(0)
  })

  it('the dev form of qat.json (qatjs dev) is the same format', () => {
    const m = devManifest(join(examples, 'federation/payments'), { name: 'payments', framework: 'qat', exposes: { './routes': './src/routes.js' }, env: ['PUBLIC_API_URL'] }, { origin: 'http://localhost:5174', imports: {} })
    expect(validate(m)).toEqual([])
  })
})

describe('the CLI --json outputs', () => {
  const shop = join(examples, 'shop')
  const run = (...args: string[]) => {
    try {
      return qat(args)
    } catch (e: any) {
      return String(e.stdout) // (exit code 1: errors found, still JSON)
    }
  }
  it.each([
    ['check', ['check', shop, '--no-types', '--json']],
    ['unused', ['check', shop, '--unused', '--json']],
    ['explain', ['explain', join(shop, 'src/pages/checkout.qx'), '--json']],
    ['variables', ['env', shop, '--json']],
  ])('%s validates', (schema, args) => {
    const json = JSON.parse(run(...args))
    expect(json.$schema).toBe(`https://qat.dev/schema/${schema}/v1.json`)
    expect(validate(json)).toEqual([])
  }, 60_000)
})

describe('the readers take the unversioned form and the new one', () => {
  it("dist/server/entry.mjs: cache.json v1 ({ entries }) and v0 (the map itself) both serve the build's 'static' values", async () => {
    // a static page fills the 'static' load at build; a server route then reads it from cache.json
    const app = join(examples, 'shop/.out/schemas-cache')
    rmSync(app, { recursive: true, force: true })
    const files: Record<string, string> = {
      'package.json': JSON.stringify({ name: 'schemas-cache', private: true, type: 'module' }),
      'index.html': '<!doctype html><html><head><title>t</title></head><body><div id="app"></div><script type="module" src="/src/main.js"></script></body></html>',
      'src/main.js': "import { render } from '@qatjs/core'\nimport routes from './routes.js'\nrender(routes, document.getElementById('app'))\n",
      'src/routes.js': "import { page, router } from '@qatjs/router'\nexport default router({\n  '/': page('./pages/price.qx', { mode: 'static' }),\n  '/p/:id': page('./pages/price.qx', { mode: 'server' }),\n})\n",
      'src/pages/price.qx': "export default function Price() {\n  let price = load(() => Promise.resolve('fetched'), { key: ['price'], cache: 'static', stream: 'critical' })\n  return <p id=\"price\">{price.data}</p>\n}\n",
    }
    for (const [f, text] of Object.entries(files)) mkdirSync(join(app, f, '..'), { recursive: true }), writeFileSync(join(app, f), text)
    qat(['compress', app])
    const cacheFile = join(app, 'dist/server/cache.json')
    const v1 = JSON.parse(readFileSync(cacheFile, 'utf8'))
    expect(v1).toMatchObject({ $schema: 'https://qat.dev/schema/cache/v1.json', version: 1 })
    const [key] = Object.keys(v1.entries)
    expect(v1.entries[key].data).toBe('fetched')
    const serve = async (cache: unknown, n: number) => {
      writeFileSync(cacheFile, JSON.stringify(cache))
      const { handler } = await import(pathToFileURL(join(app, 'dist/server/entry.mjs')).href + '?n=' + n)
      return (await handler(new Request('http://localhost/p/1'))).text()
    }
    expect(await serve({ ...v1, entries: { [key]: { ...v1.entries[key], data: 'from cache.json v1' } } }, 1)).toContain('from cache.json v1')
    expect(await serve({ [key]: { ...v1.entries[key], data: 'from cache.json v0' } }, 2)).toContain('from cache.json v0')
    // routes.json: the server reads `modules` of both forms
    const routes = JSON.parse(readFileSync(join(app, 'dist/server/routes.json'), 'utf8'))
    expect(validate(routes)).toEqual([])
    const { $schema, version, ...v0 } = routes
    void $schema, void version
    writeFileSync(join(app, 'dist/server/routes.json'), JSON.stringify(v0))
    const { handler } = await import(pathToFileURL(join(app, 'dist/server/entry.mjs')).href + '?n=3')
    expect((await handler(new Request('http://localhost/p/2'))).status).toBe(200)
  }, 120_000)
})
