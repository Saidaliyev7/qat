// Packs every publishable package (packages/*, not `private`) with `pnpm pack` into
// release/<version>/ (D116). `pnpm pack` writes `workspace:*` dependencies as the versions the
// workspace packages have, so with --set-version every package gets <version> first (CI does this
// on its own checkout; locally, leave it off and the tarballs carry the versions in the tree).
//
//   node scripts/release-pack.mjs <version> [--set-version] [--out <dir>]
//
// Prints the tarballs written, one per line. Nothing is published: release.yml does that.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const repo = join(import.meta.dirname, '..')
const args = process.argv.slice(2)
const version = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--out')
if (!version || !/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(version)) {
  console.error('usage: node scripts/release-pack.mjs <version> [--set-version] [--out <dir>]  (a semver version, e.g. 0.9.0-next)')
  process.exit(2)
}
const out = resolve(args.includes('--out') ? args[args.indexOf('--out') + 1] : join(repo, 'release', version))

const packages = readdirSync(join(repo, 'packages'), { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => ({ dir: join(repo, 'packages', e.name), file: join(repo, 'packages', e.name, 'package.json') }))
  .filter((p) => {
    try {
      return !JSON.parse(readFileSync(p.file, 'utf8')).private
    } catch {
      return false
    }
  })

if (args.includes('--set-version'))
  for (const p of packages) {
    const pkg = JSON.parse(readFileSync(p.file, 'utf8'))
    pkg.version = version
    writeFileSync(p.file, JSON.stringify(pkg, null, 2) + '\n')
  }

rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
// (pnpm is pnpm.cmd on Windows: through the shell there)
for (const p of packages) execFileSync('pnpm', ['pack', '--pack-destination', out], { cwd: p.dir, stdio: ['ignore', 'ignore', 'inherit'], shell: process.platform === 'win32' })
const tarballs = readdirSync(out).filter((f) => f.endsWith('.tgz')).sort()
if (tarballs.length !== packages.length) throw new Error(`release-pack: ${packages.length} packages, ${tarballs.length} tarballs in ${out}`)
for (const t of tarballs) console.log(join(out, t))
