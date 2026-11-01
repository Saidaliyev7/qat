// `qat upgrade` (11b B1, D299): projects made by phase-9's own toolchain (test/fixtures/upgrade,
// written by scripts/upgrade/fixture.mjs) moved to this version by the ledger's codemods, with no
// edit by hand: the shop template, and a project whose qat/ui copies moved under it (Calendar,
// Combobox), one the project changed, and one nothing imports. Then `qat check` and `qat compress`
// on HEAD's packages. And the parts: the version read, --dry, --json, the check-json codemod.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { validate } from '@qat/schemas'
import { formatUpgrade, projectVersion, upgrade } from '../src/upgrade/index.js'

const repo = join(import.meta.dirname, '../../..')
const bin = join(repo, 'packages/toolchain/bin/qat.js')
const out = join(import.meta.dirname, '.out/upgrade')
const qat = (args: string[], cwd: string) => spawnSync(process.execPath, [bin, ...args], { cwd, encoding: 'utf8', env: { ...process.env, QAT_NO_OPEN: '1' } })
const sha = (f: string) => createHash('sha256').update(readFileSync(f)).digest('hex')
/** every file under `dir` (no node_modules), path → sha256: what changed on disk */
const snapshot = (dir: string): Record<string, string> => {
  const r: Record<string, string> = {}
  const walk = (d: string) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === 'dist') continue
      const p = join(d, e.name)
      e.isDirectory() ? walk(p) : (r[relative(dir, p)] = sha(p))
    }
  }
  walk(dir)
  return r
}

/** a fixture as phase-9 made it: its fonts from today's @qat/ui (the same bytes, checked), HEAD's packages linked */
function project(name: string) {
  const dir = join(out, name)
  rmSync(dir, { recursive: true, force: true })
  cpSync(join(import.meta.dirname, 'fixtures/upgrade', name), dir, { recursive: true })
  const binaries: Record<string, string> = JSON.parse(readFileSync(join(dir, 'binaries.json'), 'utf8'))
  rmSync(join(dir, 'binaries.json'))
  for (const [f, hash] of Object.entries(binaries)) {
    const from = join(repo, 'packages/ui/theme/fonts', f.split('/').pop()!)
    expect([f, sha(from)]).toEqual([f, hash])
    mkdirSync(join(dir, f, '..'), { recursive: true })
    cpSync(from, join(dir, f))
  }
  mkdirSync(join(dir, 'node_modules/@qat'), { recursive: true })
  symlinkSync(join(repo, 'packages/qat'), join(dir, 'node_modules/qat'), 'junction')
  for (const p of ['router', 'head', 'store', 'form', 'load', 'ui', 'toolchain', 'compiler']) symlinkSync(join(repo, 'packages', p), join(dir, 'node_modules/@qat', p), 'junction')
  return dir
}
const HEAD = JSON.parse(readFileSync(join(repo, 'packages/toolchain/package.json'), 'utf8')).version
afterAll(() => rmSync(out, { recursive: true, force: true }))

describe('qat upgrade: phase-9 → HEAD with no edit by hand', () => {
  it('the shop template: its copies are qat/ui’s as they are, its ranges move; then check and compress pass', () => {
    const dir = project('phase-9-shop')
    expect(projectVersion(dir)).toBe('0.9.0-rc.1')
    const r = upgrade(dir)
    expect(validate(r)).toEqual([])
    expect([r.from, r.to, r.codemods]).toEqual(['0.9.0-rc.1', HEAD, ['0.9/check-json-envelope', '0.9/ui-copies', '0.9/ui-calendar-combobox-moved']])
    expect(r.changed).toEqual([{ file: 'package.json', codemod: 'versions', what: `qat, @qat/router, @qat/head, @qat/store, @qat/form, @qat/ui, @qat/toolchain → ^${HEAD} (then install)` }])
    expect(r.review).toEqual([])
    expect(r.unchanged.length).toBeGreaterThan(25)
    expect(r.additions.map((a: any) => a.id)).toEqual(['mode-auto', 'static-calls', 'incremental-collections', 'cold-stores', 'virtual', 'datagrid-options', 'load-entries', 'tanstack-query', 'signatures-rc2', 'live-remotes', 'sync', 'live', 'scenario', 'sync-yjs', 'secrets', 'vault'])
    const check = qat(['check', '.', '--json'], dir)
    expect(JSON.parse(check.stdout).diagnostics.filter((d: any) => d.severity === 'error')).toEqual([])
    const built = qat(['compress', '.'], dir)
    expect([built.status, built.stderr]).toEqual([0, ''])
    expect(existsSync(join(dir, 'dist/index.html'))).toBe(true)
    // (again: on its version now, nothing to do)
    expect(formatUpgrade(upgrade(dir))).toBe(`qat upgrade: the project is on ${HEAD}, the toolchain is ${HEAD} — nothing to do`)
  }, 120_000)

  it('moved copies: updated where qat/ui shipped them, Calendar and Combobox imported from where they are, the rest left for review', () => {
    const dir = project('phase-9-moves')
    const before = readFileSync(join(dir, 'src/ui/badge/badge.css'), 'utf8')
    const r = upgrade(dir)
    const lines = (items: any[]) => items.map((i) => `${i.file} [${i.codemod}] ${i.what}`)
    expect(lines(r.changed)).toEqual([
      "src/ui/date/date.css [0.9/ui-copies] updated (it was qat/ui's file as of phase-9b)",
      "src/ui/date/date.qx [0.9/ui-copies] updated (it was qat/ui's file as of phase-9)",
      "src/ui/date/days.ts [0.9/ui-copies] updated (it was qat/ui's file as of phase-9b)",
      "src/ui/select/select.css [0.9/ui-copies] updated (it was qat/ui's file as of phase-9b)",
      "src/ui/select/select.qx [0.9/ui-copies] updated (it was qat/ui's file as of phase-9b)",
      'src/ui/calendar/calendar.qx [0.9/ui-copies] added: date/date.qx imports it now',
      'src/ui/calendar/calendar.css [0.9/ui-copies] added: calendar/calendar.qx imports it now',
      'src/pages/home.qx [0.9/ui-calendar-combobox-moved] Calendar: imported from ../ui/calendar/calendar.qx (moved out of ../ui/date/date.qx)',
      'src/ui/combobox/combobox.qx [0.9/ui-calendar-combobox-moved] added: Combobox is there now',
      'src/ui/combobox/combobox.css [0.9/ui-calendar-combobox-moved] added: combobox/combobox.qx imports it now',
      'src/pages/home.qx [0.9/ui-calendar-combobox-moved] Combobox: imported from ../ui/combobox/combobox.qx (moved out of ../ui/select/select.qx)',
      `package.json [versions] qat, @qat/router, @qat/toolchain → ^${HEAD} (then install)`,
    ])
    expect(lines(r.review)).toEqual([
      'src/ui/badge/badge.css [0.9/ui-copies] you changed it: `qat add badge --update` shows how it differs from the current qat/ui',
      // (examples/admin's stale toggle, D297: never deleted, said)
      'src/ui/toggle [0.9/ui-copies] nothing in src/ or index.html imports it: remove src/ui/toggle if nothing uses it another way',
    ])
    expect(readFileSync(join(dir, 'src/ui/badge/badge.css'), 'utf8')).toBe(before)
    expect(existsSync(join(dir, 'src/ui/toggle/toggle.qx'))).toBe(true)
    for (const f of ['date/date.qx', 'calendar/calendar.qx', 'combobox/combobox.qx']) expect(readFileSync(join(dir, 'src/ui', f), 'utf8')).toBe(readFileSync(join(repo, 'packages/ui/components', f), 'utf8'))
    expect(readFileSync(join(dir, 'src/pages/home.qx'), 'utf8').split('\n').slice(1, 5)).toEqual([
      "import { Calendar } from '../ui/calendar/calendar.qx'",
      "import { Select } from '../ui/select/select.qx'",
      "import { Combobox } from '../ui/combobox/combobox.qx'",
      "import Badge from '../ui/badge/badge.qx'",
    ])
    const check = qat(['check', '.', '--json'], dir)
    expect(JSON.parse(check.stdout).diagnostics.filter((d: any) => d.severity === 'error')).toEqual([])
    expect(qat(['compress', '.'], dir).status).toBe(0)
  }, 120_000)
})

describe('qat upgrade: the parts', () => {
  it('--dry writes nothing and says so; --json is the upgrade v1 report', () => {
    const dir = project('phase-9-moves')
    const before = snapshot(dir)
    const run = qat(['upgrade', '.', '--dry', '--json'], dir)
    expect(run.status).toBe(0)
    const r = JSON.parse(run.stdout)
    expect([validate(r), r.dry, r.changed.length]).toEqual([[], true, 12])
    expect(snapshot(dir)).toEqual(before)
    expect(qat(['upgrade', '.', '--dry'], dir).stdout.split('\n')[0]).toBe(`qat upgrade 0.9.0-rc.1 → ${HEAD} (dry run: nothing written): 0.9/check-json-envelope, 0.9/ui-copies, 0.9/ui-calendar-combobox-moved`)
  })

  it('check-json-envelope: `--json=0` in a script and a CI file becomes `--json`, each left for review', () => {
    const dir = join(out, 'json0')
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(join(dir, '.github/workflows'), { recursive: true })
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'j', scripts: { lint: 'qat check . --json=0 > out.json', ok: 'qat check .' }, devDependencies: { '@qat/toolchain': '0.9.0-rc.1' } }, null, 2) + '\n')
    writeFileSync(join(dir, '.github/workflows/ci.yml'), 'jobs:\n  c:\n    steps:\n      - run: npx qat check --json=0 | node read.js\n')
    const r = upgrade(dir)
    expect(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).scripts).toEqual({ lint: 'qat check . --json > out.json', ok: 'qat check .' })
    expect(readFileSync(join(dir, '.github/workflows/ci.yml'), 'utf8')).toContain('npx qat check --json | node read.js')
    expect(r.review.map((i: any) => i.file)).toEqual(['package.json', '.github/workflows/ci.yml'])
  })

  it('bridge-vue-island: `vue` imported from @qat/bridge-vue/island; define and tagOf stay (14 C, D322)', () => {
    const dir = join(out, 'bridge-vue')
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(join(dir, 'src'), { recursive: true })
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'v', dependencies: { qat: '0.9.0-rc.2', '@qat/bridge-vue': '0.9.0-rc.2' } }, null, 2) + '\n')
    writeFileSync(join(dir, 'src/a.qx'), "import { vue } from '@qat/bridge-vue'\nimport Picker from 'pick'\nexport const P = vue(Picker)\n")
    writeFileSync(join(dir, 'src/b.js'), 'import { define, vue as wrap, tagOf } from "@qat/bridge-vue"\nexport { define, wrap, tagOf }\n')
    writeFileSync(join(dir, 'src/c.js'), "import { define } from '@qat/bridge-vue'\nexport { define }\n")
    const r = upgrade(dir, { to: '1.0.0-rc.1' })
    expect(r.codemods).toEqual(['1.0/bridge-vue-island'])
    expect(readFileSync(join(dir, 'src/a.qx'), 'utf8').split('\n')[0]).toBe("import { vue } from '@qat/bridge-vue/island'")
    expect(readFileSync(join(dir, 'src/b.js'), 'utf8').split('\n').slice(0, 2)).toEqual(['import { define, tagOf } from "@qat/bridge-vue"', 'import { vue as wrap } from "@qat/bridge-vue/island"'])
    expect(readFileSync(join(dir, 'src/c.js'), 'utf8')).toBe("import { define } from '@qat/bridge-vue'\nexport { define }\n")
    // (and the ranges in package.json, as every upgrade moves them)
    expect(r.changed.map((i: any) => i.file).sort()).toEqual(['package.json', 'src/a.qx', 'src/b.js'])
  })

  it('the version: the oldest qat range in package.json; none → an error that says --from; --from wins', () => {
    const dir = join(out, 'versions')
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'v', dependencies: { qat: '^0.9.0-rc.2', '@qat/router': '~0.9.0-rc.1', react: '19.0.0' } }))
    expect(projectVersion(dir)).toBe('0.9.0-rc.1')
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'v' }))
    expect(() => upgrade(dir)).toThrow(/--from <version>/)
    expect(upgrade(dir, { from: HEAD, dry: true }).codemods).toEqual([])
  })
})
