// `qat migrate <dir>` on an Angular app (Phase 10 B2): the same command and flags as for React —
// `--dry`, `--json`, `--audit`, `--write-package`, `--keep-unconverted`, `--ai`, `--map`,
// `--apply-map` — on the Angular converter (index.js) and its DI map (map.js).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { RANGE } from '../version.js'
import { migrateAngularProject } from './index.js'

/** an Angular app: @angular/core among its dependencies, or an angular.json */
export function isAngular(/** @type {string} */ dir) {
  dir = resolve(dir)
  if (existsSync(join(dir, 'angular.json'))) return true
  try {
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
    return '@angular/core' in { ...pkg.dependencies, ...pkg.devDependencies }
  } catch {
    return false
  }
}

/** Angular's own packages and what each becomes */
const REPLACED = {
  '@angular/core': 'qat',
  '@angular/common': 'qat',
  '@angular/platform-browser': 'qat (render)',
  '@angular/platform-browser-dynamic': 'qat (render)',
  '@angular/router': '@qat/router',
  '@angular/forms': '@qat/form',
  '@angular/animations': 'qat (transition:)',
  '@angular/compiler': 'nothing (the .qx compiler)',
  '@angular/compiler-cli': 'qat dev / qat compress',
  '@angular/cli': 'qat dev / qat compress',
  '@angular-devkit/build-angular': 'qat dev / qat compress',
  '@angular/build': 'qat dev / qat compress',
  '@angular/localize': 'qat/i18n',
  '@ngx-translate/core': 'qat/i18n',
  '@ngx-translate/http-loader': 'qat/i18n',
  rxjs: 'promises and signals (the patterns migrate knows; the rest named TODO:qat)',
  'zone.js': 'nothing (Qat updates the DOM itself)',
  '@angular/material': 'HTML elements and qat/ui (the common components; the rest TODO:qat or bridged)',
  '@angular/cdk': 'qat/ui (its overlays and lists), or bridged',
  '@fortawesome/angular-fontawesome': '@fortawesome/fontawesome-svg-core (<FaIcon>)',
}
const ADDS = { qat: 'qat', 'qat (render)': 'qat', 'qat (transition:)': 'qat', '@qat/router': '@qat/router', '@qat/form': '@qat/form', 'qat dev / qat compress': '@qat/toolchain', '@fortawesome/fontawesome-svg-core (<FaIcon>)': '@fortawesome/fontawesome-svg-core' }

/**
 * What each dependency becomes: Angular's own and its ecosystem's → their Qat counterpart; a
 * package that needs Angular (its peers, or its name) → bridged (`@qat/bridge-angular`) or
 * replaced by hand; the rest works as it is.
 * @param {string} dir
 * @returns {import('../types').AuditRow[]}
 */
export function auditAngular(dir) {
  dir = resolve(dir)
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  /** @type {any[]} */ const rows = []
  for (const name of Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })) {
    if (name in REPLACED) {
      rows.push({ name, verdict: 'replaced by', detail: /** @type {any} */ (REPLACED)[name] })
      continue
    }
    let meta = null
    try {
      meta = JSON.parse(readFileSync(join(dir, 'node_modules', name, 'package.json'), 'utf8'))
    } catch {}
    const needsAngular = meta ? '@angular/core' in { ...meta.peerDependencies, ...meta.dependencies } : /^(@angular\/|@ngx-|@ng-|ngx-|ng2-|angular-|@ngrx\/|@ng-bootstrap\/|@ng-select\/|@ng-matero\/)/.test(name)
    if (/^@types\//.test(name) || /^(typescript|tslib|karma|jasmine|jest|eslint|prettier|@angular-eslint)/.test(name)) rows.push({ name, verdict: 'works as is', detail: 'tooling' })
    else if (needsAngular) rows.push({ name, verdict: 'keep via bridge-angular', detail: 'Angular components or services: a Qat counterpart by hand, or its components mounted with @qat/bridge-angular' })
    else rows.push({ name, verdict: 'works as is', detail: 'framework-independent' })
  }
  return rows
}

/** package.json for the migrated app: Angular's packages go, Qat's come; scripts move to qat */
export function writeAngularPackage(/** @type {string} */ dir, { write = true, keepAngular = false, extra = /** @type {string[]} */ ([]) } = {}) {
  dir = resolve(dir)
  const file = join(dir, 'package.json')
  const pkg = JSON.parse(readFileSync(file, 'utf8'))
  /** @type {{ removed: string[], added: string[], kept: string[], raised: string[], scripts: Record<string, string> }} */
  const changes = { removed: [], added: [], kept: [], raised: [], scripts: {} }
  const deps = { ...pkg.dependencies }
  const dev = { ...pkg.devDependencies }
  const add = (/** @type {string} */ name, to = deps, range = RANGE) => {
    if (deps[name] || dev[name]) return
    to[name] = range
    changes.added.push(name)
  }
  // (--keep-unconverted: the bridged components run on Angular, so its runtime stays, with the bridge)
  const runtime = /^(@angular\/(core|common|compiler|platform-browser|forms|animations|material|cdk|router)|rxjs|tslib|zone\.js)$/
  if (keepAngular) add('@qat/bridge-angular')
  for (const r of auditAngular(dir)) {
    if (r.verdict !== 'replaced by') {
      changes.kept.push(r.name)
      continue
    }
    const q = /** @type {any} */ (ADDS)[r.detail]
    if (q === '@qat/toolchain') add(q, dev)
    else if (q === '@fortawesome/fontawesome-svg-core') add(q, deps, '^7.0.0')
    else if (q) add(q)
    if (keepAngular && runtime.test(r.name)) {
      changes.kept.push(r.name)
      continue
    }
    delete deps[r.name]
    delete dev[r.name]
    changes.removed.push(r.name)
  }
  for (const e of extra) add(e)
  add('qat')
  add('@qat/toolchain', dev)
  const scripts = { ...pkg.scripts }
  for (const [k, v] of Object.entries(scripts)) {
    const next = String(v).replace(/\bng serve\b[^&|;]*/, 'qat dev').replace(/\bng build\b[^&|;]*/, 'qat compress').replace(/\bng test\b[^&|;]*/, 'qat test')
    if (next !== v) (scripts[k] = next), (changes.scripts[k] = next)
  }
  const sorted = (/** @type {any} */ o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)))
  const next = { ...pkg, scripts, dependencies: sorted(deps), devDependencies: sorted(dev) }
  if (write) writeFileSync(file, JSON.stringify(next, null, 2) + '\n')
  return { changes, pkg: next }
}

/**
 * The CLI on an Angular app: the conversion's report per file and per category, the flags as for React.
 * @param {string} dir
 * @param {{ audit?: boolean, json?: boolean, dry?: boolean, writePackage?: boolean, keepUnconverted?: boolean, ai?: boolean, yes?: boolean, log?: (s: string) => void }} o
 */
export async function migrateAngular(dir, o = {}) {
  const log = o.log ?? console.log
  if (o.audit) {
    const rows = auditAngular(dir)
    if (o.json) log(JSON.stringify(rows, null, 2))
    else {
      const w = Math.max(...rows.map((r) => r.name.length))
      for (const r of rows) log(`${r.name.padEnd(w)}  ${r.verdict.padEnd(23)}  ${r.detail}`)
    }
    return 0
  }
  const report = /** @type {any} */ (migrateAngularProject(dir, { write: !o.dry, keepUnconverted: o.keepUnconverted }))
  if (o.json) log(JSON.stringify({ ...report, uses: undefined, files: report.files.map((/** @type {any} */ { code, ...f }) => (void code, f)) }, null, 2))
  else {
    for (const f of report.files) if (f.constructs || f.error) log(`${f.file} → ${f.out ?? f.file}: ${f.error ? 'error: ' + f.error : `${f.auto}/${f.constructs} automatic${f.todos.length ? `, ${f.todos.length} TODO:qat` : ''}`}`)
    log(`${report.auto} of ${report.constructs} Angular constructs converted automatically (${Math.round(report.coverage * 1000) / 10}%)${o.dry ? ' (dry run: nothing written)' : ''}`)
    log('by category:\n' + Object.entries(report.categories).sort((a, b) => b[1].all - a[1].all).map(([k, v]) => `  ${k.padEnd(28)} ${String(v.auto).padStart(5)} / ${String(v.all).padEnd(5)} ${Math.round((v.auto / v.all) * 1000) / 10}%`).join('\n'))
    if (report.bridged.length) log(`kept Angular (--keep-unconverted): ${report.bridged.length} component${report.bridged.length === 1 ? '' : 's'} through @qat/bridge-angular — ${report.bridgedConstructs} construct${report.bridgedConstructs === 1 ? '' : 's'} running as Angular`)
    if (report.unresolved.length) log('left by hand, by kind:\n' + report.unresolved.slice(0, 12).map((/** @type {[string, number]} */ [k, n]) => `  ${String(n).padStart(4)}  ${k}`).join('\n'))
    if (report.files.some((/** @type {any} */ f) => /qat-migrate\/fa-icon\.qx|ui\//.test(f.code ?? ''))) log('qat/ui components it uses: `qat add` them (src/ui); FaIcon needs @fortawesome/fontawesome-svg-core')
  }
  if (o.writePackage) {
    const { changes } = writeAngularPackage(dir, { write: !o.dry, keepAngular: report.bridged.length > 0, extra: ['@qat/router', '@qat/form', '@qat/load'] })
    if (o.json) log(JSON.stringify({ package: changes }, null, 2))
    else log(`package.json${o.dry ? ' (dry run)' : ''}: removed ${changes.removed.join(', ') || 'nothing'}; added ${changes.added.join(', ') || 'nothing'}${Object.keys(changes.scripts).length ? `; scripts ${Object.entries(changes.scripts).map(([k, v]) => `${k}: ${v}`).join(', ')}` : ''}`)
  }
  // --ai: each TODO:qat left goes to the agent connected to `qat mcp`, as for React
  if (o.ai && !o.dry) {
    const { proposeAll } = await import('../migrate-ai.js')
    const r = await proposeAll(dir, { yes: o.yes, log })
    report.proposed = r.proposed
    report.applied = r.applied
  }
  return report.files.some((/** @type {any} */ f) => f.error) ? 1 : 0
}
