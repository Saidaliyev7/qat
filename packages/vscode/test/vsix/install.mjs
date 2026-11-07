// `pnpm -C packages/vscode vsix:test` (after `vsix`): the .vsix in a clean VS Code. It downloads
// VS Code (stable, cached in packages/vscode/.vscode-test), then, with fresh extensions and user-data
// folders that nothing else uses:
//   1. code --install-extension dist/qat-vscode-<version>.vsix, and --list-extensions
//   2. the installed files are the bundle (no symlink, nothing resolved from this repository)
//   3. the e2e suite (test/e2e/suite.cjs) on its sample workspace, with the *installed* extension
//      (a runner extension with no code of its own is the development path the suite needs)
// Nothing is published; only VS Code is downloaded.
import { spawnSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { downloadAndUnzipVSCode, resolveCliPathFromVSCodeExecutablePath } from '@vscode/test-electron'
import { cleanEnv, writeWorkspace } from '../e2e/workspace.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const ext = join(here, '../..')
const pkg = JSON.parse(readFileSync(join(ext, 'package.json'), 'utf8'))
const vsix = join(ext, 'dist', `${pkg.name}-${pkg.version}.vsix`)
const id = `${pkg.publisher}.${pkg.name}`
if (!existsSync(vsix)) throw new Error(`no ${vsix}: run pnpm -C packages/vscode vsix first`)

let failed = false
const check = (ok, what) => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`)
  if (!ok) failed = true
}

const exe = await downloadAndUnzipVSCode({ version: 'stable', cachePath: join(ext, '.vscode-test') })
const cli = resolveCliPathFromVSCodeExecutablePath(exe)
const tmp = mkdtempSync(join(tmpdir(), 'qat-vsix-'))
const extensions = join(tmp, 'extensions')
const user = join(tmp, 'user')
mkdirSync(extensions)
mkdirSync(user)
const code = (...args) => {
  const r = spawnSync(cli, [...args, '--extensions-dir', extensions, '--user-data-dir', user], { encoding: 'utf8', env: cleanEnv(), shell: process.platform === 'win32' })
  return { status: r.status, out: (r.stdout + r.stderr).trim() }
}

try {
  console.log(`VS Code: ${exe}`)
  console.log(`clean folders: ${tmp}\n`)
  console.log(`$ code --version\n${code('--version').out}\n`)
  console.log(`$ code --list-extensions (before)\n${code('--list-extensions').out || '(none)'}\n`)

  // 1. install and list
  const install = code('--install-extension', vsix)
  console.log(`$ code --install-extension ${vsix}\n${install.out}\n`)
  check(install.status === 0, 'installs (exit 0)')
  const list = code('--list-extensions', '--show-versions')
  console.log(`$ code --list-extensions --show-versions\n${list.out}\n`)
  check(list.out.split('\n').includes(`${id}@${pkg.version}`), `lists ${id}@${pkg.version}`)

  // 2. what was installed
  const dir = readdirSync(extensions).find((d) => d.startsWith(id + '-'))
  check(!!dir, `installed into ${dir}`)
  const root = join(extensions, dir ?? '')
  for (const f of ['dist/extension.cjs', 'dist/server/server.mjs', 'dist/types/qx-env.d.ts', 'syntaxes/qat.tmLanguage.json', 'node_modules/oxc-parser/package.json', 'node_modules/@qatjs/typescript-plugin/index.cjs', 'node_modules/@qatjs/compiler/types/qx-env.d.ts'])
    check(existsSync(join(root, f)) && !lstatSync(join(root, f)).isSymbolicLink(), f)
  // oxc-parser and its native binding load from the installed folder
  const parse = spawnSync(process.execPath, ['--input-type=module', '-e', `import { parseSync } from ${JSON.stringify(join(root, 'node_modules/oxc-parser/src-js/index.js'))}; console.log(parseSync('a.tsx', 'const a = <b />').program.body.length)`], { encoding: 'utf8' })
  check(parse.stdout.trim() === '1', 'the installed oxc-parser parses (native binding)')

  // 3. the editor features, from the installed extension
  const ws = join(tmp, 'workspace')
  writeWorkspace(ws, join(ext, 'node_modules/qat'))
  const runner = join(tmp, 'runner')
  mkdirSync(runner)
  writeFileSync(join(runner, 'package.json'), JSON.stringify({ name: 'qat-vsix-runner', publisher: 'test', version: '0.0.0', engines: { vscode: '*' } }))
  const result = join(tmp, 'result.json')
  const run = spawnSync(
    exe,
    [
      '--extensionDevelopmentPath=' + runner,
      '--extensionTestsPath=' + join(ext, 'test/e2e/suite.cjs'),
      '--extensions-dir=' + extensions,
      '--user-data-dir=' + join(tmp, 'user-e2e'),
      '--disable-workspace-trust',
      '--skip-welcome',
      '--skip-release-notes',
      '--new-window',
      ws,
    ],
    { env: cleanEnv({ QAT_E2E_OUT: result }), encoding: 'utf8', timeout: 240_000 },
  )
  const features = existsSync(result) ? JSON.parse(readFileSync(result, 'utf8')) : { error: `no result (exit ${run.status})\n${run.stderr}` }
  console.log(`\neditor features from the installed extension:\n${JSON.stringify(features, null, 2)}\n`)
  check(!features.error, 'the e2e suite ran')
  check(features.languageId === 'qat', '.qx is the qat language')
  check(features.diagnostics?.some((d) => d.includes('QX-REACT-ATTR')), 'compiler diagnostics from the bundled server')
  check(features.diagnostics?.some((d) => /^\d+:\d+ \d+ /.test(d)), 'TypeScript diagnostics from the bundled server')
  check(features.codeActions?.length > 0, 'fix-its as code actions')
  check(features.definitionFromTsx?.some((l) => l.startsWith('card.qx')), '.tsx → .qx definition through the bundled TypeScript plugin')
  check(features.grammar?.blockIf?.includes('keyword.control.conditional.qat'), 'the grammar')
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
console.log(failed ? '\nvsix:test FAILED' : '\nvsix:test passed')
process.exitCode = failed ? 1 : 0
