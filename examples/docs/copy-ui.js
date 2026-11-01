// qat/ui is installed by copy: this copies every component of @qat/ui into src/ui/ (as `qat add`
// does), so the docs show exactly what an app gets — and are built on it. plugins/docs.js runs it
// when it loads (qat dev, qat compress); `qat check` does not load plugins, so CI runs it first.
import { cpSync, renameSync, rmSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export function copyUI() {
  const from = fileURLToPath(import.meta.resolve('@qat/ui/package.json').replace(/package\.json$/, 'components'))
  const to = fileURLToPath(new URL('src/ui', import.meta.url))
  // (copied apart, then swapped in: two processes loading the plugin at once — the docs' test files
  // do — each removed what the other was copying, EEXIST. A swap that finds another's copy in place
  // leaves it: the same files — 14)
  const fresh = `${to}.${process.pid}-${Math.random().toString(36).slice(2)}`
  // (VirtualList has no page: it is a building block, not one of the set's elements)
  cpSync(from, fresh, { recursive: true, filter: (f) => !f.endsWith('virtual-list.qx') })
  const old = `${fresh}.old`
  try {
    renameSync(to, old)
  } catch {}
  try {
    renameSync(fresh, to)
  } catch {
    rmSync(fresh, { recursive: true, force: true })
  }
  rmSync(old, { recursive: true, force: true })
}

if (process.argv[1] === fileURLToPath(import.meta.url)) copyUI()
