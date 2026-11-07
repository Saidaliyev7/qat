// Signed manifests (Phase 7b): qat.json (`qatjs federate --sign <key>`) and proof.json
// (`qatjs compress --sign <key>`, §6.2.1) carry an ed25519 signature, so a shell or an auditor can
// tell the file a party published from one changed on the way.
//
//   { "$schema": "https://qat.dev/schema/qat/v1.json", "version": 1, …,
//     "signature": { "alg": "ed25519", "key": "<public key, base64url>", "value": "<base64url>" } }
//
// What is signed: the canonical JSON of the file without `signature` — keys sorted at every level,
// no whitespace — so pretty-printing or reordering keys does not break it, and any change of a value
// does. The key is a PEM file (PKCS#8 private, SPKI public), as `openssl genpkey -algorithm
// ed25519` writes it, or `keygen()` below. `key` in the signature names the signer; trust comes
// from the public key the verifier is given, never from the file itself.
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign as edSign, verify as edVerify } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'

/**
 * JSON with its object keys sorted at every level and no whitespace: what is signed.
 * @param {unknown} value
 * @returns {string}
 * @example canonical({ b: 1, a: [{ d: 2, c: 3 }] }) // '{"a":[{"c":3,"d":2}],"b":1}'
 */
export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map((v) => (v === undefined || typeof v === 'function' ? 'null' : canonical(v))).join(',')}]`
  if (value && typeof value === 'object') {
    if (typeof (/** @type {any} */ (value).toJSON) === 'function') return canonical(/** @type {any} */ (value).toJSON())
    const o = /** @type {Record<string, unknown>} */ (value)
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined && typeof o[k] !== 'function')
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonical(o[k])}`)
      .join(',')}}`
  }
  return JSON.stringify(value) ?? 'null'
}

/**
 * A new ed25519 key pair, PEM-encoded (`private` is PKCS#8, `public` SPKI).
 * @returns {{ private: string, public: string }}
 */
export function keygen() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519')
  return { private: /** @type {string} */ (privateKey.export({ type: 'pkcs8', format: 'pem' })), public: /** @type {string} */ (publicKey.export({ type: 'spki', format: 'pem' })) }
}

/** a key given as PEM text, a path to a PEM file, or a KeyObject */
const keyText = (/** @type {any} */ k) => (typeof k === 'string' && !k.includes('-----BEGIN') && existsSync(k) ? readFileSync(k, 'utf8') : k)

/** the raw 32-byte public key, base64url (what `signature.key` holds) */
const rawPublic = (/** @type {import('node:crypto').KeyObject} */ pub) => Buffer.from(/** @type {any} */ (pub.export({ format: 'jwk' })).x, 'base64url').toString('base64url')

/** a public KeyObject from PEM, a PEM file, a KeyObject, or a raw base64url key (`signature.key`) */
function publicKeyOf(/** @type {any} */ k) {
  const t = keyText(k)
  if (typeof t === 'string' && !t.includes('-----BEGIN')) return createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: t }, format: 'jwk' })
  if (typeof t === 'string' && t.includes('PRIVATE KEY')) return createPublicKey(createPrivateKey(t))
  return createPublicKey(t)
}

/**
 * Sign a manifest: the same object with `signature` (any previous one replaced).
 * @template {Record<string, any>} T
 * @param {T} json the parsed manifest
 * @param {string | import('node:crypto').KeyObject} privateKey PEM text, a path to a PEM file, or a KeyObject (ed25519)
 * @returns {T & { signature: { alg: 'ed25519', key: string, value: string } }}
 * @example sign(JSON.parse(readFileSync('dist/qat.json', 'utf8')), 'keys/qat.pem')
 */
export function sign(json, privateKey) {
  const key = createPrivateKey(/** @type {any} */ (keyText(privateKey)))
  if (key.asymmetricKeyType !== 'ed25519') throw new Error(`qat sign: an ed25519 key is needed, got ${key.asymmetricKeyType}`)
  const { signature: _, ...body } = json
  void _
  const value = edSign(null, Buffer.from(canonical(body)), key).toString('base64url')
  return /** @type {any} */ ({ ...body, signature: { alg: 'ed25519', key: rawPublic(createPublicKey(key)), value } })
}

/**
 * Verify a signed manifest. With `publicKey` (the key you trust: PEM, a PEM file, or the raw
 * base64url form) the signature must be by that key; without one, only that the file matches the
 * key it names (it was not changed since it was signed by *someone*).
 * @param {Record<string, any>} json the parsed manifest
 * @param {string | import('node:crypto').KeyObject} [publicKey]
 * @returns {{ valid: boolean, key: string | null, reason?: string }}
 * @example verify(JSON.parse(readFileSync('dist/qat.json', 'utf8')), 'keys/qat.pub.pem').valid // true
 */
export function verify(json, publicKey) {
  const s = json?.signature
  if (!s) return { valid: false, key: null, reason: 'not signed' }
  if (s.alg !== 'ed25519' || typeof s.key !== 'string' || typeof s.value !== 'string') return { valid: false, key: s.key ?? null, reason: `unknown signature (${s.alg})` }
  let trusted
  try {
    trusted = publicKey ? publicKeyOf(publicKey) : publicKeyOf(s.key)
  } catch (e) {
    return { valid: false, key: s.key, reason: `unreadable key: ${/** @type {Error} */ (e).message}` }
  }
  if (rawPublic(trusted) !== s.key) return { valid: false, key: s.key, reason: 'signed by another key' }
  const { signature: _, ...body } = json
  void _
  const ok = edVerify(null, Buffer.from(canonical(body)), trusted, Buffer.from(s.value, 'base64url'))
  return ok ? { valid: true, key: s.key } : { valid: false, key: s.key, reason: 'the signature does not match the content' }
}
