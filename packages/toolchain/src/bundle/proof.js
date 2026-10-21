// dist/proof.json (additions §6.2.1, "Deterministic, provable output"): the source commit, the
// toolchain version, the lockfile's hash and every output file's hash, signed with
// `qat compress --sign <key>` (sign.js: ed25519 over the canonical JSON). `verifyProof(dist)`
// checks that every file is what the proof says and nothing was added; `qat verify dist/proof.json`
// runs it.
//
// proof.json v1 ($schema https://qat.dev/schema/proof/v1.json):
//   { $schema, version: 1,
//     commit: "<git HEAD>" | null,                                  (no "dirty": a working tree
//                                                                  changes while a build runs, a
//                                                                  proof must not)
//     toolchain: { name: "@qat/toolchain", version, compiler },
//     lockfile: { file: "pnpm-lock.yaml", sha256 } | null,
//     files: { "<path in dist>": "sha256-<base64>" },             (every file but proof.json, sorted)
//     signature?: { alg: "ed25519", key, value } }
// It holds nothing that depends on the machine or the time, so two builds of one commit write the
// same proof.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { basename, dirname, join, relative, sep } from 'node:path'
import { createRequire } from 'node:module'
import { stamp } from '@qat/schemas'
import { VERSION } from '../version.js'
import { sign, verify } from '../sign.js'

const LOCKFILES = ['pnpm-lock.yaml', 'package-lock.json', 'yarn.lock', 'bun.lock', 'bun.lockb']
const digest = (/** @type {Buffer} */ b) => 'sha256-' + createHash('sha256').update(b).digest('base64')

/** every file under dir (relative, `/`), sorted, but proof.json at the top */
function listFiles(/** @type {string} */ dir) {
  /** @type {string[]} */ const out = []
  const walk = (/** @type {string} */ d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name)
      if (e.isDirectory()) walk(p)
      else out.push(relative(dir, p).split(sep).join('/'))
    }
  }
  walk(dir)
  return out.filter((f) => f !== 'proof.json').sort()
}

/** the nearest lockfile above root (a workspace's is at its top) */
function lockfile(/** @type {string} */ root) {
  for (let d = root; ; d = dirname(d)) {
    for (const f of LOCKFILES) if (existsSync(join(d, f))) return { file: f, sha256: createHash('sha256').update(readFileSync(join(d, f))).digest('hex') }
    if (dirname(d) === d) return null
  }
}

function git(/** @type {string} */ root, /** @type {string[]} */ args) {
  try {
    return execFileSync('git', ['-C', root, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim()
  } catch {
    return null
  }
}

/**
 * The proof of `outDir` (written by compress as its last file).
 * @param {string} outDir
 * @param {{ root: string, sign?: string | null, known?: { get(k: string): any, set(k: string, v: any): any }, digests?: Map<string, string> }} o
 *   `known`: digests of content-addressed files from earlier builds, by name; `digests`: of the
 *   files this build wrote, by path
 */
export function makeProof(outDir, { root, sign: key = null, known, digests }) {
  /** @type {Record<string, string>} */ const files = {}
  for (const f of listFiles(outDir)) {
    const d = digests?.get(f)
    if (d) {
      files[f] = d
      continue
    }
    // (a file whose name carries its content's hash: its digest is remembered by name)
    const named = known && /-[\w-]{8}\.(js|css)$/.test(f) ? 'sha:' + f : null
    files[f] = (named && known?.get(named)) || digest(readFileSync(join(outDir, f)))
    if (named) known?.set(named, files[f])
  }
  const commit = git(root, ['rev-parse', 'HEAD'])
  let compiler = null
  try {
    const main = createRequire(import.meta.url).resolve('@qat/compiler')
    compiler = JSON.parse(readFileSync(join(dirname(main), '..', 'package.json'), 'utf8')).version
  } catch {}
  const body = stamp('proof', {
    commit,
    toolchain: { name: '@qat/toolchain', version: VERSION, compiler },
    lockfile: lockfile(root),
    files,
  })
  return key ? sign(body, key) : body
}

/**
 * Does `dir` hold exactly what its proof.json says (and, with a key, signed by that key)?
 * @param {string} dir the build (dist/), or the proof.json in it
 * @param {{ key?: string }} [options] the public key to trust (PEM, a PEM file, or raw base64url)
 * @returns {{ valid: boolean, problems: string[], signed: string | null }}
 * @example verifyProof('dist', { key: 'keys/release.pub.pem' }).valid
 */
export function verifyProof(dir, { key } = {}) {
  const file = basename(dir) === 'proof.json' ? dir : join(dir, 'proof.json')
  const root = dirname(file)
  /** @type {string[]} */ const problems = []
  let proof
  try {
    proof = JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    return { valid: false, problems: [`${file}: ${/** @type {Error} */ (e).message}`], signed: null }
  }
  const listed = proof.files ?? {}
  const present = listFiles(root)
  for (const f of present) {
    if (!(f in listed)) problems.push(`${f}: not in the proof (added after the build)`)
    else if (digest(readFileSync(join(root, f))) !== listed[f]) problems.push(`${f}: changed since the build`)
  }
  for (const f of Object.keys(listed)) if (!present.includes(f)) problems.push(`${f}: missing`)
  let signed = null
  if (proof.signature || key) {
    const r = verify(proof, key)
    if (!r.valid) problems.push(`signature: ${r.reason}`)
    else signed = r.key
  }
  return { valid: !problems.length, problems, signed }
}
