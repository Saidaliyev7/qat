// qat/ui passes `qat check` (9b B4): the whole set as an app has it — the gallery, every component
// copied as `qat add` copies it — with zero diagnostics: no unknown class or token in the theme, no
// type error in either surface, no lint.
import { cpSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { checkAll } from '../../language/src'

it('the gallery (all of qat/ui, both surfaces) checks clean', async () => {
  const gallery = join(process.cwd(), 'examples/ui-gallery')
  rmSync(join(gallery, 'src/ui'), { recursive: true, force: true })
  cpSync(join(process.cwd(), 'packages/ui/components'), join(gallery, 'src/ui'), { recursive: true })
  const found = (await checkAll(gallery)).map((d) => `${d.file}:${d.line} ${d.code} ${d.message.split('\n')[0]}`)
  expect(found).toEqual([])
}, 240_000)
