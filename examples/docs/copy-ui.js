// qat/ui is installed by copy: this copies every component of @qat/ui into src/ui/ (as `qat add`
// does), so the docs show exactly what an app gets — and are built on it. plugins/docs.js runs it
// when it loads (qat dev, qat compress); `qat check` does not load plugins, so CI runs it first.
import { cpSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export function copyUI() {
  const from = fileURLToPath(import.meta.resolve('@qat/ui/package.json').replace(/package\.json$/, 'components'))
  const to = fileURLToPath(new URL('src/ui', import.meta.url))
  rmSync(to, { recursive: true, force: true })
  // (VirtualList has no page: it is a building block, not one of the set's elements)
  cpSync(from, to, { recursive: true, filter: (f) => !f.endsWith('virtual-list.qx') })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) copyUI()
