// dist/proof.json (additions §6.2.1, "Deterministic, provable output"): the source commit, the
// toolchain version, the lockfile's hash and every output file's hash, signed with
// `qatjs compress --sign <key>` (sign.js: ed25519 over the canonical JSON). `verifyProof(dist)`
// checks that every file is what the proof says and nothing was added; `qatjs verify dist/proof.json`
// runs it.
//
// proof.json v1 ($schema https://qat.dev/schema/proof/v1.json):
//   { $schema, version: 1,
//     commit: "<git HEAD>" | null,                                  (no "dirty": a working tree
//                                                                  changes while a build runs, a
//                                                                  proof must not)
//     toolchain: { name: "@qatjs/toolchain", version, compiler },
//     lockfile: { file: "pnpm-lock.yaml", sha256 } | null,
//     files: { "<path in dist>": "sha256-<base64>" },             (every file but proof.json, sorted)
//     signature?: { alg: "ed25519", key, value } }
// It holds nothing that depends on the machine or the time, so two builds of one commit write the
// same proof.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { createRequire } from 'node:module'
import { stamp } from '@qatjs/schemas'
import { VERSION } from '../version.js'
import { sign, verify } from '../sign.js'

const LOCKFILES = ['pnpm-lock.yaml', 'package-lock.json', 'yarn.lock', 'bun.lock', 'bun.lockb']
const digest = (/** @type {Buffer} */ b) => 'sha256-' + createHash('sha256').update(b).digest('base64')

/**
 * every file under dir (relative, `/`), sorted, but proof.json at the top; `owned`: a folder whose
 * files are known (the graph's: listed by the step that wrote them, not read again)
 */
function listFiles(/** @type {string} */ dir, /** @type {{ dir: string, files: string[] } | undefined} */ owned = undefined) {
  /** @type {string[]} */ const out = owned ? [...owned.files] : []
  // (`at`: the folder's path in dir, built as it walks: no path.relative per file)
  const walk = (/** @type {string} */ d, /** @type {string} */ at) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory() && owned && at + e.name === owned.dir) continue
      if (e.isDirectory()) walk(join(d, e.name), at + e.name + '/')
      else out.push(at + e.name)
    }
  }
  walk(dir, '')
  return out.filter((f) => f !== 'proof.json').sort()
}

/** the nearest lockfile above root (a workspace's is at its top) */
function lockfile(/** @type {string} */ root) {
  for (let d = root; ; d = dirname(d)) {
    for (const f of LOCKFILES) if (existsSync(join(d, f))) return { file: f, sha256: createHash('sha256').update(readFileSync(join(d, f))).digest('hex') }
    if (dirname(d) === d) return null
  }
}

/**
 * HEAD's commit read from the repository's files (.git, a worktree's gitdir, loose refs,
 * packed-refs): what `git rev-parse HEAD` prints, without starting a process (about 20 ms of a
 * one-file build). Anything it does not know (GIT_DIR, reftable, a ref it cannot find) is left to git.
 * @returns {string | null | undefined} undefined: ask git
 */
function headOf(/** @type {string} */ root) {
  if (process.env.GIT_DIR || process.env.GIT_WORK_TREE || process.env.GIT_COMMON_DIR) return undefined
  try {
    let d = root
    while (!existsSync(join(d, '.git'))) {
      if (dirname(d) === d) return undefined
      d = dirname(d)
    }
    const dot = join(d, '.git')
    let gitdir = dot
    if (!statSync(dot).isDirectory()) {
      const m = /^gitdir: (.+)$/m.exec(readFileSync(dot, 'utf8'))
      if (!m) return undefined
      gitdir = resolve(d, m[1].trim())
    }
    const common = existsSync(join(gitdir, 'commondir')) ? resolve(gitdir, readFileSync(join(gitdir, 'commondir'), 'utf8').trim()) : gitdir
    if (existsSync(join(common, 'reftable'))) return undefined
    const SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/
    let head = readFileSync(join(gitdir, 'HEAD'), 'utf8').trim()
    for (let hops = 0; hops < 5; hops++) {
      if (SHA.test(head)) return head
      const ref = /^ref: (refs\/\S+)$/.exec(head)?.[1]
      if (!ref) return undefined
      const loose = [join(gitdir, ref), join(common, ref)].find((f) => existsSync(f))
      if (loose) {
        head = readFileSync(loose, 'utf8').trim()
        continue
      }
      const packed = existsSync(join(common, 'packed-refs')) ? readFileSync(join(common, 'packed-refs'), 'utf8') : ''
      for (const line of packed.split('\n')) if (line.endsWith(' ' + ref) && SHA.test(line.slice(0, line.indexOf(' ')))) return line.slice(0, line.indexOf(' '))
      return undefined
    }
  } catch {}
  return undefined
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
 * @param {{ root: string, sign?: string | null, known?: { get(k: string): any, set(k: string, v: any): any }, digests?: Map<string, string>, owned?: { dir: string, files: string[] } }} o
 *   `known`: digests of content-addressed files from earlier builds, by name; `digests`: of the
 *   files this build wrote, by path; `owned`: a folder whose files are listed, not read
 */
export function makeProof(outDir, { root, sign: key = null, known, digests, owned }) {
  /** @type {Record<string, string>} */ const files = {}
  for (const f of listFiles(outDir, owned)) {
    const d = digests?.get(f)
    if (d) {
      files[f] = d
      continue
    }
    // (a file whose name carries its content's hash: its digest is remembered by name — and size:
    // a chunk's name leaves its source map's comment out, so one name can be two contents, D346)
    const named = known && /-[\w-]{8}\.(js|css)$/.test(f) ? `sha:${f}:${statSync(join(outDir, f)).size}` : null
    files[f] = (named && known?.get(named)) || digest(readFileSync(join(outDir, f)))
    if (named) known?.set(named, files[f])
  }
  const head = headOf(root)
  const commit = head === undefined ? git(root, ['rev-parse', 'HEAD']) : head
  let compiler = null
  try {
    const main = createRequire(import.meta.url).resolve('@qatjs/compiler')
    compiler = JSON.parse(readFileSync(join(dirname(main), '..', 'package.json'), 'utf8')).version
  } catch {}
  const body = stamp('proof', {
    commit,
    toolchain: { name: '@qatjs/toolchain', version: VERSION, compiler },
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
