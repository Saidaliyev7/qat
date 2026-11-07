// `qatjs migrate <dir>` on an Angular app (Phase 10 B2): the same command and flags as for React —
// `--dry`, `--json`, `--audit`, `--write-package`, `--keep-unconverted`, `--ai`, `--map`,
// `--apply-map` — on the Angular converter (index.js) and its DI map (map.js).
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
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
  '@angular/router': '@qatjs/router',
  '@angular/forms': '@qatjs/form',
  '@angular/animations': 'qat (transition:)',
  '@angular/compiler': 'nothing (the .qx compiler)',
  '@angular/compiler-cli': 'qatjs dev / qatjs compress',
  '@angular/cli': 'qatjs dev / qatjs compress',
  '@angular-devkit/build-angular': 'qatjs dev / qatjs compress',
  '@angular/build': 'qatjs dev / qatjs compress',
  '@angular/localize': '@qatjs/core/i18n',
  '@ngx-translate/core': '@qatjs/core/i18n',
  '@ngx-translate/http-loader': '@qatjs/core/i18n',
  rxjs: 'promises and signals (the patterns migrate knows; the rest named TODO:qat)',
  'zone.js': 'nothing (Qat updates the DOM itself)',
  '@angular/material': 'HTML elements and qat/ui (the common components; the rest TODO:qat or bridged)',
  '@angular/cdk': 'qat/ui (its overlays and lists), or bridged',
  '@fortawesome/angular-fontawesome': '@fortawesome/fontawesome-svg-core (<FaIcon>)',
}
const ADDS = { qat: '@qatjs/core', 'qat (render)': '@qatjs/core', 'qat (transition:)': '@qatjs/core', '@qatjs/router': '@qatjs/router', '@qatjs/form': '@qatjs/form', 'qatjs dev / qatjs compress': '@qatjs/toolchain', '@fortawesome/fontawesome-svg-core (<FaIcon>)': '@fortawesome/fontawesome-svg-core' }

/**
 * What each dependency becomes: Angular's own and its ecosystem's → their Qat counterpart; a
 * package that needs Angular (its peers, or its name) → bridged (`@qatjs/bridge-angular`) or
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
    // (the Angular CLI's builders and its service worker: the build is qat's now, 14 D ng-matero)
    if (/^@angular-builders\//.test(name) || name === '@angular/service-worker') {
      rows.push({ name, verdict: 'replaced by', detail: name === '@angular/service-worker' ? 'qatjs compress --pwa' : 'qatjs dev / qatjs compress' })
      continue
    }
    let meta = null
    try {
      meta = JSON.parse(readFileSync(join(dir, 'node_modules', name, 'package.json'), 'utf8'))
    } catch {}
    const needsAngular = meta ? '@angular/core' in { ...meta.peerDependencies, ...meta.dependencies } : /^(@angular\/|@ngx-|@ng-|ngx-|ng2-|angular-|@ngrx\/|@ng-bootstrap\/|@ng-select\/|@ng-matero\/)/.test(name)
    if (/^@types\//.test(name) || /^(typescript|tslib|karma|jasmine|jest|eslint|prettier|@angular-eslint)/.test(name)) rows.push({ name, verdict: 'works as is', detail: 'tooling' })
    else if (needsAngular) rows.push({ name, verdict: 'keep via bridge-angular', detail: 'Angular components or services: a Qat counterpart by hand, or its components mounted with @qatjs/bridge-angular' })
    else rows.push({ name, verdict: 'works as is', detail: 'framework-independent' })
  }
  return rows
}

/**
 * The packages the app's SCSS takes stylesheets from — `@use '@angular/material' as mat` — in the
 * migrated components' <style> and the project's .scss files (and what those packages' own SCSS
 * uses: Angular Material's, the CDK)
 */
export function scssPackages(/** @type {string} */ dir, /** @type {string[]} */ codes) {
  const out = new Set()
  const scan = (/** @type {string} */ text) => {
    for (const m of text.matchAll(/@(?:use|import|forward)\s+['"](?:pkg:)?(@[^/'"]+\/[^/'"]+|[^./~'"][^/'"]*)/g)) if (!/^(sass|math|color|list|map|meta|selector|string)$/.test(m[1].replace(/^sass:/, 'sass'))) out.add(m[1])
  }
  for (const c of codes) for (const m of c.matchAll(/<style\b[^>]*lang=["']s[ac]ss["'][^>]*>([^]*?)<\/style>/g)) scan(m[1])
  const walk = (/** @type {string} */ d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name.startsWith('.') || e.name === 'dist') continue
      const p = join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (/\.s[ac]ss$/.test(e.name)) scan(readFileSync(p, 'utf8'))
    }
  }
  if (existsSync(join(dir, 'src'))) walk(join(dir, 'src'))
  if (out.has('@angular/material')) out.add('@angular/cdk')
  return [...out]
}

/** package.json for the migrated app: Angular's packages go, Qat's come; scripts move to qat */
export function writeAngularPackage(/** @type {string} */ dir, { write = true, keepAngular = false, extra = /** @type {string[]} */ ([]), scss = false, styles = /** @type {string[]} */ ([]), keep = /** @type {string[]} */ ([]) } = {}) {
  dir = resolve(dir)
  const file = join(dir, 'package.json')
  const pkg = JSON.parse(readFileSync(file, 'utf8'))
  /** @type {{ removed: string[], added: string[], kept: string[], styles: string[], bridgedOn: string[], held: string[], raised: string[], scripts: Record<string, string>, lint?: Record<string, string> }} */
  const changes = { removed: [], added: [], kept: [], styles: [], bridgedOn: [], held: [], raised: [], scripts: {} }
  const deps = { ...pkg.dependencies }
  const dev = { ...pkg.devDependencies }
  const add = (/** @type {string} */ name, to = deps, range = RANGE) => {
    if (deps[name] || dev[name]) return
    to[name] = range
    changes.added.push(name)
  }
  // (--keep-unconverted: the bridged components run on Angular, so its runtime stays, with the bridge)
  // (and the compiler-cli: the build compiles the bridged components ahead of time)
  const runtime = /^(@angular\/(core|common|compiler|compiler-cli|platform-browser|forms|animations|material|cdk|router)|rxjs|tslib|zone\.js)$/
  if (keepAngular) add('@qatjs/bridge-angular')
  for (const r of auditAngular(dir)) {
    if (r.verdict !== 'replaced by') {
      changes.kept.push(r.name)
      continue
    }
    const q = /** @type {any} */ (ADDS)[r.detail]
    if (q === '@qatjs/toolchain') add(q, dev)
    else if (q === '@fortawesome/fontawesome-svg-core') add(q, deps, '^7.0.0')
    else if (q) add(q)
    if (keepAngular && runtime.test(r.name)) {
      changes.kept.push(r.name)
      changes.bridgedOn.push(r.name)
      continue
    }
    // (a package whose stylesheets the components' SCSS still uses — Angular Material's theme
    // mixins, and the CDK they use — stays, for its .scss, 14 D ng-matero)
    if (styles.includes(r.name)) {
      changes.kept.push(r.name)
      changes.styles.push(r.name)
      continue
    }
    // (a package the converted code still imports — an unconverted directive's
    // @fortawesome/angular-fontawesome — stays until its TODO is done, as for React, 14 D jhipster)
    if (keep.includes(r.name)) {
      changes.kept.push(r.name)
      changes.held.push(r.name)
      continue
    }
    delete deps[r.name]
    delete dev[r.name]
    changes.removed.push(r.name)
  }
  for (const e of extra) add(e)
  add('@qatjs/core')
  add('@qatjs/toolchain', dev)
  // (the components' SCSS: the Angular CLI compiled it with its own Sass; qat compiles it through
  // sass-embedded, the app's — without it the build stopped at the first <style lang="scss">, 14 D)
  if (scss && !deps.sass && !dev.sass) add('sass-embedded', dev, '^1.105.2')
  // (the classes the templates used with no rule anywhere: Angular never checked them; warnings
  // until defined, as for React — 14 D M3)
  if (pkg.qat?.lint?.['class-unknown'] === undefined) (pkg.qat ??= {}), (pkg.qat.lint = { ...pkg.qat.lint, 'class-unknown': 'warn' }), (changes.lint = { 'class-unknown': 'warn' })
  const scripts = { ...pkg.scripts }
  for (const [k, v] of Object.entries(scripts)) {
    // (the flags go, the space before `&&` stays: `qatjs compress&& npm run …` was the output, 14 D)
    const next = String(v).replace(/\bng serve\b[^&|;]*?(?=\s*(?:[&|;]|$))/, 'qatjs dev').replace(/\bng build\b[^&|;]*?(?=\s*(?:[&|;]|$))/, 'qatjs compress').replace(/\bng test\b[^&|;]*?(?=\s*(?:[&|;]|$))/, 'qatjs test')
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
    if (report.bridged.length) log(`kept Angular (--keep-unconverted): ${report.bridged.length} component${report.bridged.length === 1 ? '' : 's'} through @qatjs/bridge-angular — ${report.bridgedConstructs} construct${report.bridgedConstructs === 1 ? '' : 's'} running as Angular`)
    if (report.unresolved.length) log('left by hand, by kind:\n' + report.unresolved.slice(0, 12).map((/** @type {[string, number]} */ [k, n]) => `  ${String(n).padStart(4)}  ${k}`).join('\n'))
    if (report.files.some((/** @type {any} */ f) => /qat-migrate\/fa-icon\.qx/.test(f.code ?? ''))) log('FaIcon needs @fortawesome/fontawesome-svg-core')
  }
  // (the qat/ui components the converted templates import: copied, as `qatjs add` does — left to the
  // user, every page that used one failed to build, 14 D ng-matero)
  const ui = [...new Set(report.files.flatMap((/** @type {any} */ f) => [...(f.code ?? '').matchAll(/['"](?:\.\.?\/)+ui\/([a-z][\w-]*)\/\1\.qx['"]/g)].map((m) => m[1])))].sort()
  if (ui.length && !o.dry) {
    const { add } = await import('../add.js')
    const r = await add(dir, ui, { surface: 'qx', log: () => {} })
    if (!o.json) log(`qat/ui: ${ui.join(', ')} copied into src/ui (as \`qatjs add\` does: ${r.copied.length} files${r.unchanged.length + r.kept.length ? `, ${r.unchanged.length + r.kept.length} already there` : ''}) — import src/ui/theme/fonts.css and tokens.css once, from the global CSS`)
  }
  if (o.writePackage) {
    const scss = report.files.some((/** @type {any} */ f) => /<style\s+lang=["']s[ac]ss["']|\.s[ac]ss["']/.test(f.code ?? ''))
    const styles = scssPackages(dir, report.files.map((/** @type {any} */ f) => f.code ?? ''))
    // (an Angular library the converted code still imports — @ng-matero/extensions' components —
    // runs in a bridge-angular island, on Angular: its runtime and compiler stay, 14 D ng-matero)
    const libs = auditAngular(dir).filter((r) => r.verdict === 'keep via bridge-angular').map((r) => r.name)
    const usesLib = report.files.some((/** @type {any} */ f) => libs.some((l) => new RegExp(`from\\s*['"]${l.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}(/[^'"]*)?['"]`).test(f.code ?? '')))
    const still = new Set()
    for (const f of report.files) if (f.code && !f.error) for (const [, , , spec] of String(f.code).matchAll(/(\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)(['"])((?![./#])[^'"]+)\2/g)) still.add(spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0])
    const { changes } = writeAngularPackage(dir, { write: !o.dry, keepAngular: report.bridged.length > 0 || usesLib, extra: ['@qatjs/router', '@qatjs/form', '@qatjs/load'], scss, styles, keep: [...still].filter((n) => !/^@angular\//.test(n)) })
    if (o.json) log(JSON.stringify({ package: changes }, null, 2))
    else log(`package.json${o.dry ? ' (dry run)' : ''}: removed ${changes.removed.join(', ') || 'nothing'}; added ${changes.added.join(', ') || 'nothing'}${Object.keys(changes.scripts).length ? `; scripts ${Object.entries(changes.scripts).map(([k, v]) => `${k}: ${v}`).join(', ')}` : ''}${changes.lint ? '; qat.lint class-unknown: warn (the classes the templates used with no rule: warnings until defined)' : ''}${changes.styles.length ? `; kept ${changes.styles.join(', ')} (for the stylesheets the components' SCSS uses: \`@use '${changes.styles.find((n) => n !== '@angular/cdk') ?? changes.styles[0]}'\`)` : ''}${changes.bridgedOn.length ? `; kept ${changes.bridgedOn.join(', ')} (the Angular libraries the code imports run on them, in bridge-angular islands)` : ''}${changes.held.length ? `; kept ${changes.held.join(', ')} (the converted code still imports ${changes.held.length === 1 ? 'it' : 'them'}: the TODOs left; remove once they are done)` : ''}`)
  }
  // --ai: each TODO:qat left goes to the agent connected to `qatjs mcp`, as for React
  if (o.ai && !o.dry) {
    const { proposeAll } = await import('../migrate-ai.js')
    const r = await proposeAll(dir, { yes: o.yes, log })
    report.proposed = r.proposed
    report.applied = r.applied
  }
  return report.files.some((/** @type {any} */ f) => f.error) ? 1 : 0
}
