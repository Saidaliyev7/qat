// qat/ui passes `qatjs check` (9b B4): the whole set as an app has it — the gallery, every component
// copied as `qatjs add` copies it — with zero diagnostics: no unknown class or token in the theme, no
// type error in either surface, no lint. (In a copy of the gallery under test/.out: the gallery's own
// src/ui is read by other suites while this one runs.)
import { cpSync, mkdirSync, rmSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { checkAll } from '../../language/src'
const STARTED = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

it('the gallery (all of qat/ui, both surfaces) checks clean', async () => {
  const gallery = join(process.cwd(), 'examples/ui-gallery')
  const copy = join(process.cwd(), 'packages/ui/test/.out', `gallery-check-${process.pid}-${STARTED}`)
  rmSync(copy, { recursive: true, force: true })
  mkdirSync(copy, { recursive: true })
  for (const f of ['package.json', 'index.html', 'env.d.ts', 'src']) cpSync(join(gallery, f), join(copy, f), { recursive: true, filter: (s) => !s.includes(join('src', 'ui')) })
  cpSync(join(process.cwd(), 'packages/ui/components'), join(copy, 'src/ui'), { recursive: true })
  symlinkSync(join(gallery, 'node_modules'), join(copy, 'node_modules'), 'dir')
  const found = (await checkAll(copy)).map((d) => `${d.file}:${d.line} ${d.code} ${d.message.split('\n')[0]}`)
  rmSync(copy, { recursive: true, force: true })
  expect(found).toEqual([])
}, 240_000)
