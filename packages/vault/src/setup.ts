// SPDX-License-Identifier: MIT
// `@qatjs/vault`'s paths that run once (Phase 13.2, D319), loaded when they do: making the vault,
// recovering it from its code, and wrapping its root under a new passkey or passphrase — the only
// times the root's entropy is in JavaScript's memory (it is zeroed after).
import { type Keys, K, ROUNDS, b64, derive, enter, ext, fail, hkdf, kek, pbkdf, rand, remote, seal, local, start, te, wrap, ask } from './index'

const G: any = globalThis

/** a new passkey with the PRF extension: its id and its key-encryption key */
async function made(name: string): Promise<[string, CryptoKey]> {
  const c = await G.navigator.credentials.create({
    publicKey: {
      rp: { name: G.document?.title || location.hostname },
      user: { id: rand(16), name, displayName: name },
      challenge: rand(32),
      pubKeyCredParams: [-7, -257].map((alg) => ({ type: 'public-key', alg })),
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
      extensions: ext,
    },
  })
  const r = c.getClientExtensionResults().prf
  if (r?.results?.first) return [b64(c.rawId), await kek(r.results.first)]
  if (!r?.enabled) throw fail('no-prf', 'this passkey cannot derive a key: use a passphrase')
  // (an authenticator that evaluates the PRF only on an assertion)
  return ask([b64(c.rawId)])
}

/** the wrapped root, here and (without the passphrase's: it stays on this device) on the server */
async function save(k: Keys): Promise<void> {
  const keys = (K.keys = { ...k, v: k.v + 1 })
  await local.put('keys', keys)
  const r = await remote('keys', { blob: JSON.stringify({ k: keys.k, c: keys.c }), version: keys.v, base: k.v })
  // (another device added a passkey meanwhile: both are kept)
  if (r?.moved) await save({ ...keys, k: { ...JSON.parse(r.moved.blob).k, ...keys.k }, v: r.moved.version })
}

/** the root's entropy wrapped under a new passkey, or under `passphrase` */
export async function enroll(e: Uint8Array, passphrase?: string, name = 'vault'): Promise<void> {
  const k = { ...K.keys!, k: { ...K.keys!.k } }
  if (passphrase != null) {
    const s = rand(16)
    k.p = { s: b64(s), i: ROUNDS, w: b64(await wrap(await pbkdf(passphrase, s, ROUNDS), e)) }
  } else {
    const [id, x] = await made(name)
    k.k[id] = b64(await wrap(x, e))
  }
  await save(k)
}

/** `vault.create`: a new root, wrapped; its recovery code */
export async function create(o: { passphrase?: string; name?: string; escrow?: { consent: true } }): Promise<string[]> {
  await start()
  // (a second vault here took the first one's place: its keys were written over, here and on the
  // server, and what they had sealed could not be opened again — not even with its recovery code)
  // Starting over, for someone who lost every key and the code, is the operator's: the user's
  // records deleted on the server (they are ciphertext nobody can open), the site's data cleared
  // on the device — then there is no vault, and one is made.
  if (K.keys) throw fail('exists', 'there is a vault here already: unlock it, or recover it with its code')
  const e = rand(16)
  const root = await hkdf(e)
  K.keys = { v: 0, k: {}, c: b64(await seal(await derive(root, 'check', ['encrypt']), te('qat-vault'), 'check')) }
  try {
    await enroll(e, o.passphrase, o.name)
    if (o.escrow?.consent === true) await (await import('./escrow')).deposit(e)
    const words = await (await import('./words')).toWords(e)
    await enter(root, o.passphrase != null)
    return words
  } catch (x) {
    // (not made — the passkey's prompt was dismissed: nothing was saved, and there is no vault)
    if (!(await local.get('keys'))) K.keys = null
    throw x
  } finally {
    e.fill(0)
  }
}

/** `vault.recover`: opened from the code (one that does not check throws first), then wrapped anew */
export async function recover(code: string | string[], o: { passkey?: boolean; passphrase?: string; name?: string }): Promise<void> {
  await start()
  if (!K.keys) throw fail('no-vault', 'there is no vault here yet')
  const e = await (await import('./words')).fromWords(code)
  try {
    await enter(await hkdf(e), o.passphrase != null)
    if (o.passkey || o.passphrase != null) await enroll(e, o.passphrase, o.name)
  } finally {
    e.fill(0)
  }
}
