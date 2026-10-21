// Writing dist/ without starting over (incremental `qat compress`): a file whose bytes are already
// there is not rewritten, and what the build did not produce is removed at the end. A content-
// addressed file (its name carries its hash) with the same name and size is the same file.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'

const HASHED = /-[\w-]{8}\.(js|css)$/

/** the files of the build so far: written, or found unchanged (relative to dist, `/` separators) */
export function outputs(/** @type {string} */ outDir, { clean = false } = {}) {
  if (clean) rmSync(outDir, { recursive: true, force: true })
  const since = Date.now()
  /** @type {Set<string>} */ const kept = new Set()
  const rel = (/** @type {string} */ f) => relative(outDir, f).split(sep).join('/')
  return {
    since,
    kept,
    /** write `data` to `file` unless the same bytes are there */
    write(/** @type {string} */ file, /** @type {string | Uint8Array} */ data) {
      const buf = typeof data === 'string' ? Buffer.from(data) : Buffer.from(data)
      if (existsSync(file)) {
        const st = statSync(file)
        if (st.isFile() && st.size === buf.length && (HASHED.test(file) || readFileSync(file).equals(buf))) return kept.add(rel(file)), false
      }
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, buf)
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
      const walk = (/** @type {string} */ d) => {
        for (const e of readdirSync(d, { withFileTypes: true })) {
          const p = join(d, e.name)
          if (e.isDirectory()) {
            walk(p)
            if (!readdirSync(p).length) rmSync(p, { recursive: true, force: true })
          } else if (!kept.has(rel(p)) && statSync(p).mtimeMs < since) unlinkSync(p), n++
        }
      }
      walk(under)
      return n
    },
  }
}

/** Rolldown's output (chunks and emitted assets) into `dir` */
export function writeBundle(/** @type {ReturnType<typeof outputs>} */ out, /** @type {string} */ dir, /** @type {any[]} */ output) {
  let written = 0
  for (const o of output) if (out.write(join(dir, o.fileName), o.type === 'chunk' ? o.code : o.source)) written++
  return written
}
