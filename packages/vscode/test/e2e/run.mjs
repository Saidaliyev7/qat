// The e2e suite in a real VS Code: an isolated instance (its own user-data and extensions dirs, so the
// user's VS Code is untouched) with this extension in development mode.
// usage: node test/e2e/run.mjs [path to the VS Code executable]
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { cleanEnv, writeWorkspace } from './workspace.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const ext = join(here, '../..')
const code = process.argv[2] ?? process.env.VSCODE_EXECUTABLE ?? '/Applications/Visual Studio Code.app/Contents/MacOS/Code'
const ws = join(here, '.workspace')
const tmp = join(process.env.TMPDIR ?? tmpdir(), 'qat-vscode-e2e')
rmSync(tmp, { recursive: true, force: true })
mkdirSync(tmp, { recursive: true })
writeWorkspace(ws, join(ext, 'node_modules/qat'))
const out = join(tmp, 'result.json')
const r = spawnSync(
  code,
  [
    '--extensionDevelopmentPath=' + ext,
    '--extensionTestsPath=' + join(here, 'suite.cjs'),
    '--user-data-dir=' + join(tmp, 'user'),
    '--extensions-dir=' + join(tmp, 'extensions'),
    '--disable-workspace-trust',
    '--skip-welcome',
    '--skip-release-notes',
    '--new-window',
    ws,
  ],
  { env: cleanEnv({ QAT_E2E_OUT: out }), stdio: 'inherit', timeout: 180_000 },
)
console.log('exit', r.status, r.error ?? '')
console.log(readFileSync(out, 'utf8'))
// (what the run must show: it printed its result and passed whatever that was, D347)
const result = JSON.parse(readFileSync(out, 'utf8'))
const failed = [
  result.error && `the suite threw: ${result.error}`,
  !result.completion?.includes('count') && 'no completion of a state in an expression',
  result.completionInternals?.length && `the shadow's names are completed: ${result.completionInternals}`,
  JSON.stringify(result.completionEvents) !== '["click","outside","swipe:left"]' && `after on: the events, and only them: ${JSON.stringify(result.completionEvents)}`,
  !result.classCompletion?.includes('btn-primary') && 'no class completion',
  !result.classHover && 'no class hover',
  !result.diagnostics?.some((d) => /QX-REACT-ATTR/.test(d)) && 'no compiler diagnostic in the editor',
].filter(Boolean)
if (failed.length) {
  console.error('vscode e2e failed:\n  ' + failed.join('\n  '))
  process.exitCode = 1
}
