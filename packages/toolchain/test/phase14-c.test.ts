// What Phase 14 C's whole-app scenario (examples/everything) found in the toolchain, as tests:
// a field whose shape a build cannot read is no migration; a shell shares a package's module entries
// only (not a stylesheet, not one that does not exist); a remote not reachable keeps its elements'
// types; a vault in a federation shell is QX-VAULT-NO-CSP.
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { add } from '../src/add.js'
import { compress } from '../src/compress.js'
import { migrationsNeeded } from '../src/versions.js'
import { sharedPackages, writeRemoteTypes } from '../src/federation.js'
import { checkVaultPage } from '../src/secrets.js'
import { vaultInShell } from '../../compiler/src/index'

let dir = ''
afterEach(() => dir && rmSync(dir, { recursive: true, force: true }))
const tmp = () => (dir = mkdtempSync(join(tmpdir(), 'qat-14c-')))

describe('Phase 14 C', () => {
  it('a shape the build cannot read (a field given a variable) is no evidence of a change', () => {
    const now = { 'src/notes.js#notes': { version: 1, persist: true, fields: { items: { shape: 'unknown' } }, migrate: [] } }
    const earlier = [{ id: 'b1', stores: { 'src/notes.js#notes': { version: 1, persist: true, fields: { items: { shape: 'array', start: [] } }, migrate: [] } } }]
    expect(migrationsNeeded(now, earlier)).toEqual([])
    // (two known shapes that differ still are)
    expect(migrationsNeeded({ 'a#s': { ...now['src/notes.js#notes'], fields: { items: { shape: 'string' } } } }, [{ id: 'b1', stores: { 'a#s': earlier[0].stores['src/notes.js#notes'] } }])).toHaveLength(1)
  })

  it("a shell shares a package's module entries only: not a stylesheet, not an entry that is not a file", () => {
    const root = tmp()
    const pkg = join(root, 'node_modules/@qatjs/kit')
    mkdirSync(join(pkg, 'theme'), { recursive: true })
    writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: '@qatjs/kit', version: '1.0.0', exports: { './theme/tokens.css': './theme/tokens.css', './virtual': './virtual.js' } }))
    writeFileSync(join(pkg, 'theme/tokens.css'), ':root{}')
    writeFileSync(join(pkg, 'virtual.js'), 'export const v = 1')
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'app', dependencies: { '@qatjs/kit': '1.0.0' } }))
    const kit = sharedPackages(root, {}).find((p: any) => p.name === '@qatjs/kit')
    expect(Object.keys(kit!.entries)).toEqual(['@qatjs/kit/virtual'])
  })

  it("a remote that does not answer keeps its elements' types in remotes.d.ts", async () => {
    const root = tmp()
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'shell' }))
    writeFileSync(join(root, 'qat.federate.js'), "export default { name: 'shell', remotes: { ngorders: 'http://127.0.0.1:9/qat.json' } }\n")
    writeFileSync(join(root, 'remotes.d.ts'), `interface QatRemoteElements {\n  "ngorders-table": import('@qatjs/core').RemoteElement<{ "rows": any[] }, { "select": any }>\n}\n`)
    await writeRemoteTypes(root)
    const text = readFileSync(join(root, 'remotes.d.ts'), 'utf8')
    expect(text).toContain('"ngorders-table"')
    expect(text).toContain('their elements as they were')
  })

  it('a vault store in a federation shell is QX-VAULT-NO-CSP: its remotes run in the page that opens the vault', async () => {
    expect(vaultInShell('export default {}', ['payments']).map((d) => [d.code, d.severity])).toEqual([['QX-VAULT-NO-CSP', 'error']])
    expect(vaultInShell('export default {}', [])).toEqual([])
    const root = tmp()
    mkdirSync(join(root, 'src'))
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'shell' }))
    writeFileSync(join(root, 'index.html'), '<!doctype html><html><head></head><body><script type="module" src="/src/main.js"></script></body></html>')
    writeFileSync(join(root, 'src/notes.js'), "import { store } from '@qatjs/store'\nexport const notes = store({ state: { items: [] }, persist: 'vault' })\n")
    writeFileSync(join(root, 'qat.federate.js'), "export default { name: 'shell', remotes: { payments: 'http://127.0.0.1:9/qat.json' } }\n")
    expect((await checkVaultPage(root)).map((d: any) => d.code)).toEqual(['QX-VAULT-NO-CSP'])
  })
})

describe('a live build with server-rendered routes', () => {
  const repo = join(import.meta.dirname, '../../..')
  const app = join(import.meta.dirname, '.out/phase14-c-live/ssr')
  const serverJs = () => readdirSync(join(app, 'dist/server'), { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && /\.m?js$/.test(f.name)).map((f) => readFileSync(join(f.parentPath, f.name), 'utf8')).join('\n')
  const make = (live: boolean) => {
    rmSync(app, { recursive: true, force: true })
    cpSync(join(repo, 'examples/ssr'), app, { recursive: true, filter: (s) => !/[\\/](dist|node_modules|test-results|playwright-report|\.out|\.qat[^\\/]*|e2e)$/.test(s) })
    // (links made absolute: as written, `../../../../packages/x` points nowhere from the copy, and
    // compress now stops on an import nothing resolves — the build had left them bare, 14 D)
    cpSync(join(repo, 'examples/ssr/node_modules'), join(app, 'node_modules'), { recursive: true, verbatimSymlinks: false, filter: (s) => !/[\\/]\.qat$/.test(s) })
    writeFileSync(join(app, 'src/pages/404.qx'), "export default function Missing() {\n  let open = state('10482')\n  return <main><h1>Not found · {open}</h1></main>\n}\n")
    if (live) writeFileSync(join(app, 'src/main.js'), "import '@qatjs/core/version/live'\n" + readFileSync(join(app, 'src/main.js'), 'utf8'))
  }

  // (14 C, examples/everything's orders: the server folded a state nothing writes into its text, the
  // live client kept it a hole, and the browser made the whole page again instead of claiming it)
  it("renders a state nothing writes as the client's template has it: a hole, not folded text", async () => {
    make(false)
    await compress({ root: app, cache: false, log: null })
    expect(serverJs()).toContain('Not found · 10482')
    make(true)
    await compress({ root: app, cache: false, log: null })
    expect(serverJs()).not.toContain('Not found · 10482')
  }, 240_000)

  // (14 C, the version test's fresh copy of examples/everything: a module's sheet emits its fonts
  // during the bundle, and nothing had made dist/assets yet — ENOENT)
  it('a fresh build emits a module sheet’s font: no dist/ before it', async () => {
    make(false)
    // (as an app imports the theme: the face in an @import'ed sheet, whose url()s are emitted)
    writeFileSync(join(app, 'src/fonts.css'), "@import './face.css';\n")
    writeFileSync(join(app, 'src/face.css'), "@font-face { font-family: T; src: url('./t.woff2') format('woff2'); }\n")
    writeFileSync(join(app, 'src/t.woff2'), 'not really a font')
    writeFileSync(join(app, 'src/main.js'), "import './fonts.css'\n" + readFileSync(join(app, 'src/main.js'), 'utf8'))
    rmSync(join(app, 'dist'), { recursive: true, force: true })
    await compress({ root: app, cache: false, log: null })
    expect(readdirSync(join(app, 'dist/assets')).some((f) => /^t-\w+\.woff2$/.test(f))).toBe(true)
  }, 240_000)

  // (14, admin's "Cancel order" buttons, made again on resume in Chrome: the server compiled without
  // the app's `secrets`, so the static-props plan made the Button's iconEnd static there — no range —
  // while the browser, through reveal(), made one, and it took the next branch's marker)
  it('an app with secrets: its server compiles the view through reveal(), as its client does', async () => {
    const admin = join(import.meta.dirname, '.out/phase14-c-secrets/admin')
    rmSync(admin, { recursive: true, force: true })
    cpSync(join(repo, 'examples/admin'), admin, { recursive: true, filter: (s) => !/[\\/](dist|node_modules|test-results|playwright-report|\.out|\.qat[^\\/]*|e2e|ui)$/.test(s) })
    // (links made absolute: as written, `../../../../packages/x` points nowhere from the copy, and
    // compress now stops on an import nothing resolves — the build had left them bare, 14 D)
    cpSync(join(repo, 'examples/admin/node_modules'), join(admin, 'node_modules'), { recursive: true, verbatimSymlinks: false, filter: (s) => !/[\\/]\.qat$/.test(s) })
    const names = JSON.parse(readFileSync(join(admin, 'package.json'), 'utf8')).scripts.ui.split(' ').filter((w: string) => /^[a-z]+$/.test(w) && w !== 'qatjs' && w !== 'add')
    await add(admin, names, { surface: 'qx', force: true, log: () => {} })
    await compress({ root: admin, cache: false, log: null })
    const server = readdirSync(join(admin, 'dist/server'), { recursive: true, withFileTypes: true }).filter((f) => f.isFile() && /\.mjs$/.test(f.name)).map((f) => readFileSync(join(f.parentPath, f.name), 'utf8')).join('\n')
    const button = server.slice(server.indexOf('function Button('), server.indexOf('function Button(') + 3000)
    expect(button).toContain('reveal(props.iconEnd)')
  }, 240_000)
})

