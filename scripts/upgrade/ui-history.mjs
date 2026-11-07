// qat/ui's released files, by hash (11b B1, D299): `qatjs upgrade` replaces a copied file only when it
// is byte for byte one qat/ui shipped — a copy nobody changed. This writes, for every file a `qatjs add`
// copies (components/<folder>/<file>, theme/<file>), the sha256 of each version of it at every
// release tag (phase-9b on, when qat/ui began, and v*), with the first tag that had it.
//
//   node scripts/upgrade/ui-history.mjs [--check]     (--check: fail if the file is not current)
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '../..')
const out = join(root, 'packages/toolchain/upgrade-ui.json')
const git = (/** @type {string[]} */ args, /** @type {any} */ o = {}) => execFileSync('git', args, { cwd: root, maxBuffer: 1 << 28, ...o })
const order = (/** @type {string} */ t) => t.replace(/^phase-(\d+)([a-z]?)$/, (_, n, x) => `p${n.padStart(3, '0')}${x || '0'}`)
const tags = String(git(['tag', '--list', 'phase-*', 'v*'], { encoding: 'utf8' }))
  .split('\n')
  .filter(Boolean)
  // (qat/ui's components came in 9b: earlier tags had none)
  .filter((t) => String(git(['ls-tree', '-r', '--name-only', t, 'packages/ui/components'], { encoding: 'utf8' })).trim())
  .sort((a, b) => Number(String(git(['log', '-1', '--format=%ct', a], { encoding: 'utf8' }))) - Number(String(git(['log', '-1', '--format=%ct', b], { encoding: 'utf8' }))) || order(a).localeCompare(order(b)))
/** @type {Record<string, Record<string, string>>} */
const files = {}
for (const tag of tags) {
  const list = String(git(['ls-tree', '-r', 'HEAD' === tag ? 'HEAD' : tag, '--', 'packages/ui/components', 'packages/ui/theme'], { encoding: 'utf8' })).split('\n').filter(Boolean)
  for (const line of list) {
    const [meta, path] = line.split('\t')
    const blob = meta.split(' ')[2]
    const rel = path.replace(/^packages\/ui\/components\//, '').replace(/^packages\/ui\//, '')
    // (what `qatjs add` never copies: the theme's scripts)
    if (rel.startsWith('theme/') && rel.endsWith('.js')) continue
    const sha = createHash('sha256').update(git(['cat-file', 'blob', blob])).digest('hex')
    ;(files[rel] ??= {})[sha] ??= tag
  }
}
const sorted = Object.fromEntries(Object.keys(files).sort().map((k) => [k, files[k]]))
const text = JSON.stringify({ $comment: 'Written by scripts/upgrade/ui-history.mjs: each file qatjs add copies, the sha256 of every version a release tag had, and that tag. qatjs upgrade replaces only a copy that is one of them.', tags, files: sorted }, null, 1) + '\n'
if (process.argv.includes('--check')) {
  const now = readFileSync(out, 'utf8')
  if (now !== text) (console.error('packages/toolchain/upgrade-ui.json is not current: node scripts/upgrade/ui-history.mjs'), process.exit(1))
  console.log(`upgrade-ui.json: current (${tags.length} tags, ${Object.keys(files).length} files)`)
} else {
  writeFileSync(out, text)
  console.log(`upgrade-ui.json: ${tags.length} tags, ${Object.keys(files).length} files`)
}
