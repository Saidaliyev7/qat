// What `qatjs migrate` says of package.json afterwards (D375): it read `<dir>/package.json` alone
// and looked for a dependency called `qat`, the name before 0.9 — so after a migration of a folder
// of an app that lists @qatjs/core it said "it lists no qat".
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { packageNote } from '../src/migrate.js'

const root = join(process.cwd(), 'packages/toolchain/test/.out/migrate-note')
const app = (deps: Record<string, string>) => {
  rmSync(root, { recursive: true, force: true })
  mkdirSync(join(root, 'src/pages'), { recursive: true })
  writeFileSync(join(root, 'package.json'), JSON.stringify({ name: 'note', dependencies: deps }))
}

describe('qatjs migrate: the note about package.json', () => {
  it('an app that lists @qatjs/core: nothing, from its root and from a folder of it', () => {
    app({ '@qatjs/core': '^0.9.0' })
    expect(packageNote(root)).toBeNull()
    expect(packageNote(join(root, 'src'))).toBeNull()
    expect(packageNote(join(root, 'src/pages'))).toBeNull()
  })
  it('an app that does not: said, with the app’s folder in the command — also from a folder of it', () => {
    app({ react: '19.2.0' })
    for (const dir of [root, join(root, 'src')]) {
      const note = packageNote(dir)!
      expect(note).toContain('it lists no @qatjs/core')
      expect(note).toMatch(/qatjs migrate \S*migrate-note --write-package/)
    }
  })
})
