// The end of `qatjs compress` (additions §6.2.1): dist/report.json, the diff against the previous
// report and the `--fail-on` verdict, then dist/proof.json. compress.js calls these two; the
// formats are in report.js and proof.js.
import { createHash } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { stamp } from '@qatjs/schemas'
import { decide } from '../units.js'
import { VERSION } from '../version.js'
import { diffReports, failures, formatDiff, makeReport } from './report.js'
import { makeProof } from './proof.js'

/** the cache's copy of the last report built into `outDir` (one per output folder: several apps may share a node_modules) */
export const lastReport = (/** @type {string} */ cacheDir, /** @type {string} */ outDir) => join(cacheDir, `last-report-${createHash('sha256').update(outDir).digest('hex').slice(0, 12)}.json`)

/**
 * The report to compare with: `compare` (a path), else the last build's (dist/report.json, read
 * before this build replaces it; else the copy the cache keeps). `false`: none.
 * @param {string} outDir
 * @param {string | false | undefined} compare
 * @param {string} cacheDir
 */
export function previousReport(outDir, compare, cacheDir) {
  if (compare === false) return null
  const files = compare ? [compare] : [join(outDir, 'report.json'), lastReport(cacheDir, outDir)]
  for (const f of files) {
    try {
      return { file: f, report: JSON.parse(readFileSync(f, 'utf8')) }
    } catch {
      if (compare) throw new Error(`qatjs compress --compare: cannot read ${compare}`)
    }
  }
  return null
}

/**
 * Write dist/report.json; diff it with `previous`; the failed `--fail-on` conditions.
 * @param {{
 *   root: string, outDir: string, cacheDir: string, chunks: any[], routes: any[], css: string[],
 *   gzipOf: (file: string) => number, plan: any, facts: Map<string, any>, cat: any,
 *   previous: { file: string, report: any } | null, failOn: string[],
 *   unitCost?: (unit: string) => Promise<number | null>,
 *   known?: { get(k: string): any, set(k: string, v: any): any },
 *   bridges?: any[],
 *   decisions?: any[],
 * }} o
 */
export async function regression(o) {
  const byName = new Map(o.chunks.map((c) => [c.fileName, c]))
  // (by name: a stylesheet's name carries its content's hash)
  const cssGzip = (/** @type {string} */ name) => {
    const hit = o.known?.get('gz:' + name)
    if (hit !== undefined) return hit
    const n = existsSync(join(o.outDir, name)) ? gzipSync(readFileSync(join(o.outDir, name))).length : 0
    o.known?.set('gz:' + name, n)
    return n
  }
  const body = makeReport({
    root: o.root,
    version: VERSION,
    chunks: o.chunks,
    gzipOf: o.gzipOf,
    bytesOf: (f) => Buffer.byteLength(byName.get(f)?.code ?? ''),
    css: o.css.map((name) => ({ name, gzip: cssGzip(name) })),
    routes: o.routes,
    plan: o.plan,
    facts: o.facts,
    units: o.cat ? (findings) => [...decide(o.cat, findings).kept.keys()].sort() : null,
    known: o.known,
    unitsKey: o.cat ? o.cat.version : 'none',
  })
  // (the bridges' runtime, when the app has any: Phase 10 B1)
  // (and what the build decided and why — the plan's, the profile's: 10b B4, D289)
  const report = stamp('report', { ...body, ...(o.bridges?.length ? { bridges: o.bridges } : {}), ...(o.decisions?.length ? { decisions: o.decisions } : {}) })
  // (one line: on a large app the report is megabytes, and its readers are programs and `qatjs compare`)
  const text = JSON.stringify(report) + '\n'
  writeFileSync(join(o.outDir, 'report.json'), text)
  try {
    mkdirSync(o.cacheDir, { recursive: true })
    // (a copy: a clone where the file system has them)
    copyFileSync(join(o.outDir, 'report.json'), lastReport(o.cacheDir, o.outDir))
  } catch {}
  if (!o.previous) return { report, diff: null, failed: [], text: null }
  // (the bytes a unit adds, asked only for the units that entered some route)
  const prevUnits = new Set((o.previous.report.routes ?? []).flatMap((/** @type {any} */ r) => r.units ?? []))
  /** @type {Map<string, number | null>} */ const costs = new Map()
  const before = new Map((o.previous.report.routes ?? []).map((/** @type {any} */ p) => [p.path, new Set(p.units ?? [])]))
  for (const r of report.routes) for (const u of r.units) if (!costs.has(u) && o.unitCost && (!prevUnits.has(u) || before.get(r.path)?.has(u) === false)) costs.set(u, await o.unitCost(u))
  const diff = diffReports(o.previous.report, report, { unitCost: (u) => costs.get(u) ?? null })
  return { report, diff, failed: failures(diff, o.failOn), text: formatDiff(diff) }
}

/** dist/proof.json, the last file written (signed with `--sign <key>`) */
export function writeProof(/** @type {string} */ outDir, /** @type {{ root: string, sign?: string | null, known?: { get(k: string): any, set(k: string, v: any): any }, digests?: Map<string, string>, owned?: { dir: string, files: string[] } }} */ o) {
  const proof = makeProof(outDir, o)
  writeFileSync(join(outDir, 'proof.json'), JSON.stringify(proof, null, 2) + '\n')
  return proof
}
