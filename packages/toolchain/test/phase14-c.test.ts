// What Phase 14 C's whole-app scenario (examples/everything) found in the toolchain, as tests:
// a field whose shape a build cannot read is no migration; a shell shares a package's module entries
// only (not a stylesheet, not one that does not exist); a remote not reachable keeps its elements'
// types; a vault in a federation shell is QX-VAULT-NO-CSP.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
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
    const pkg = join(root, 'node_modules/@qat/kit')
    mkdirSync(join(pkg, 'theme'), { recursive: true })
    writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: '@qat/kit', version: '1.0.0', exports: { './theme/tokens.css': './theme/tokens.css', './virtual': './virtual.js' } }))
    writeFileSync(join(pkg, 'theme/tokens.css'), ':root{}')
    writeFileSync(join(pkg, 'virtual.js'), 'export const v = 1')
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'app', dependencies: { '@qat/kit': '1.0.0' } }))
    const kit = sharedPackages(root, {}).find((p: any) => p.name === '@qat/kit')
    expect(Object.keys(kit!.entries)).toEqual(['@qat/kit/virtual'])
  })

  it("a remote that does not answer keeps its elements' types in remotes.d.ts", async () => {
    const root = tmp()
    writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'shell' }))
    writeFileSync(join(root, 'qat.federate.js'), "export default { name: 'shell', remotes: { ngorders: 'http://127.0.0.1:9/qat.json' } }\n")
    writeFileSync(join(root, 'remotes.d.ts'), `interface QatRemoteElements {\n  "ngorders-table": import('qat').RemoteElement<{ "rows": any[] }, { "select": any }>\n}\n`)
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
    writeFileSync(join(root, 'src/notes.js'), "import { store } from '@qat/store'\nexport const notes = store({ state: { items: [] }, persist: 'vault' })\n")
    writeFileSync(join(root, 'qat.federate.js'), "export default { name: 'shell', remotes: { payments: 'http://127.0.0.1:9/qat.json' } }\n")
    expect((await checkVaultPage(root)).map((d: any) => d.code)).toEqual(['QX-VAULT-NO-CSP'])
  })
})
