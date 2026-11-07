// The upgrade fixtures (11b B1, D299): projects made by phase-9's own toolchain, the input of
// packages/toolchain/test/upgrade.test.ts. Run from a built checkout of the tag:
//
//   git worktree add <dir> phase-9 && (cd <dir> && pnpm install --ignore-scripts && pnpm build)
//   node scripts/upgrade/fixture.mjs <dir>
//
// - phase-9-shop: `qatjs init --template shop`, as it is;
// - phase-9-moves: `qatjs init`, then `qatjs add date select toggle badge`, a page that imports
//   Calendar from date and Combobox from select (both moved since), badge's CSS changed by the
//   project, and toggle copied but imported by nothing (examples/admin's stale copy, D297).
// The fonts are left out (binaries.json keeps each one's sha256); the test copies them from the
// current @qatjs/ui, after checking they are the same bytes.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { appendFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'

const checkout = process.argv[2]
if (!checkout) throw new Error('usage: node scripts/upgrade/fixture.mjs <a built checkout of phase-9>')
const qat = (/** @type {string[]} */ args, /** @type {string} */ cwd) => execFileSync(process.execPath, [join(checkout, 'packages/toolchain/bin/qatjs.js'), ...args], { cwd, stdio: 'pipe' })
const out = join(import.meta.dirname, '../../packages/toolchain/test/fixtures/upgrade')
const work = join(tmpdir(), `qat-upgrade-fixture-${process.pid}`)
rmSync(work, { recursive: true, force: true })
mkdirSync(work, { recursive: true })

qat(['init', 'phase-9-shop', '--template', 'shop'], work)

qat(['init', 'phase-9-moves'], work)
const moves = join(work, 'phase-9-moves')
qat(['add', 'date', 'select', 'toggle', 'badge', '--qx'], moves)
writeFileSync(
  join(moves, 'src/pages/home.qx'),
  `// What the upgrade fixture's page uses: Calendar and Combobox from where phase-9 had them.
import { Calendar } from '../ui/date/date.qx'
import { Combobox, Select } from '../ui/select/select.qx'
import Badge from '../ui/badge/badge.qx'

export default function Home() {
  let day = state('2026-10-30')
  return (
    <main>
      <h1>When</h1>
      <Badge tone="info">{day}</Badge>
      <Calendar value={day} on:update:value={(v) => (day = v)} />
      <Select label="Size" options={[{ value: 's', label: 'Small' }]} />
      <Combobox label="City" options={[{ value: 'baku', label: 'Bakı' }]} />
    </main>
  )
}
`,
)
// (the project's own change to a copy: kept, and left for review)
appendFileSync(join(moves, 'src/ui/badge/badge.css'), '\n/* the project: a rounder badge */\n.ui-badge { border-radius: 999px; }\n')
writeFileSync(join(moves, 'src/global.css'), `@import './ui/theme/fonts.css';\n@import './ui/theme/tokens.css';\n${readFileSync(join(moves, 'src/global.css'), 'utf8')}`)

for (const name of ['phase-9-shop', 'phase-9-moves']) {
  const from = join(work, name)
  const to = join(out, name)
  rmSync(to, { recursive: true, force: true })
  /** @type {Record<string, string>} */ const binaries = {}
  const walk = (/** @type {string} */ d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name)
      const rel = relative(from, p).replaceAll('\\', '/')
      if (e.isDirectory()) walk(p)
      else if (/\.(woff2?|png|ico)$/.test(e.name)) binaries[rel] = createHash('sha256').update(readFileSync(p)).digest('hex')
      else mkdirSync(join(to, relative(from, d)), { recursive: true }), writeFileSync(join(to, rel), readFileSync(p))
    }
  }
  walk(from)
  writeFileSync(join(to, 'binaries.json'), JSON.stringify(binaries, null, 2) + '\n')
  console.log(`${name}: ${relative(process.cwd(), to)} (${Object.keys(binaries).length} binaries by hash)`)
}
rmSync(work, { recursive: true, force: true })
