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
import { validate } from '@qatjs/schemas'
import { formatUpgrade, projectVersion, upgrade } from '../src/upgrade/index.js'

const repo = join(import.meta.dirname, '../../..')
const bin = join(repo, 'packages/toolchain/bin/qatjs.js')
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

/** a fixture as phase-9 made it: its fonts from today's @qatjs/ui (the same bytes, checked), HEAD's packages linked */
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
  // (installed as the upgrade's scoped-packages codemod names them: @qatjs/core, @qatjs/*)
  mkdirSync(join(dir, 'node_modules/@qatjs'), { recursive: true })
  symlinkSync(join(repo, 'packages/qat'), join(dir, 'node_modules/@qatjs/core'), 'junction')
  for (const p of ['router', 'head', 'store', 'form', 'load', 'ui', 'toolchain', 'compiler']) symlinkSync(join(repo, 'packages', p), join(dir, 'node_modules/@qatjs', p), 'junction')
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
    expect([r.from, r.to, r.codemods]).toEqual(['0.9.0-rc.1', HEAD, ['0.9/check-json-envelope', '0.9/ui-copies', '0.9/ui-calendar-combobox-moved', '0.9/scoped-packages', '0.9/beside-values']])
    // (D329: the checkout's handler read the cart's count as a signal — its call is removed, the action's is not)
    expect(r.changed.filter((i: any) => i.codemod === '0.9/beside-values').map((i: any) => i.file)).toEqual(['src/pages/checkout.qx'])
    expect(readFileSync(join(dir, 'src/pages/checkout.qx'), 'utf8')).toMatch(/api\.order\(values, cart\.count\)[\s\S]*cart\.clear\(\)/)
    // (its copies are qat/ui's as of phase-9: today's, which import @qatjs/*; its own files move to @qatjs/*)
    const by = (c: string) => r.changed.filter((i: any) => i.codemod === c).map((i: any) => i.file)
    expect(by('0.9/ui-copies')).toEqual(['src/ui/_core/core.css', 'src/ui/_core/core.ts', 'src/ui/badge/badge.qx', 'src/ui/button/button.qx', 'src/ui/card/card.qx', 'src/ui/empty/empty.qx', 'src/ui/form/form.qx', 'src/ui/input/input.css', 'src/ui/input/input.qx', 'src/ui/shell/shell.qx', 'src/ui/toast/toast.qx', 'src/ui/tooltip/tooltip.qx'])
    expect(by('0.9/scoped-packages')).toEqual(['src/layouts/shell.qx', 'src/main.js', 'src/pages/404.qx', 'src/pages/cart.qx', 'src/pages/checkout.qx', 'src/pages/done.qx', 'src/pages/home.qx', 'src/pages/product.qx', 'src/pages/products.qx', 'src/routes.js', 'src/stores/cart.js', 'package.json', 'tsconfig.json', '.github/workflows/ci.yml'])
    expect(r.changed.at(-1)).toEqual({ file: 'package.json', codemod: 'versions', what: `@qatjs/core, @qatjs/router, @qatjs/head, @qatjs/store, @qatjs/form, @qatjs/ui, @qatjs/toolchain → ^${HEAD} (then install)` })
    expect(r.review).toEqual([])
    expect(r.unchanged.length).toBeGreaterThan(15)
    expect(r.additions.map((a: any) => a.id)).toEqual(['mode-auto', 'static-calls', 'incremental-collections', 'cold-stores', 'virtual', 'datagrid-options', 'load-entries', 'tanstack-query', 'signatures-rc2', 'live-remotes', 'sync', 'live', 'scenario', 'sync-yjs', 'secrets', 'vault'])
    const check = qat(['check', '.', '--json'], dir)
    expect(JSON.parse(check.stdout).diagnostics.filter((d: any) => d.severity === 'error')).toEqual([])
    const built = qat(['compress', '.'], dir)
    expect([built.status, built.stderr]).toEqual([0, ''])
    expect(existsSync(join(dir, 'dist/index.html'))).toBe(true)
    // (again: on its version now, nothing to do)
    expect(formatUpgrade(upgrade(dir))).toBe(`qatjs upgrade: the project is on ${HEAD}, the toolchain is ${HEAD} — nothing to do`)
  }, 120_000)

  it('moved copies: updated where qat/ui shipped them, Calendar and Combobox imported from where they are, the rest left for review', () => {
    const dir = project('phase-9-moves')
    const before = readFileSync(join(dir, 'src/ui/badge/badge.css'), 'utf8')
    const r = upgrade(dir)
    const lines = (items: any[]) => items.map((i) => `${i.file} [${i.codemod}] ${i.what}`)
    expect(lines(r.changed)).toEqual([
      "src/ui/_core/core.css [0.9/ui-copies] updated (it was qat/ui's file as of phase-9b)",
      "src/ui/_core/core.ts [0.9/ui-copies] updated (it was qat/ui's file as of phase-9b)",
      "src/ui/badge/badge.qx [0.9/ui-copies] updated (it was qat/ui's file as of phase-9b)",
      "src/ui/date/date.css [0.9/ui-copies] updated (it was qat/ui's file as of phase-9b)",
      "src/ui/date/date.qx [0.9/ui-copies] updated (it was qat/ui's file as of phase-9)",
      "src/ui/date/days.ts [0.9/ui-copies] updated (it was qat/ui's file as of phase-9b)",
      "src/ui/input/input.css [0.9/ui-copies] updated (it was qat/ui's file as of phase-9b)",
      "src/ui/input/input.qx [0.9/ui-copies] updated (it was qat/ui's file as of phase-9b)",
      "src/ui/listbox/listbox.qx [0.9/ui-copies] updated (it was qat/ui's file as of phase-9b)",
      "src/ui/select/select.css [0.9/ui-copies] updated (it was qat/ui's file as of phase-9b)",
      "src/ui/select/select.qx [0.9/ui-copies] updated (it was qat/ui's file as of phase-9b)",
      "src/ui/toggle/toggle.qx [0.9/ui-copies] updated (it was qat/ui's file as of phase-9b)",
      'src/ui/calendar/calendar.qx [0.9/ui-copies] added: date/date.qx imports it now',
      'src/ui/calendar/calendar.css [0.9/ui-copies] added: calendar/calendar.qx imports it now',
      'src/pages/home.qx [0.9/ui-calendar-combobox-moved] Calendar: imported from ../ui/calendar/calendar.qx (moved out of ../ui/date/date.qx)',
      'src/ui/combobox/combobox.qx [0.9/ui-calendar-combobox-moved] added: Combobox is there now',
      'src/ui/combobox/combobox.css [0.9/ui-calendar-combobox-moved] added: combobox/combobox.qx imports it now',
      'src/pages/home.qx [0.9/ui-calendar-combobox-moved] Combobox: imported from ../ui/combobox/combobox.qx (moved out of ../ui/select/select.qx)',
      'src/main.js [0.9/scoped-packages] imports of `qat` and `@qat/*` → `@qatjs/core` and `@qatjs/*` (the packages were renamed)',
      'src/routes.js [0.9/scoped-packages] imports of `qat` and `@qat/*` → `@qatjs/core` and `@qatjs/*` (the packages were renamed)',
      "package.json [0.9/scoped-packages] the dependencies `qat`, `@qat/*` → `@qatjs/core`, `@qatjs/*`, and the scripts' `qat` → `qatjs` (then install)",
      `package.json [versions] @qatjs/core, @qatjs/router, @qatjs/toolchain → ^${HEAD} (then install)`,
    ])
    expect(lines(r.review)).toEqual([
      'src/ui/badge/badge.css [0.9/ui-copies] you changed it: `qatjs add badge --update` shows how it differs from the current qat/ui',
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
    expect([validate(r), r.dry, r.changed.length]).toEqual([[], true, 22])
    expect(snapshot(dir)).toEqual(before)
    expect(qat(['upgrade', '.', '--dry'], dir).stdout.split('\n')[0]).toBe(`qatjs upgrade 0.9.0-rc.1 → ${HEAD} (dry run: nothing written): 0.9/check-json-envelope, 0.9/ui-copies, 0.9/ui-calendar-combobox-moved, 0.9/scoped-packages, 0.9/beside-values`)
  })

  it('check-json-envelope: `--json=0` in a script and a CI file becomes `--json`, each left for review', () => {
    const dir = join(out, 'json0')
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(join(dir, '.github/workflows'), { recursive: true })
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'j', scripts: { lint: 'qat check . --json=0 > out.json', ok: 'qat check .' }, devDependencies: { '@qat/toolchain': '0.9.0-rc.1' } }, null, 2) + '\n')
    writeFileSync(join(dir, '.github/workflows/ci.yml'), 'jobs:\n  c:\n    steps:\n      - run: npx qat check --json=0 | node read.js\n')
    const r = upgrade(dir)
    expect(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).scripts).toEqual({ lint: 'qatjs check . --json > out.json', ok: 'qatjs check .' })
    expect(readFileSync(join(dir, '.github/workflows/ci.yml'), 'utf8')).toContain('npx qatjs check --json | node read.js')
    expect(r.review.map((i: any) => i.file)).toEqual(['package.json', '.github/workflows/ci.yml'])
  })

  it('bridge-vue-island: `vue` imported from @qatjs/bridge-vue/island; define and tagOf stay (14 C, D322)', () => {
    const dir = join(out, 'bridge-vue')
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(join(dir, 'src'), { recursive: true })
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'v', dependencies: { qat: '0.9.0-rc.2', '@qat/bridge-vue': '0.9.0-rc.2' } }, null, 2) + '\n')
    writeFileSync(join(dir, 'src/a.qx'), "import { vue } from '@qat/bridge-vue'\nimport Picker from 'pick'\nexport const P = vue(Picker)\n")
    writeFileSync(join(dir, 'src/b.js'), 'import { define, vue as wrap, tagOf } from "@qat/bridge-vue"\nexport { define, wrap, tagOf }\n')
    writeFileSync(join(dir, 'src/c.js'), "import { define } from '@qat/bridge-vue'\nexport { define }\n")
    const r = upgrade(dir, { to: '1.0.0-rc.1' })
    // (a project on 0.9.0-rc.2 that still names @qat/*: scoped-packages first, by its names)
    expect(r.codemods).toEqual(['0.9/scoped-packages', '1.0/bridge-vue-island'])
    expect(readFileSync(join(dir, 'src/a.qx'), 'utf8').split('\n')[0]).toBe("import { vue } from '@qatjs/bridge-vue/island'")
    expect(readFileSync(join(dir, 'src/b.js'), 'utf8').split('\n').slice(0, 2)).toEqual(['import { define, tagOf } from "@qatjs/bridge-vue"', 'import { vue as wrap } from "@qatjs/bridge-vue/island"'])
    expect(readFileSync(join(dir, 'src/c.js'), 'utf8')).toBe("import { define } from '@qatjs/bridge-vue'\nexport { define }\n")
    // (and the ranges in package.json, as every upgrade moves them)
    expect([...new Set(r.changed.map((i: any) => i.file))].sort()).toEqual(['package.json', 'src/a.qx', 'src/b.js', 'src/c.js'])
  })

  it('scoped-packages: qat, @qat/*, create-qat and the command are @qatjs/core, @qatjs/*, create-qatjs and qatjs — imports (the qat/ui copies too), dependencies, scripts, jsxImportSource, a shared list, CI (14 D, D324)', () => {
    const dir = join(out, 'scoped-packages')
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(join(dir, 'src/ui/menu'), { recursive: true })
    mkdirSync(join(dir, '.github/workflows'), { recursive: true })
    writeFileSync(join(dir, 'package.json'), '{\n  "name": "c",\n  "scripts": { "dev": "qat dev", "build": "qat compress && node post.js", "lint": "npx qat check ." },\n  "dependencies": { "qat": "^0.9.0-rc.1", "@qat/router": "^0.9.0-rc.1" },\n  "devDependencies": { "@qat/toolchain": "^0.9.0-rc.1", "create-qat": "^0.9.0-rc.1" },\n  "qat": { "lint": { "class-unknown": "warn" } }\n}\n')
    writeFileSync(join(dir, 'tsconfig.json'), '{ "compilerOptions": { "jsx": "preserve", "jsxImportSource": "qat" } }\n')
    writeFileSync(join(dir, 'src/a.tsx'), "import { state } from 'qat'\nimport { deep } from \"qat/deep\"\nimport { page } from '@qat/router'\nconst t = await import('qat/i18n')\n// qat dev runs this\nexport { state, deep, page, t }\n")
    writeFileSync(join(dir, 'src/ui/menu/menu.qx'), "import { onCleanup } from 'qat'\nexport function Menu() {}\n")
    writeFileSync(join(dir, 'qat.federate.js'), "export default { name: 'shell', shared: ['qat', '@qat/router'] }\n")
    writeFileSync(join(dir, '.github/workflows/ci.yml'), 'jobs:\n  c:\n    steps:\n      - run: npx qat check --json\n')
    const r = upgrade(dir, { to: HEAD })
    expect(r.codemods).toContain('0.9/scoped-packages')
    expect(r.review.filter((i: any) => i.codemod === '0.9/scoped-packages')).toEqual([])
    const read = (f: string) => readFileSync(join(dir, f), 'utf8')
    expect(read('src/a.tsx')).toBe("import { state } from '@qatjs/core'\nimport { deep } from \"@qatjs/core/deep\"\nimport { page } from '@qatjs/router'\nconst t = await import('@qatjs/core/i18n')\n// qat dev runs this\nexport { state, deep, page, t }\n")
    expect(read('src/ui/menu/menu.qx')).toContain("from '@qatjs/core'")
    expect(read('qat.federate.js')).toContain("shared: ['@qatjs/core', '@qatjs/router']")
    expect(read('tsconfig.json')).toContain('"jsxImportSource": "@qatjs/core"')
    expect(read('.github/workflows/ci.yml')).toContain('npx qatjs check --json')
    const pkg = JSON.parse(read('package.json'))
    expect(pkg.scripts).toEqual({ dev: 'qatjs dev', build: 'qatjs compress && node post.js', lint: 'npx qatjs check .' })
    expect(Object.keys(pkg.dependencies)).toEqual(['@qatjs/core', '@qatjs/router'])
    expect(Object.keys(pkg.devDependencies)).toEqual(['@qatjs/toolchain', 'create-qatjs'])
    expect(pkg.dependencies['@qatjs/core']).toBe(`^${HEAD}`)
    expect(pkg.qat).toEqual({ lint: { 'class-unknown': 'warn' } })
    // (again: nothing named the old way, nothing to do)
    expect(upgrade(dir, { dry: true }).codemods).toEqual([])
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
