// Semantic shaking in `qat compress` (additions §6.2.1): beyond unused exports, a library drops the
// features its callers never select, but only a library that says how, with a `qat.shake.json` in
// its package. Nothing is guessed about a library without one.
//
// The library's declaration (schema https://qat.dev/schema/shake/v1.json):
//
//   {
//     "$schema": "https://qat.dev/schema/shake/v1.json",
//     "version": 1,
//     "flags": { "__TINY_DATE_NAMES__": "month and day names", "__TINY_DATE_AZ__": "the az locale" },
//     "calls": {
//       "format": [
//         { "arg": 1, "match": "MMM|EEE", "keep": ["__TINY_DATE_NAMES__"] },
//         { "arg": 2, "equals": "az", "keep": ["__TINY_DATE_AZ__"] }
//       ]
//     }
//   }
//
// - `flags` are identifiers the library's own modules read as booleans, written so they also run
//   unbuilt: `typeof __TINY_DATE_AZ__ === 'undefined' || __TINY_DATE_AZ__`. compress replaces each
//   one in the library's files with `true` or `false`, and the minifier removes what `false` gates.
// - `calls` describe the exports of the package's main entry. A rule keeps its flags when the
//   export is called with argument `arg` (0-based) that is not a constant, or a constant that
//   `equals` (a string or a list of them) or `match`es (a regular expression); a rule without
//   `arg` keeps them whenever the export is called. A missing argument is the constant `undefined`.
// - What the reader cannot follow keeps every flag it could reach: an export passed as a value
//   (`list.map(format)`), a spread call, a namespace used as an object, a re-export, `require()`
//   or `import()` of the package, an import of a subpath. Exports with no rules select nothing.
//
// The facts are the compiler's (`meta.facts.calls` of each compiled module; plain modules and other
// packages are parsed the same way), gathered in the probe pass core trimming already runs.
// `dist/shake.json` records each flag, kept or dropped, and the call sites that decided it.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { packageDir } from '../modules.js'
import { toURLPath } from '../paths.js'

const FLAG = /^__[A-Z0-9_]+__$/

/**
 * A library's qat.shake.json, checked (an invalid one is an error: never a guess).
 * @param {string} file
 * @returns {{ flags: Record<string, string>, calls: Record<string, { arg?: number, equals?: string | string[], match?: string, keep: string[] }[]> }}
 */
export function readManifest(file) {
  const m = JSON.parse(readFileSync(file, 'utf8'))
  const bad = (/** @type {string} */ why) => new Error(`${file}: ${why}`)
  if (m.version !== 1) throw bad('`version` must be 1')
  if (!m.flags || typeof m.flags !== 'object') throw bad('`flags` must name the flags, { "__NAME__": "what it gates" }')
  for (const f of Object.keys(m.flags)) if (!FLAG.test(f)) throw bad(`flag ${f} must be an identifier like __LIBRARY_FEATURE__`)
  for (const [name, rules] of Object.entries(m.calls ?? {})) {
    if (!Array.isArray(rules)) throw bad(`calls.${name} must be a list of rules`)
    for (const r of rules) {
      if (!Array.isArray(r.keep) || !r.keep.length) throw bad(`calls.${name}: each rule keeps flags ("keep": [...])`)
      for (const f of r.keep) if (!(f in m.flags)) throw bad(`calls.${name}: ${f} is not in flags`)
      if (r.arg !== undefined && !(Number.isInteger(r.arg) && r.arg >= 0)) throw bad(`calls.${name}: arg is an argument index (0, 1, …)`)
      if (r.match !== undefined) new RegExp(r.match)
    }
  }
  return { flags: m.flags, calls: m.calls ?? {} }
}

/** does a rule select its flags for this constant? */
function selects(/** @type {any} */ rule, /** @type {unknown} */ value) {
  if (rule.equals === undefined && rule.match === undefined) return value !== undefined
  if (rule.equals !== undefined && (Array.isArray(rule.equals) ? rule.equals : [rule.equals]).includes(value)) return true
  return rule.match !== undefined && typeof value === 'string' && new RegExp(rule.match).test(value)
}

/**
 * The app's dependencies that declare qat.shake.json, or null (then compress does nothing more).
 * @param {string} root
 * @param {{ compiled: Map<string, any> }} build
 */
export async function shakePlan(root, { compiled }) {
  let deps = {}
  try {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
    deps = { ...pkg.dependencies, ...pkg.optionalDependencies }
  } catch {
    return null
  }
  /** @type {{ name: string, dir: string, manifest: ReturnType<typeof readManifest> }[]} */
  const libs = []
  for (const name of Object.keys(deps)) {
    const dir = packageDir(name, root)
    if (dir && existsSync(join(dir, 'qat.shake.json'))) libs.push({ name, dir: toURLPath(dir), manifest: readManifest(join(dir, 'qat.shake.json')) })
  }
  if (!libs.length) return null
  const { moduleBundleFacts } = await import('@qat/compiler')
  /** @type {{ lib: string, call: any, file: string, src: string }[]} */
  const uses = []
  const scanned = new Set()
  const inLib = (/** @type {string} */ file) => libs.find((l) => file.startsWith(l.dir + '/'))
  const ofSpec = (/** @type {string} */ spec) => libs.find((l) => spec === l.name || spec.startsWith(l.name + '/'))
  /** @type {Map<string, Map<string, { kept: boolean, why: any[] }>> | null} */
  let decided = null

  const decide = () => {
    decided = new Map()
    for (const l of libs) {
      const flags = new Map(Object.keys(l.manifest.flags).map((f) => [f, { kept: false, why: /** @type {any[]} */ ([]) }]))
      const keep = (/** @type {string[]} */ fs, /** @type {any} */ why) => {
        for (const f of fs) {
          const x = /** @type {{ kept: boolean, why: any[] }} */ (flags.get(f))
          x.kept = true
          if (x.why.length < 5) x.why.push(why)
        }
      }
      const every = Object.keys(l.manifest.flags)
      for (const u of uses.filter((u) => u.lib === l.name)) {
        const at = { file: u.file, ...lineCol(u.src, u.call.start) }
        const rules = l.manifest.calls[u.call.name] ?? []
        if (u.call.spec !== l.name) keep(every, { at, syntax: `an import of ${u.call.spec} (qat.shake.json describes the main entry)` })
        else if (u.call.name === '*') keep(every, { at, syntax: `${l.name} used as a whole (a namespace, a re-export, require() or import())` })
        else if (u.call.args === null) keep(rules.flatMap((/** @type {any} */ r) => r.keep), { at, syntax: `\`${u.call.name}\` used as a value` })
        else
          for (const r of rules) {
            if (r.arg === undefined) {
              keep(r.keep, { at, syntax: `\`${u.call.name}(…)\`` })
              continue
            }
            const a = r.arg < u.call.args.length ? u.call.args[r.arg] : { value: undefined }
            if (a === null) keep(r.keep, { at, syntax: `\`${u.call.name}\` with argument ${r.arg} not a constant` })
            else if (selects(r, a.value)) keep(r.keep, { at, syntax: `\`${u.call.name}\` with ${JSON.stringify(a.value)}` })
          }
      }
      decided.set(l.name, flags)
    }
    return decided
  }

  return {
    libs: libs.map((l) => l.name),
    /** (probe pass) reads every module but the libraries' own for their calls */
    scan: {
      name: 'qat:shake-scan',
      transform(/** @type {string} */ code, /** @type {string} */ id) {
        const file = id.split('?')[0]
        if (id.startsWith('\0') || !/\.(m?[jt]sx?|c?js|qx)$/.test(file) || inLib(toURLPath(file)) || scanned.has(file)) return null
        scanned.add(file)
        // (a module that never names a library's package cannot call it)
        if (!libs.some((l) => code.includes(l.name))) return null
        const c = compiled.get(file)
        const facts = c ? c.meta.facts : moduleBundleFacts(/\.c?js$/.test(file) ? file.replace(/\.cjs$/, '.js') : file, code)
        const src = c ? readFileSync(file, 'utf8') : code
        const rel = toURLPath(relative(root, file))
        // (a module the reader cannot parse keeps everything of every library it names)
        if (!facts) for (const l of libs.filter((l) => code.includes(l.name))) uses.push({ lib: l.name, call: { spec: l.name, name: '*', args: null, start: 0 }, file: rel, src })
        for (const call of facts?.calls ?? []) {
          const l = ofSpec(call.spec)
          if (l) uses.push({ lib: l.name, call, file: rel, src })
        }
        return null
      },
    },
    /**
     * (when compress runs no probe pass of its own: --full-core) one to gather the calls
     * @param {(o: any) => Promise<any>} rolldown
     * @param {any} options
     */
    async probe(rolldown, options) {
      const b = await rolldown(options)
      await b.generate({ format: 'esm' })
      await b.close()
    },
    /** (the build) each library's flags as constants, in its own files */
    apply: {
      name: 'qat:shake',
      transform(/** @type {string} */ code, /** @type {string} */ id) {
        const l = inLib(toURLPath(id.split('?')[0]))
        if (!l) return null
        const flags = (decided ?? decide()).get(l.name)
        if (!flags || !/__[A-Z0-9_]+__/.test(code)) return null
        return { code: code.replace(/\b__[A-Z0-9_]+__\b/g, (f) => (flags.has(f) ? String(flags.get(f)?.kept) : f)), map: null }
      },
    },
    /** dist/shake.json: each library's flags, kept or dropped, and what decided it */
    write(/** @type {string} */ outDir) {
      const d = decided ?? decide()
      const report = {
        $schema: 'https://qat.dev/schema/shake-report/v1.json',
        version: 1,
        libraries: libs.map((l) => ({
          name: l.name,
          calls: uses.filter((u) => u.lib === l.name).map((u) => ({ export: u.call.name, args: u.call.args && u.call.args.map((/** @type {any} */ a) => (a ? (a.value === undefined ? { undefined: true } : { value: a.value }) : null)), at: { file: u.file, ...lineCol(u.src, u.call.start) } })),
          flags: Object.fromEntries([...(d.get(l.name) ?? [])].map(([f, x]) => [f, { kept: x.kept, gates: l.manifest.flags[f], why: x.why }])),
        })),
      }
      writeFileSync(join(outDir, 'shake.json'), JSON.stringify(report, null, 2) + '\n')
      return report
    },
  }
}

function lineCol(/** @type {string} */ src, /** @type {number} */ at) {
  let line = 1
  let last = -1
  for (let i = 0; i < at && i < src.length; i++) if (src.charCodeAt(i) === 10) line++, (last = i)
  return { line, col: at - last }
}
