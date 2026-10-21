// Module-level content addressing (additions §6.2.1): chunks import each other by stable names
// (`./c12.js`), and the page's import map maps each stable URL to the file named by the content
// hash of that chunk (`/assets/c12.js` → `/assets/c12-Ab3dE9xY.js`). A chunk's bytes therefore
// do not contain the hashes of the chunks it imports, and a change to one module re-addresses only
// the chunk that holds it: its importers keep their bytes, their hashes and the browser's cache.
//
// Dynamic imports preload their target's whole set: `import("./p1.js")` becomes
// `__qatP([0,3],()=>import("./p1.js"))` (indices into the chunk's table of file names), which adds
// a `<link rel=modulepreload>`
// for each file not loaded yet (resolved through the import map, so the link names the hashed file
// and the import map's integrity covers it). Without it the browser would learn a page's
// components only after parsing the page, one level at a time.
import { createHash } from 'node:crypto'

/**
 * The preload helper with the chunk's table of files, appended once to a chunk with dynamic
 * imports: a function declaration, hoisted, so it works while the chunk itself still evaluates.
 * Each link carries the file's integrity from the import map: a preload fetched without it is not
 * reused by an import that has one (the browser would fetch the file twice).
 */
export const preloader = (/** @type {string[]} */ table) =>
  `function __qatP(d,f){const t=${JSON.stringify(table)},s=self.__qatL??=new Set,g=self.__qatI??=Object.fromEntries(Object.entries(JSON.parse(document.querySelector("script[type=importmap]")?.textContent||"{}").integrity||{}).map(([k,v])=>[new URL(k,document.baseURI).href,v]));for(const i of d){const h=import.meta.resolve(t[i]);s.has(h)||(s.add(h),document.head.append(Object.assign(document.createElement("link"),{rel:"modulepreload",href:h,integrity:g[h]||""})))}return f()}`

/**
 * Rolldown's output items as plain objects (its own have getters only), so they can be rewritten
 * @returns {any[]}
 */
export function plain(/** @type {any[]} */ output) {
  return output.map((o) =>
    o.type === 'chunk'
      ? { type: 'chunk', fileName: o.fileName, name: o.name, code: o.code, imports: [...o.imports], dynamicImports: [...o.dynamicImports], moduleIds: [...o.moduleIds], modules: o.modules, facadeModuleId: o.facadeModuleId, isEntry: o.isEntry, isDynamicEntry: o.isDynamicEntry, exports: o.exports, sourcemapFileName: o.sourcemapFileName ?? null }
      : { type: 'asset', fileName: o.fileName, name: o.name, names: o.names, originalFileName: o.originalFileName, source: o.source },
  )
}

const DYNAMIC = /\bimport\((["'`])\.\/([^"'`$\\]+?\.js)\1\)/g
const hash8 = (/** @type {string | Uint8Array} */ s) => createHash('sha256').update(s).digest('base64url').slice(0, 8)

/**
 * Rewrite Rolldown's output in place: dynamic imports preload their sets, then every chunk gets
 * its content-hashed file name. Returns the import map's `imports` (stable URL → hashed URL).
 * @param {any[]} output Rolldown's `generate()` output, written with `[name].js` file names
 * @param {{ base?: string }} [options] the URL prefix of the files (`/assets/`)
 */
export function address(output, { base = '/assets/' } = {}) {
  const chunks = output.filter((o) => o.type === 'chunk')
  const byName = new Map(chunks.map((c) => [c.fileName, c]))
  /** @type {Map<string, Set<string>>} */ const closures = new Map()
  const closure = (/** @type {string} */ f) => {
    let s = closures.get(f)
    if (s) return s
    s = new Set()
    const stack = [f]
    while (stack.length) {
      const x = /** @type {string} */ (stack.pop())
      if (s.has(x)) continue
      s.add(x)
      for (const i of byName.get(x)?.imports ?? []) stack.push(i)
    }
    closures.set(f, s)
    return s
  }
  const maps = new Map(output.filter((o) => o.type === 'asset' && o.fileName.endsWith('.js.map')).map((o) => [o.fileName.slice(0, -4), o]))

  // 1. dynamic imports preload what they will need (names are still the stable ones)
  for (const c of chunks) {
    if (!c.dynamicImports.length) continue
    const loaded = closure(c.fileName)
    /** @type {[number, number][]} insertions: [offset in the old code, length added] */
    const edits = []
    let added = 0
    /** @type {Map<string, number>} */ const table = new Map()
    const old = c.code
    const code = old.replace(DYNAMIC, (/** @type {string} */ m, /** @type {string} */ q, /** @type {string} */ file, /** @type {number} */ at) => {
      if (!byName.has(file)) return m
      const set = [...closure(file)].filter((f) => !loaded.has(f)).sort((a, b) => (a === file ? -1 : b === file ? 1 : a < b ? -1 : 1))
      const ix = set.map((f) => table.get(f) ?? (table.set(f, table.size), table.size - 1))
      const before = `__qatP([${ix.join(',')}],()=>`
      edits.push([at, before.length], [at + m.length, 1])
      added++
      return before + m + ')'
    })
    if (!added) continue
    const tail = /\n?\/\/# sourceMappingURL=[^\n]*\n?$/.exec(code)
    const helper = preloader([...table.keys()].map((f) => './' + f))
    c.code = tail ? code.slice(0, tail.index) + '\n' + helper + code.slice(tail.index) : code + '\n' + helper + '\n'
    const map = maps.get(c.fileName)
    if (map) map.source = shiftMap(String(map.source), edits, old)
  }

  // 2. each chunk named by the hash of its bytes; the import map points stable names at them
  /** @type {Record<string, string>} */ const imports = {}
  /** @type {Map<string, string>} */ const renamed = new Map()
  for (const c of chunks) {
    const stable = c.fileName
    const hashed = stable.replace(/\.js$/, '') + '-' + hash8(c.code.replace(/\/\/# sourceMappingURL=[^\n]*\n?$/, '')) + '.js'
    renamed.set(stable, hashed)
    imports[base + stable] = base + hashed
  }
  for (const c of chunks) {
    const map = maps.get(c.fileName)
    c.fileName = /** @type {string} */ (renamed.get(c.fileName))
    c.imports = c.imports.map((/** @type {string} */ i) => renamed.get(i) ?? i)
    c.dynamicImports = c.dynamicImports.map((/** @type {string} */ i) => renamed.get(i) ?? i)
    if (map) {
      const name = c.fileName + '.map'
      c.code = c.code.replace(/(\/\/# sourceMappingURL=)[^\n]*/, (/** @type {string} */ _, /** @type {string} */ p) => p + name.split('/').pop())
      map.fileName = name
      try {
        const json = JSON.parse(String(map.source))
        json.file = c.fileName.split('/').pop()
        map.source = JSON.stringify(json)
      } catch {}
      if ('sourcemapFileName' in c) c.sourcemapFileName = name
    }
  }
  return { imports, renamed }
}

// ---------------------------------------------------------------- source maps

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
/** @returns {number[][][]} lines of segments, absolute values: [genCol, src, srcLine, srcCol, name?] */
function decode(/** @type {string} */ mappings) {
  const lines = []
  let src = 0
  let sl = 0
  let sc = 0
  let nm = 0
  for (const line of mappings.split(';')) {
    const segs = []
    let gc = 0
    for (const seg of line.split(',')) {
      if (!seg) continue
      const v = []
      for (let i = 0, n = 0, shift = 0; i < seg.length; i++) {
        const d = B64.indexOf(seg[i])
        n += (d & 31) << shift
        if (d & 32) shift += 5
        else v.push(n & 1 ? -(n >>> 1) : n >>> 1), (n = 0), (shift = 0)
      }
      gc += v[0]
      const s = [gc]
      if (v.length >= 4) (src += v[1]), (sl += v[2]), (sc += v[3]), s.push(src, sl, sc)
      if (v.length >= 5) (nm += v[4]), s.push(nm)
      segs.push(s)
    }
    lines.push(segs)
  }
  return lines
}
function vlq(/** @type {number} */ n) {
  let v = n < 0 ? (-n << 1) | 1 : n << 1
  let out = ''
  do {
    let d = v & 31
    v >>>= 5
    if (v) d |= 32
    out += B64[d]
  } while (v)
  return out
}
function encode(/** @type {number[][][]} */ lines) {
  let src = 0
  let sl = 0
  let sc = 0
  let nm = 0
  return lines
    .map((segs) => {
      let gc = 0
      return segs
        .map((s) => {
          let out = vlq(s[0] - gc)
          gc = s[0]
          if (s.length >= 4) (out += vlq(s[1] - src) + vlq(s[2] - sl) + vlq(s[3] - sc)), (src = s[1]), (sl = s[2]), (sc = s[3])
          if (s.length >= 5) (out += vlq(s[4] - nm)), (nm = s[4])
          return out
        })
        .join(',')
    })
    .join(';')
}

/** a map after text was inserted at offsets of the old code: generated columns after each insertion move right */
function shiftMap(/** @type {string} */ source, /** @type {[number, number][]} */ edits, /** @type {string} */ before) {
  try {
    const json = JSON.parse(source)
    const lines = decode(json.mappings)
    const starts = [0]
    for (let i = 0; i < before.length; i++) if (before.charCodeAt(i) === 10) starts.push(i + 1)
    const pos = (/** @type {number} */ off) => {
      let lo = 0
      let hi = starts.length - 1
      while (lo < hi) {
        const m = (lo + hi + 1) >> 1
        starts[m] <= off ? (lo = m) : (hi = m - 1)
      }
      return [lo, off - starts[lo]]
    }
    // (per line: [column, added] in the old code, applied from the right)
    for (const [at, n] of [...edits].sort((a, b) => b[0] - a[0])) {
      const [line, col] = pos(at)
      for (const s of lines[line] ?? []) if (s[0] >= col) s[0] += n
    }
    json.mappings = encode(lines)
    return JSON.stringify(json)
  } catch {
    return source
  }
}
