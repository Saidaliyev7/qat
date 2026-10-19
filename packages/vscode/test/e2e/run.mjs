// End-to-end in a real VS Code: an isolated instance (its own user-data and extensions dirs, so the
// user's VS Code is untouched) with this extension in development mode.
// usage: node test/e2e/run.mjs [path to the VS Code executable]
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const ext = join(here, '../..')
const code = process.argv[2] ?? process.env.VSCODE_EXECUTABLE ?? '/Applications/Visual Studio Code.app/Contents/MacOS/Code'
const ws = join(here, '.workspace')
const tmp = join(process.env.TMPDIR ?? tmpdir(), 'qat-vscode-e2e')
rmSync(ws, { recursive: true, force: true })
rmSync(tmp, { recursive: true, force: true })
mkdirSync(join(ws, 'node_modules'), { recursive: true })
mkdirSync(tmp, { recursive: true })
symlinkSync(join(ext, 'node_modules/qat'), join(ws, 'node_modules/qat'))
const files = {
  'card.qx': `export default function Card({ title }: { title: string }) {\n  let emit = emits<{ pick: number }>()\n  return <h2 on:click={() => emit('pick', 1)}>{title}</h2>\n}\n`,
  'app.qx': `import Card from './card.qx'\nexport default function App() {\n  let count = state(0)\n  let label: string = count\n  return <div className="box" on:click={() => count++}><Card title="x" />{cou}</div>\n}\n`,
  'main.tsx': `import Card from './card.qx'\nexport const view = <Card title="x" on:pick={(n) => n.toFixed()} />\nexport const bad = <Card title={1} />\n`,
  'grammar.qx': `export default function G() {\n  let n = state(0)\n  let d = derived(n * 2)\n  let ok = state(true)\n  return <form on:click|prevent={() => n++}>\n    {if (ok)}<input bind:value={n} class:on={ok} />{/if}\n    {for (const x of [1])}<b>{x}</b>{/for}\n  </form>\n}\n<style>\nb { color: red }\n</style>\n`,
  'index.html': `<link rel="stylesheet" href="/global.css"><script type="module" src="/main.js"></script>`,
  'global.css': `:root { --brand: red; }\n.btn { padding: 4px; }\n.btn-primary { color: var(--brand); }\n`,
  'styled.qx': `export default function S() {\n  return <p class="btn ">x</p>\n}\n<style>\n.note { color: var(--b) }\n</style>\n`,
  'tsconfig.json': JSON.stringify({ compilerOptions: { strict: true, jsx: 'preserve', jsxImportSource: 'qat', module: 'esnext', moduleResolution: 'bundler', noEmit: true, skipLibCheck: true } }),
}
for (const [f, src] of Object.entries(files)) writeFileSync(join(ws, f), src)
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
  // without the parent editor's VSCODE_*/ELECTRON_* variables, which would attach to that instance
  { env: { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(VSCODE_|ELECTRON_)/.test(k))), QAT_E2E_OUT: out }, stdio: 'inherit', timeout: 180_000 },
)
console.log('exit', r.status, r.error ?? '')
console.log(readFileSync(out, 'utf8'))
