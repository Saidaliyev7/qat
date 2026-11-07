// Signed manifests (Phase 7b): sign/verify (ed25519, node:crypto) over the canonical JSON, and the
// CLI: `qatjs federate --sign key.pem`, `qatjs verify file.json [--key public.pem]`.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { canonical, keygen, sign, verify } from '../src/sign.js'
import { readManifest } from '@qatjs/schemas'

const out = join(import.meta.dirname, '.out/sign')
const bin = join(import.meta.dirname, '../bin/qatjs.js')
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
const keys = keygen()
const other = keygen()
writeFileSync(join(out, 'key.pem'), keys.private)
writeFileSync(join(out, 'public.pem'), keys.public)
writeFileSync(join(out, 'other.pem'), other.public)
const manifest = { $schema: 'https://qat.dev/schema/qat/v1.json', version: 1, name: 'payments', framework: 'qat', exposes: { './routes': 'assets/routes-1.js' }, shared: {} }

const run = (...args: string[]) => {
  try {
    return { code: 0, out: execFileSync(process.execPath, [bin, ...args], { encoding: 'utf8', stdio: 'pipe' }) }
  } catch (e: any) {
    return { code: e.status as number, out: String(e.stdout) + String(e.stderr) }
  }
}

describe('sign() / verify()', () => {
  it('canonical JSON: keys sorted at every level, no whitespace, undefined dropped as JSON does', () => {
    expect(canonical({ b: 1, a: [{ d: 2, c: 3 }, undefined], u: undefined, s: 'x' })).toBe('{"a":[{"c":3,"d":2},null],"b":1,"s":"x"}')
  })

  it('a signed manifest verifies with its key, after pretty-printing and reordering, and stays valid', () => {
    const signed = sign(manifest, keys.private)
    expect(signed.signature).toMatchObject({ alg: 'ed25519', key: expect.stringMatching(/^[\w-]{43}$/), value: expect.stringMatching(/^[\w-]{86}$/) })
    expect(verify(signed, keys.public)).toEqual({ valid: true, key: signed.signature.key })
    const reordered = Object.fromEntries(Object.entries(JSON.parse(JSON.stringify(signed, null, 2))).reverse())
    expect(verify(reordered, join(out, 'public.pem')).valid).toBe(true)
    expect(verify(signed, signed.signature.key).valid).toBe(true) // (the raw base64url form)
    expect(readManifest(signed)).toEqual(signed)
  })

  it('a changed value, another key, a missing or foreign signature: not valid, with the reason', () => {
    const signed = sign(manifest, join(out, 'key.pem'))
    expect(verify({ ...signed, exposes: { './routes': 'assets/evil.js' } }, keys.public)).toMatchObject({ valid: false, reason: 'the signature does not match the content' })
    expect(verify(signed, other.public)).toMatchObject({ valid: false, reason: 'signed by another key' })
    expect(verify(manifest, keys.public)).toEqual({ valid: false, key: null, reason: 'not signed' })
    expect(verify({ ...signed, signature: { ...signed.signature, alg: 'rsa' } })).toMatchObject({ valid: false, reason: 'unknown signature (rsa)' })
    // without a trusted key: only that the file matches the key it names
    expect(verify(signed).valid).toBe(true)
    // re-signing replaces the signature
    expect(sign(signed, other.private).signature.key).not.toBe(signed.signature.key)
  })

  it('only ed25519 keys sign', async () => {
    const { generateKeyPairSync } = await import('node:crypto')
    const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }) as string
    expect(() => sign(manifest, rsa)).toThrow(/an ed25519 key is needed, got rsa/)
  })
})

describe('qatjs verify', () => {
  it('a file Qat wrote: its schema and version; a signed one: its signature by --key', () => {
    writeFileSync(join(out, 'qat.json'), JSON.stringify(sign(manifest, keys.private), null, 2))
    const ok = run('verify', join(out, 'qat.json'), '--key', join(out, 'public.pem'))
    expect(ok.code).toBe(0)
    expect(ok.out).toMatch(/qat\.json: qat v1, valid\n.*qat\.json: signed by [\w-]{43} \(the key given\)/)
    expect(run('verify', join(out, 'qat.json'), '--key', join(out, 'other.pem'))).toMatchObject({ code: 1, out: expect.stringContaining('signature: signed by another key') })
  })

  it('an unversioned (v0) file is read as v0; an invalid one fails', () => {
    writeFileSync(join(out, 'csp.json'), JSON.stringify({ policy: "default-src 'self'", directives: {}, inline: [], nonce: { placeholder: 'N', policy: '' } }))
    expect(run('verify', join(out, 'csp.json'))).toMatchObject({ code: 0, out: expect.stringContaining('csp v0, valid') })
    writeFileSync(join(out, 'bad.json'), JSON.stringify({ $schema: 'https://qat.dev/schema/audit/v1.json', version: 1, packages: [{}] }))
    expect(run('verify', join(out, 'bad.json'))).toMatchObject({ code: 1, out: expect.stringContaining('audit v1: not valid') })
  })

  it('qatjs federate --sign signs dist/qat.json; qatjs verify accepts it', () => {
    const app = join(out, 'remote')
    mkdirSync(join(app, 'src'), { recursive: true })
    writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'remote', private: true, type: 'module' }))
    writeFileSync(join(app, 'qat.federate.js'), "export default { name: 'remote', exposes: { './hello': './src/hello.js' } }\n")
    writeFileSync(join(app, 'src/hello.js'), 'export const hello = () => "hi"\n')
    const r = run('federate', app, '--sign', join(out, 'key.pem'))
    expect(r.code).toBe(0)
    expect(r.out).toMatch(/qat\.json → .*\(signed by [\w-]{43}\)/)
    const m = JSON.parse(readFileSync(join(app, 'dist/qat.json'), 'utf8'))
    expect(Object.keys(m).slice(0, 2)).toEqual(['$schema', 'version'])
    expect(verify(m, keys.public).valid).toBe(true)
    expect(run('verify', join(app, 'dist/qat.json'), '--key', join(out, 'public.pem')).code).toBe(0)
  }, 60_000)
})
