// `qatjs add` (9b B2): copy a component with what it builds on and the theme, in the project's
// surface; keep what you changed; --update shows the diff, --force replaces; the copy compiles.
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { compile } from '@qatjs/compiler'
import { add, available, diff } from '../src/add.js'

const temps: string[] = []
afterAll(() => temps.forEach((d) => rmSync(d, { recursive: true, force: true })))
/** a project inside the repository (so @qatjs/ui resolves), its sources in src/ */
const repo = join(import.meta.dirname, '../../..')
function project(files: Record<string, string> = {}) {
  const dir = mkdtempSync(join(process.cwd(), 'packages/toolchain/test/.out-add-'))
  temps.push(dir)
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'app', private: true, type: 'module' }))
  for (const [f, s] of Object.entries(files)) mkdirSync(join(dir, f, '..'), { recursive: true }), writeFileSync(join(dir, f), s)
  return dir
}
const tree = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? tree(join(d, e.name)).map((f) => `${e.name}/${f}`) : [e.name])).sort()
const quiet = { log: () => {} }

describe('qatjs add', () => {
  it('lists the components (the shared core is not one)', () => {
    const names = available(join(process.cwd(), 'packages/ui'))
    expect(names).toEqual(expect.arrayContaining(['button', 'dialog', 'menu', 'select', 'table', 'tabs']))
    expect(names.some((n) => n.startsWith('_'))).toBe(false)
  })
  it('copies select with what it builds on (listbox, input, menu’s styles, _core) and the theme; the .qx surface by default', async () => {
    const dir = project({ 'src/main.qx': 'export default function A() { return <p /> }\n' })
    const lines: string[] = []
    await add(dir, ['select'], { log: (s) => lines.push(s) })
    const files = tree(join(dir, 'src/ui'))
    expect(files).toEqual(expect.arrayContaining(['select/select.qx', 'select/select.css', 'listbox/listbox.qx', 'input/input.qx', 'menu/menu.css', '_core/core.ts', '_core/core.css', 'theme/tokens.css', 'theme/fonts.css', 'theme/fonts/inter-latin.woff2']))
    expect(files.some((f) => f.endsWith('.tsx'))).toBe(false)
    // (both numbers: own, what each adds over what it builds on, the gate; and as the app's first component)
    // (<Combobox> is its own folder since 10b B1, D285: `qatjs add combobox`)
    expect(lines.slice(0, 3)).toEqual([
      'qatjs add select: with _core, input, listbox, menu (gzip, qat not counted)',
      expect.stringMatching(/^  Select {11}\d\.\d kB own, \d\.\d kB as the first component$/),
      expect.stringMatching(/^  \d+ copied into src\/ui/),
    ])
    const [own, first] = lines[1].match(/\d\.\d/g)!.map(Number)
    expect(first).toBeGreaterThan(own) // (the sharing: Listbox, the field and the core come once)
    expect(lines.join('\n')).toContain("import 'ui/theme/fonts.css' and 'ui/theme/tokens.css' once")
    // (what it copied compiles where it landed)
    for (const f of files.filter((f) => f.endsWith('.qx'))) {
      const r = compile(readFileSync(join(dir, 'src/ui', f), 'utf8'), { filename: join(dir, 'src/ui', f) })
      expect(r.diagnostics.filter((d) => d.severity === 'error'), f).toEqual([])
    }
  })
  it('a .tsx project gets the .tsx twins; --qx / --tsx choose', async () => {
    const dir = project({ 'src/main.tsx': 'export default function A() { return <p /> }\n' })
    await add(dir, ['button'], quiet)
    expect(tree(join(dir, 'src/ui/button'))).toEqual(['button.css', 'button.tsx'])
    await add(dir, ['link'], { ...quiet, surface: 'qx' })
    expect(tree(join(dir, 'src/ui/link'))).toEqual(['link.css', 'link.qx'])
  })
  it('a file you changed is kept; --update shows the diff; --force replaces it; the same files are left as they are', async () => {
    const dir = project()
    await add(dir, ['button'], quiet)
    const css = join(dir, 'src/ui/button/button.css')
    const original = readFileSync(css, 'utf8')
    writeFileSync(css, original.replace('padding: 0 14px;', 'padding: 0 20px;'))
    const again = await add(dir, ['button'], quiet)
    expect([again.kept, again.copied]).toEqual([['src/ui/button/button.css'], []])
    const shown: string[] = []
    const u = await add(dir, ['button'], { update: true, log: (s) => shown.push(s) })
    expect(u.diffs).toHaveLength(1)
    expect(shown[0]).toContain('-  padding: 0 20px;\n+  padding: 0 14px;')
    await add(dir, ['button'], { ...quiet, force: true })
    expect(readFileSync(css, 'utf8')).toBe(original)
  })
  it('--update on an app with the date pickers of phase-10a: Calendar moved to calendar/, said so, and its new files listed (D285)', async () => {
    const dir = project()
    await add(dir, ['date'], quiet)
    // (the app's copy as it was before 10b B1: Calendar in date.qx, no calendar/ folder — phase-10a's
    // files, byte for byte, as the upgrade fixture keeps them: CI's shallow clone has no tags, 14)
    const old = (f: string) => readFileSync(join(repo, 'packages/toolchain/test/fixtures/upgrade/phase-9-moves/src/ui/date', f), 'utf8')
    for (const f of ['date.qx', 'date.css', 'days.ts']) writeFileSync(join(dir, 'src/ui/date', f), old(f))
    rmSync(join(dir, 'src/ui/calendar'), { recursive: true, force: true })
    const shown: string[] = []
    const u = await add(dir, ['date'], { update: true, log: (s) => shown.push(s) })
    expect(u.moved).toEqual(['Calendar: moved from src/ui/date/date.qx to src/ui/calendar/calendar.qx — import it from there', 'firstDay: moved from src/ui/date/date.qx to src/ui/calendar/calendar.qx — import it from there', 'weeks: moved from src/ui/date/date.qx to src/ui/calendar/calendar.qx — import it from there'])
    expect(shown[0]).toContain('src/ui/calendar/calendar.qx: new in qat/ui (qatjs add date copies it)')
    expect(shown[0]).toContain("+import { Calendar } from '../calendar/calendar.qx'")
  })
  it('an unknown component names the ones there are', async () => {
    await expect(add(project(), ['carousel'], quiet)).rejects.toThrow(/no component carousel \(there are .*button/)
  })
  it('the diff: unified, three lines of context', () => {
    expect(diff('a\nb\nc\nd\ne\nf\ng\nh', 'a\nb\nc\nd\nX\nf\ng\nh', 'f.css').split('\n')).toEqual(['--- f.css (yours)', '+++ f.css (qat/ui)', '@@ 2 @@', ' b', ' c', ' d', '-e', '+X', ' f', ' g', ' h'])
  })
  it('the copies leave no build output', () => {
    expect(existsSync(join(process.cwd(), 'packages/ui/components/dist'))).toBe(false)
  })
})
