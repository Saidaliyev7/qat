// The TypeScript of a CI job (D232): the TS 6 and TS 7 jobs run the same steps, and this is the
// one difference. `node scripts/ci/use-typescript.mjs 7` points the workspace's TypeScript (the
// root's node_modules/typescript: `tsc` in `pnpm typecheck`, and what every app the tests make
// resolves) and each example's at TypeScript 7.0.2 — the copy the
// lockfile already pins for @qatjs/language (`typescript-7`): nothing is downloaded, package.json and
// the lockfile stay as they are. `… 6` puts the TypeScript 6 links back (the job's own install
// has them; locally, after a `7`).
//
// Not switched: the packages' own links (@qatjs/language, the TypeScript and Prettier plugins). There
// TypeScript is a library — the classic API that Volar, tsserver and the editor support are built
// on, which TypeScript 7 does not have; what TS 7 changes is the project's checker (`qatjs check`
// resolves the project's TypeScript and takes the native path, D121).
import { existsSync, lstatSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, rmdirSync, symlinkSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'

const repo = join(import.meta.dirname, '../..')
const want = process.argv[2]
if (want !== '6' && want !== '7') throw new Error('usage: node scripts/ci/use-typescript.mjs 6|7')
const ts7 = realpathSync(join(repo, 'packages/language/node_modules/typescript-7'))

/** the workspace's and each example's node_modules/typescript */
const dirs = [repo, ...['examples'].flatMap((d) => readdirSync(join(repo, d), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => join(repo, d, e.name)))]
const links = dirs.map((d) => join(d, 'node_modules/typescript')).filter((l) => existsSync(l) || existsSync(l + '.ts6'))

const unlink = (/** @type {string} */ p) => {
  try {
    unlinkSync(p)
  } catch {
    rmdirSync(p)
  }
}
let n = 0
for (const link of links) {
  const saved = link + '.ts6'
  if (want === '7') {
    if (existsSync(saved)) continue // (already switched)
    renameSync(link, saved)
    symlinkSync(ts7, link, process.platform === 'win32' ? 'junction' : 'dir')
  } else {
    if (!existsSync(saved)) continue
    if (lstatSync(link, { throwIfNoEntry: false })) lstatSync(link).isSymbolicLink() || process.platform === 'win32' ? unlink(link) : rmSync(link, { recursive: true })
    renameSync(saved, link)
  }
  n++
}
// (every link must now resolve the version asked for)
for (const link of links) {
  const v = JSON.parse(readFileSync(join(link, 'package.json'), 'utf8')).version
  if (!v.startsWith(want + '.')) throw new Error(`use-typescript: ${link} is TypeScript ${v}, not ${want}`)
}
console.log(`TypeScript ${want}: ${n} link${n === 1 ? '' : 's'} switched, ${links.length} checked${n ? '' : ' (already)'}`)
