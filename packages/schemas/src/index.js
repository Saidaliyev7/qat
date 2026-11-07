// SPDX-License-Identifier: MIT
/**
 * `@qatjs/schemas`: the JSON Schemas of everything machine-readable Qat writes, and the one way to
 * read it. Every file and payload carries `"$schema": "https://qat.dev/schema/<name>/v<n>.json"`
 * and `"version": <n>`; `readManifest()` reads any version ever written (an unversioned file is
 * v0) and returns the current shape. Older versions are always readable: a new version adds an
 * upgrade step here, never removes one.
 *
 *   import { readManifest } from '@qatjs/schemas'
 *   const m = readManifest(await (await fetch(url)).json(), 'qat')   // v0 or v1 → v1
 *
 * Node, browsers and bundlers alike: the schemas are JSON modules, there are no dependencies.
 */
import { validateSchema } from './validate.js'
import audience1 from '../schemas/audience/v1.json' with { type: 'json' }
import audit1 from '../schemas/audit/v1.json' with { type: 'json' }
import budget1 from '../schemas/budget/v1.json' with { type: 'json' }
import policy1 from '../schemas/policy/v1.json' with { type: 'json' }
import cache1 from '../schemas/cache/v1.json' with { type: 'json' }
import check1 from '../schemas/check/v1.json' with { type: 'json' }
import core1 from '../schemas/core/v1.json' with { type: 'json' }
import csp1 from '../schemas/csp/v1.json' with { type: 'json' }
import env1 from '../schemas/env/v1.json' with { type: 'json' }
import explain1 from '../schemas/explain/v1.json' with { type: 'json' }
import fragment1 from '../schemas/fragment/v1.json' with { type: 'json' }
import graph1 from '../schemas/graph/v1.json' with { type: 'json' }
import graph2 from '../schemas/graph/v2.json' with { type: 'json' }
import i18n1 from '../schemas/i18n/v1.json' with { type: 'json' }
import manifest1 from '../schemas/manifest/v1.json' with { type: 'json' }
import messages1 from '../schemas/messages/v1.json' with { type: 'json' }
import migrateConfig1 from '../schemas/migrate-config/v1.json' with { type: 'json' }
import proof1 from '../schemas/proof/v1.json' with { type: 'json' }
import qat1 from '../schemas/qat/v1.json' with { type: 'json' }
import report1 from '../schemas/report/v1.json' with { type: 'json' }
import routes1 from '../schemas/routes/v1.json' with { type: 'json' }
import sequence1 from '../schemas/sequence/v1.json' with { type: 'json' }
import shake1 from '../schemas/shake/v1.json' with { type: 'json' }
import shakeReport1 from '../schemas/shake-report/v1.json' with { type: 'json' }
import snapshot1 from '../schemas/snapshot/v1.json' with { type: 'json' }
import static1 from '../schemas/static/v1.json' with { type: 'json' }
import unused1 from '../schemas/unused/v1.json' with { type: 'json' }
import upgradeLedger1 from '../schemas/upgrade-ledger/v1.json' with { type: 'json' }
import upgrade1 from '../schemas/upgrade/v1.json' with { type: 'json' }
import versions1 from '../schemas/versions/v1.json' with { type: 'json' }
import variables1 from '../schemas/variables/v1.json' with { type: 'json' }
import vitals1 from '../schemas/vitals/v1.json' with { type: 'json' }
import profile1 from '../schemas/profile/v1.json' with { type: 'json' }

export { validateSchema }

/** where every schema lives: `${BASE}<name>/v<n>.json` */
export const BASE = 'https://qat.dev/schema/'

/**
 * Every schema by name and version (`SCHEMAS.qat[1]`). The name is the file's (qat.json → `qat`,
 * dist/server/routes.json → `routes`) or the command's (`qatjs check --json` → `check`); a file
 * whose name says nothing has a name of its own (dist/shake.json → `shake-report`, beside the
 * library's qat.shake.json → `shake`; assets/i18n/*.json → `messages`; a federation remote's
 * `/__qat/fragment` answer → `fragment`; @qatjs/toolchain's upgrade-ledger.json, what `qatjs upgrade`
 * reads → `upgrade-ledger`; `qatjs upgrade --json` → `upgrade`; `qatjs compress`'s dist/versions.json → `versions`; the program graph, dist/graph.json, .qat/graph.json and the route slices → `graph`; `qatjs budget --json` → `budget`; `qatjs check --policy --json` → `policy`).
 * @type {Readonly<Record<string, Readonly<Record<number, any>>>>}
 */
export const SCHEMAS = Object.freeze({
  qat: { 1: qat1 },
  env: { 1: env1 },
  csp: { 1: csp1 },
  audit: { 1: audit1 },
  core: { 1: core1 },
  manifest: { 1: manifest1 },
  routes: { 1: routes1 },
  cache: { 1: cache1 },
  report: { 1: report1 },
  proof: { 1: proof1 },
  check: { 1: check1 },
  unused: { 1: unused1 },
  explain: { 1: explain1 },
  variables: { 1: variables1 },
  vitals: { 1: vitals1 },
  profile: { 1: profile1 },
  shake: { 1: shake1 },
  'shake-report': { 1: shakeReport1 },
  audience: { 1: audience1 },
  i18n: { 1: i18n1 },
  messages: { 1: messages1 },
  'migrate-config': { 1: migrateConfig1 },
  static: { 1: static1 },
  fragment: { 1: fragment1 },
  'upgrade-ledger': { 1: upgradeLedger1 },
  upgrade: { 1: upgrade1 },
  versions: { 1: versions1 },
  graph: { 1: graph1, 2: graph2 },
  budget: { 1: budget1 },
  policy: { 1: policy1 },
  snapshot: { 1: snapshot1 },
  sequence: { 1: sequence1 },
})

/**
 * Names taken for formats that do not exist yet: no schema, and readManifest() refuses them.
 * (`snapshot`, reserved by D176, exists since Phase 8: @qatjs/devtools' snapshot() and report().)
 */
export const RESERVED = Object.freeze(/** @type {string[]} */ ([]))

/** @typedef {keyof typeof SCHEMAS} Name */

/** the current (newest) version of each format */
export const CURRENT = Object.freeze(Object.fromEntries(Object.entries(SCHEMAS).map(([n, vs]) => [n, Math.max(...Object.keys(vs).map(Number))])))

/**
 * v0 formats that were a bare array or map: v1 puts them under this key, so `$schema` and
 * `version` never mix with data (a load's cache key, a diagnostic).
 */
const WRAPPED = /** @type {Record<string, string>} */ ({ check: 'diagnostics', explain: 'components', variables: 'variables', cache: 'entries' })

/**
 * Formats written with `$schema` from their first release (compress's bundle files, additions
 * §6.2.1; `--static`'s static.json and the federation fragment, Phase 7; the upgrade ledger, Phase 8): no unversioned file of them ever existed, so readManifest() refuses one instead of
 * guessing. (`shake` is not among them: a library's author writes qat.shake.json by hand, and one
 * without `$schema` is its v0.)
 */
const BORN_VERSIONED = new Set(['shake-report', 'audience', 'i18n', 'messages', 'static', 'fragment', 'upgrade-ledger', 'upgrade', 'versions', 'graph', 'budget', 'snapshot', 'sequence', 'policy'])

/**
 * Hand-written formats: one without `$schema` is v0 even when it says `"version": 1` (compress
 * reads it so), unless the version is newer than this reader.
 */
const HANDWRITTEN = new Set(['shake'])

/**
 * Upgrade steps: `UPGRADES[name][n]` turns version n into n + 1. v0 → v1 is the default step
 * (the same data with `$schema` and `version`, a WRAPPED one under its key) unless one is listed.
 * A v2 adds `UPGRADES[name][1]` here and its schema file; v0 and v1 stay readable through the chain.
 * @type {Record<string, Record<number, (json: any, name: string) => any>>}
 */
const UPGRADES = {
  // graph v2 (D207): the index maps each chunk to its part's hashed file, and route slices name their
  // chunks only. A v1 file is the same data (a v1 slice's chunk nodes keep the `file` they had,
  // which v2 allows and a reader takes when the index has no chunk nodes, as a v1 index has none)
  graph: { 1: (json) => ({ $schema: schemaURL('graph', 2), version: 2, ...omit(json) }) },
}

/** An unreadable file: unknown or reserved name, a version newer than this reader, or not valid. */
export class QatSchemaError extends Error {
  /** @param {string} message @param {import('./validate.js').SchemaError[]} [errors] */
  constructor(message, errors = []) {
    super(errors.length ? `${message}:\n${errors.slice(0, 10).map((e) => `  ${e.path || '/'}: ${e.message}`).join('\n')}${errors.length > 10 ? `\n  … ${errors.length - 10} more` : ''}` : message)
    this.name = 'QatSchemaError'
    this.errors = errors
  }
}

/**
 * The URL of a schema, which is what a file's `$schema` holds.
 * @param {string} name
 * @param {number} [version] the current one by default
 * @example schemaURL('qat') // 'https://qat.dev/schema/qat/v1.json'
 */
export const schemaURL = (name, version = CURRENT[name]) => `${BASE}${name}/v${version}.json`

/**
 * A schema (the JSON Schema document itself).
 * @param {string} name
 * @param {number} [version] the current one by default
 * @example schemaOf('csp').required // ['$schema', 'version', 'policy', …]
 */
export function schemaOf(name, version = CURRENT[name]) {
  const s = SCHEMAS[name]?.[version]
  if (!s) throw new QatSchemaError(RESERVED.includes(name) ? `${name} is reserved: its format does not exist yet` : `no schema ${name} v${version}`)
  return s
}

/**
 * What an emitter writes: `body` (the format's data, as v0 had it) with `$schema` and `version`
 * first, at the current version.
 * @template T
 * @param {string} name
 * @param {T} body
 * @example JSON.stringify(stamp('csp', cspOf(html)))   // { "$schema": "https://qat.dev/schema/csp/v1.json", "version": 1, "policy": … }
 */
export function stamp(name, body) {
  if (!(name in SCHEMAS)) throw new QatSchemaError(`no schema ${name}`)
  return upgrade(name, 0, body)
}

/**
 * Which format and version a parsed file is. A file with `$schema` says so itself; one without is
 * v0 of `name` (or of the format its shape matches, when `name` is not given); a vitals beacon
 * carries its version as `v`.
 * @param {unknown} json
 * @param {string} [name]
 * @returns {{ name: string, version: number }}
 */
export function identify(json, name) {
  const o = /** @type {any} */ (json)
  const declared = o && typeof o === 'object' && !Array.isArray(o) && typeof o.$schema === 'string' ? /^https:\/\/qat\.dev\/schema\/([\w-]+)\/v(\d+)\.json$/.exec(o.$schema) : null
  if (o && typeof o === 'object' && typeof o.$schema === 'string' && !declared) throw new QatSchemaError(`not a Qat schema: ${o.$schema}`)
  if (declared) {
    if (name && declared[1] !== name) throw new QatSchemaError(`expected ${name}, got ${declared[1]} (${o.$schema})`)
    return { name: declared[1], version: Number(declared[2]) }
  }
  const n = name ?? guess(o)
  if (!n) throw new QatSchemaError('which format is this? pass its name: readManifest(json, name)')
  if (n === 'vitals' && o && typeof o.v === 'number') return { name: n, version: o.v }
  if (HANDWRITTEN.has(n)) return { name: n, version: o && Number.isInteger(o.version) && o.version > CURRENT[n] ? o.version : 0 }
  return { name: n, version: o && typeof o === 'object' && !Array.isArray(o) && Number.isInteger(o.version) && n !== 'env' && n !== 'manifest' ? o.version : 0 }
}

/**
 * Read any version of a Qat file and return it in the current shape, validated. A string is
 * parsed first. Throws QatSchemaError for a file newer than this @qatjs/schemas, a reserved or
 * unknown format, or data its schema rejects.
 * @param {unknown} json the parsed file (or its text)
 * @param {string} [name] the format, needed only for an unversioned (v0) file whose shape is ambiguous
 * @returns {any}
 * @example readManifest({ name: 'pay', exposes: {}, shared: {} }, 'qat') // { $schema: '…/qat/v1.json', version: 1, name: 'pay', … }
 */
export function readManifest(json, name) {
  if (typeof json === 'string') json = JSON.parse(json)
  const id = identify(json, name)
  if (RESERVED.includes(id.name)) throw new QatSchemaError(`${id.name} is reserved: its format does not exist yet`)
  if (!(id.name in SCHEMAS)) throw new QatSchemaError(`no schema ${id.name}`)
  const current = CURRENT[id.name]
  if (id.version > current) throw new QatSchemaError(`${id.name} v${id.version} is newer than this @qatjs/schemas reads (v${current}): update @qatjs/schemas`)
  if (id.version === 0 && BORN_VERSIONED.has(id.name)) throw new QatSchemaError(`${id.name} has carried $schema since v1: a file without it is not one`)
  const out = id.name === 'vitals' ? { $schema: schemaURL('vitals', id.version), version: id.version, ...omit(json) } : upgrade(id.name, id.version, json)
  const errors = validateSchema(schemaOf(id.name, current), out)
  if (errors.length) throw new QatSchemaError(`${id.name} v${id.version}: not valid`, errors)
  return out
}

/**
 * Validate a file as it is (no upgrade) against the schema its `$schema` names, or `name`'s current
 * schema. `[]` means valid.
 * @param {unknown} json
 * @param {string} [name]
 * @returns {import('./validate.js').SchemaError[]}
 * @example validate(JSON.parse(readFileSync('dist/csp.json', 'utf8'))) // []
 */
export function validate(json, name) {
  const o = /** @type {any} */ (json)
  if (!(o && typeof o === 'object' && typeof o.$schema === 'string') && !(name === 'vitals' && o?.v)) return [{ path: '', message: 'no $schema' }]
  const id = identify(json, name)
  return validateSchema(schemaOf(id.name, id.version), json)
}

/** @param {string} name @param {number} from @param {any} json */
function upgrade(name, from, json) {
  let v = from
  while (v < CURRENT[name]) {
    const step = UPGRADES[name]?.[v] ?? (v === 0 ? first : null)
    if (!step) throw new QatSchemaError(`no upgrade for ${name} v${v}`)
    json = step(json, name)
    v++
  }
  return json
}

/** v0 → v1: the data as it was, with `$schema` and `version` (a bare array or map under its key) */
function first(/** @type {any} */ json, /** @type {string} */ name) {
  const key = WRAPPED[name]
  const body = key ? { [key]: json } : omit(json)
  return { $schema: schemaURL(name, 1), version: 1, ...body }
}

/** without `$schema` and `version` */
const omit = (/** @type {any} */ o) => {
  if (!o || typeof o !== 'object' || Array.isArray(o)) return o
  const { $schema, version, ...rest } = o
  return (void $schema, void version, rest)
}

/** the format an unversioned file's shape matches (undefined when it is ambiguous) */
function guess(/** @type {any} */ o) {
  if (Array.isArray(o)) {
    const x = o[0]
    if (!x) return undefined
    if ('severity' in x && 'code' in x) return 'check'
    if ('reactive' in x) return 'explain'
    if ('public' in x && 'name' in x) return 'variables'
    return undefined
  }
  if (!o || typeof o !== 'object') return undefined
  if ('exposes' in o && 'name' in o) return 'qat'
  if ('policy' in o && 'directives' in o) return 'csp'
  if ('units' in o && 'full' in o) return 'core'
  if ('modules' in o && 'mode' in o) return 'routes'
  if ('v' in o && 'route' in o) return 'vitals'
  if (o.flags && typeof o.flags === 'object' && !Array.isArray(o.flags) && Object.keys(o.flags).every((f) => /^__[A-Z0-9_]+__$/.test(f))) return 'shake'
  if (Array.isArray(o.packages)) return o.packages.some((/** @type {any} */ p) => 'unused' in p) ? 'unused' : 'audit'
  const values = Object.values(o)
  if (!values.length || !values.every((x) => x && typeof x === 'object')) return undefined
  if (values.every((x) => 'data' in x && 'time' in x)) return 'cache'
  if (values.every((x) => 'file' in x && 'dynamicImports' in x)) return 'manifest'
  if (values.every((x) => 'source' in x)) return 'env'
  return undefined
}
