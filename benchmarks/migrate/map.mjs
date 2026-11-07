// `qatjs migrate --map` on the corpus (9c B5): three open-source React apps, each at a pinned commit,
// cloned as data into a temporary folder (nothing installed, nothing run), mapped, the proposals
// and the safe ones applied, then converted; the numbers go to map-<app>.json here.
//
//   node benchmarks/migrate/map.mjs [workdir]
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { applyMap, mapJSON, mapProject } from '../../packages/toolchain/src/migrate-map.js'
import { migrateProject } from '../../packages/toolchain/src/migrate.js'

export const CORPUS = [
  { name: 'conduit', repo: 'angelguzmaning/ts-redux-react-realworld-example-app', commit: 'cb39756', dir: '.', license: 'MIT', note: 'RealWorld/Conduit, React 17 + Redux Toolkit (the 96–98 % migrate measurement, D101)' },
  { name: 'hospitalrun', repo: 'HospitalRun/hospitalrun-frontend', commit: 'c45aa100', dir: '.', license: 'MIT', note: 'React 17 + Redux Toolkit + Contexts, TypeScript; 31.9k lines (16.6k without tests)' },
  { name: 'taskcafe', repo: 'JordanKnott/taskcafe', commit: '998db2a', dir: 'frontend', license: 'MIT', note: 'React 16 + Apollo + Contexts, TypeScript; 30.1k lines' },
]

const work = process.argv[2] ?? mkdtempSync(join(tmpdir(), 'qat-map-corpus-'))
for (const c of CORPUS) {
  const at = join(work, c.name)
  if (!existsSync(at)) {
    execFileSync('git', ['clone', '-q', '--filter=blob:none', `https://github.com/${c.repo}.git`, at])
    execFileSync('git', ['checkout', '-q', c.commit], { cwd: at })
  }
  const app = join(at, c.dir)
  const t0 = performance.now()
  const map = mapProject(app)
  const ms = Math.round(performance.now() - t0)
  // the safe proposals on a copy of the source, then the conversion (dry: nothing written there)
  const copy = join(work, `${c.name}-applied`)
  mkdirSync(copy, { recursive: true })
  cpSync(join(app, 'src'), join(copy, 'src'), { recursive: true })
  if (existsSync(join(app, 'package.json'))) cpSync(join(app, 'package.json'), join(copy, 'package.json'))
  const applied = applyMap(mapProject(copy))
  const before = migrateProject(app, { to: 'qx', write: false })
  const after = migrateProject(copy, { to: 'qx', write: false })
  const json = mapJSON(map)
  const out = { ...c, ms, components: json.components.length, contexts: json.contexts.length, slices: json.slices.length, proposals: json.proposals.map(({ id, kind, safe, title, files }) => ({ id, kind, safe, title, files })), applied: applied.applied, created: applied.created, migrate: { before: before.coverage, after: after.coverage } }
  writeFileSync(new URL(`./map-${c.name}.json`, import.meta.url), JSON.stringify(out, null, 2) + '\n')
  console.log(`${c.name}: ${out.components} components, ${out.contexts} Contexts, ${out.slices} slices, ${out.proposals.length} proposals (${out.applied.length} safe, applied) in ${ms} ms; migrate ${(before.coverage * 100).toFixed(1)}% → ${(after.coverage * 100).toFixed(1)}%`)
}
