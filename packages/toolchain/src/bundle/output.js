// Writing dist/ without starting over (incremental `qatjs compress`): a file whose bytes are already
// there is not rewritten, and what the build did not produce is removed at the end. A content-
// addressed file (its name carries its hash) with the same name and size is the same file.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { dirname, join, relative, sep } from 'node:path'

const HASHED = /-[\w-]{8}\.(js|css)$/

/** the files of the build so far: written, or found unchanged (relative to dist, `/` separators) */
export function outputs(/** @type {string} */ outDir, { clean = false } = {}) {
  if (clean) rmSync(outDir, { recursive: true, force: true })
  const since = Date.now()
  /** @type {Set<string>} */ const kept = new Set()
  /** @type {Set<string>} folders made */ const dirs = new Set()
  /** @type {Set<string>} folders (paths in dist) a step keeps itself: prune leaves them alone */ const owned = new Set()
  // (a path under outDir: sliced, not path.relative, which a thousand files feel)
  const prefix = outDir.endsWith(sep) ? outDir : outDir + sep
  const rel = (/** @type {string} */ f) => (f.startsWith(prefix) ? (sep === '/' ? f.slice(prefix.length) : f.slice(prefix.length).split(sep).join('/')) : relative(outDir, f).split(sep).join('/'))
  /** is `data` at `file` already? (one stat; a content-addressed name with the same size is the same file) */
  const same = (/** @type {string} */ file, /** @type {string | Uint8Array} */ data) => {
    const st = statSync(file, { throwIfNoEntry: false })
    if (!st?.isFile()) return false
    const size = typeof data === 'string' ? Buffer.byteLength(data) : data.byteLength
    return st.size === size && (HASHED.test(file) || readFileSync(file).equals(Buffer.from(data)))
  }
  return {
    since,
    kept,
    root: outDir,
    rel,
    /** the same, without waiting (writes run in parallel) */
    async writeAsync(/** @type {string} */ file, /** @type {string | Uint8Array} */ data) {
      if (same(file, data)) return kept.add(rel(file)), false
      const d = dirname(file)
      if (!dirs.has(d)) mkdirSync(d, { recursive: true }), dirs.add(d)
      kept.add(rel(file))
      await writeFile(file, data)
      return true
    },
    /** `file` is this build's as it is (written by an earlier build, known to be unchanged) */
    keep(/** @type {string} */ file) {
      kept.add(rel(file))
    },
    /** a folder (its path in dist) whose files one step writes, keeps and removes itself (the graph's) */
    own(/** @type {string} */ path) {
      owned.add(path)
    },
    /** the same, by its path in dist (`/` separators) */
    keepPath(/** @type {string} */ path) {
      kept.add(path)
    },
    /** write `data` to `file` unless the same bytes are there */
    write(/** @type {string} */ file, /** @type {string | Uint8Array} */ data) {
      if (same(file, data)) return kept.add(rel(file)), false
      const d = dirname(file)
      if (!dirs.has(d)) mkdirSync(d, { recursive: true }), dirs.add(d)
      writeFileSync(file, data)
      kept.add(rel(file))
      return true
    },
    /**
     * Remove what this build did not produce: files not written or kept by it and older than its
     * start (other steps write with plain fs calls, so their files are newer). `under` limits it
     * to one folder (assets/, before the integrity map reads it).
     */
    prune(/** @type {string} */ under = outDir) {
      if (!existsSync(under)) return 0
      let n = 0
      const walk = (/** @type {string} */ d, /** @type {string} */ at) => {
        for (const e of readdirSync(d, { withFileTypes: true })) {
          const p = join(d, e.name)
          if (e.isDirectory()) {
            if (owned.has(at + e.name)) continue
            walk(p, at + e.name + '/')
            if (!readdirSync(p).length) rmSync(p, { recursive: true, force: true })
          } else if (!kept.has(at + e.name) && statSync(p).mtimeMs < since) unlinkSync(p), n++
        }
      }
      walk(under, under === outDir ? '' : rel(under) + '/')
      return n
    },
  }
}

/**
 * Rolldown's output (chunks and emitted assets) into `dir`, the writes in parallel; each file's
 * sha256 is kept for proof.json (`digests`, by path in dist). `known`: digests remembered across
 * builds, for content-addressed files (by name, size and tail: the tail holds a source map's
 * comment, which the name's hash leaves out)
 */
export async function writeBundle(/** @type {ReturnType<typeof outputs>} */ out, /** @type {string} */ dir, /** @type {any[]} */ output, /** @type {Map<string, string>} */ digests = new Map(), /** @type {{ get(k: string): any, set(k: string, v: any): any } | undefined} */ known = undefined) {
  const pending = []
  for (const o of output) {
    const data = o.type === 'chunk' ? o.code : o.source
    const file = join(dir, o.fileName)
    const path = out.rel(file)
    const memo = known && typeof data === 'string' && HASHED.test(path) ? `digest:${path}:${Buffer.byteLength(data)}:${data.slice(-120)}` : null
    let d = memo ? known?.get(memo) : undefined
    if (!d) {
      d = 'sha256-' + createHash('sha256').update(data).digest('base64')
      if (memo) known?.set(memo, d)
    }
    digests.set(path, d)
    pending.push(out.writeAsync(file, data))
  }
  return (await Promise.all(pending)).filter(Boolean).length
}
