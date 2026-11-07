// SPDX-License-Identifier: MIT
/**
 * `@qatjs/vault/escrow` (Phase 13.2, D319): opt-in, with the user's explicit consent
 * (`vault.create({ escrow: { consent: true } })`). Two of three open the vault: this device, the
 * recovery code, the app's operator. The recovery code alone already holds the root; escrow adds
 * the pair that does not: this device and the operator, for a user who lost both the passkey and
 * the code. The root is sealed under the device's share, then under the operator's
 * (AES-256-GCM twice, WebCrypto): either share alone opens nothing.
 *   - the device's share: a non-extractable key in this device's IndexedDB;
 *   - the operator's share: 32 random bytes given to the app's server (`@qatjs/server/vault`), which
 *     hands them back only when its `release` says so — after the operator's own check of who asks.
 * @example await release({ passkey: true }) // the operator released its share: open, and wrap the vault under a new passkey
 */
import { b64, bytes, enter, hkdf, local, open, remote, seal, vault } from './index'
import { enroll } from './setup'

const S = () => crypto.subtle
const opKey = (share: Uint8Array) => S().importKey('raw', share as BufferSource, 'AES-GCM', false, ['encrypt', 'decrypt'])

/** @internal made with the vault: the device's share kept here, the operator's sent to the server */
export async function deposit(entropy: Uint8Array): Promise<void> {
  const d = await S().generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
  const share = crypto.getRandomValues(new Uint8Array(32))
  const w = b64(await seal(await opKey(share), await seal(d, entropy, 'escrow:device'), 'escrow:operator'))
  await local.put('escrow', { d, w })
  const r = await remote('escrow', { blob: JSON.stringify({ share: b64(share), w }), version: 1, base: 0 })
  share.fill(0)
  if (!r || r.moved) throw Object.assign(new Error('qat vault: the operator did not take its escrow share'), { code: 'no-vault' })
}

/**
 * Open the vault with this device's share and the operator's, once the operator has released it;
 * then wrap it under a new passkey (`passkey: true`) or passphrase. Throws when either is missing.
 */
export async function release(options: { passkey?: boolean; passphrase?: string; name?: string } = {}): Promise<void> {
  await vault.ready()
  const mine = await local.get('escrow')
  const theirs = mine && (await remote('escrow'))
  if (!theirs?.blob) throw Object.assign(new Error('qat vault: no escrow share to open it with'), { code: 'wrong-key' })
  const { share, w } = JSON.parse(theirs.blob)
  const e = await open(mine.d, await open(await opKey(bytes(share)), bytes(w), 'escrow:operator'), 'escrow:device')
  try {
    await enter(await hkdf(e))
    if (options.passkey || options.passphrase != null) await enroll(e, options.passphrase, options.name)
  } finally {
    e.fill(0)
  }
}
