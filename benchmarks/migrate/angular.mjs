// `qatjs migrate` on Angular apps (Phase 10 B2): three open-source Angular 17+ standalone apps, each at
// a pinned commit, cloned as data into a temporary folder (nothing installed, nothing run), mapped
// (the DI graph) and converted (dry); the numbers — per category, and every unconverted construct
// by the Angular feature or RxJS pattern it is — go to angular-<app>.json here.
//
//   node benchmarks/migrate/angular.mjs [workdir]
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { migrateAngularProject } from '../../packages/toolchain/src/migrate-angular/index.js'
import { mapAngular, mapAngularJSON } from '../../packages/toolchain/src/migrate-angular/map.js'

export const CORPUS = [
  { name: 'realworld', repo: 'realworld-apps/angular-realworld-example-app', commit: 'dd99ed2cf', license: 'MIT', note: 'RealWorld/Conduit, Angular 21, signals + RxJS, reactive forms; 2.5k lines (the spec is small)' },
  { name: 'ng-matero', repo: 'ng-matero/ng-matero', commit: 'd351bf595', license: 'MIT', note: 'an Angular Material admin template, Angular 22; 16.4k lines' },
  { name: 'jhipster', repo: 'jhipster/jhipster-sample-app', commit: '6b000b5d2', license: 'Apache-2.0', note: 'JHipster’s sample app (entities, admin, i18n), Angular 22; 13.1k lines' },
]

const work = process.argv[2] ?? mkdtempSync(join(tmpdir(), 'qat-angular-corpus-'))
for (const c of CORPUS) {
  const at = join(work, c.name)
  if (!existsSync(at)) {
    execFileSync('git', ['clone', '-q', '--filter=blob:none', `https://github.com/${c.repo}.git`, at])
    execFileSync('git', ['checkout', '-q', c.commit], { cwd: at })
  }
  const t0 = performance.now()
  const map = mapAngularJSON(mapAngular(at))
  const t1 = performance.now()
  const r = /** @type {any} */ (migrateAngularProject(at))
  const t2 = performance.now()
  const kept = /** @type {any} */ (migrateAngularProject(at, { keepUnconverted: true }))
  const out = {
    ...c,
    ms: { map: Math.round(t1 - t0), migrate: Math.round(t2 - t1) },
    files: r.files.length,
    constructs: r.constructs,
    auto: r.auto,
    coverage: Math.round(r.coverage * 1000) / 1000,
    categories: Object.fromEntries(Object.entries(r.categories).sort((a, b) => b[1].all - a[1].all).map(([k, v]) => [k, { ...v, coverage: Math.round((v.auto / v.all) * 1000) / 1000 }])),
    unconverted: Object.fromEntries(r.unresolved),
    compileErrors: r.files.flatMap((f) => f.errors.map((e) => `${f.file} ${e}`)),
    keepUnconverted: { bridged: kept.bridged.length, bridgedConstructs: kept.bridgedConstructs, coverage: Math.round(kept.coverage * 1000) / 1000 },
    map: { services: map.services.length, proposals: map.proposals.map(({ id, kind, safe }) => ({ id, kind, safe })) },
  }
  writeFileSync(new URL(`./angular-${c.name}.json`, import.meta.url), JSON.stringify(out, null, 2) + '\n')
  console.log(`${c.name.padEnd(10)} ${(r.coverage * 100).toFixed(1)}%  ${r.auto}/${r.constructs}  ${out.compileErrors.length} compile errors  map ${out.ms.map} ms, migrate ${out.ms.migrate} ms`)
}
