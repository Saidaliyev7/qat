// LSP completion latency in a real VS Code (Phase 5 scale test): an isolated instance with the
// qat extension, a 2,000-line .qx, completions timed after edits. Prints and saves the numbers.
//   node vscode.mjs [path to the VS Code executable]
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const here = import.meta.dirname
const ext = join(here, '../../packages/vscode')
const code = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? process.env.VSCODE_EXECUTABLE ?? '/Users/saidaliyev/Desktop/Visual Studio Code.app/Contents/MacOS/Code'
const ws = join(here, 'app-vscode')
const tmp = join(process.env.TMPDIR ?? tmpdir(), 'qat-vscode-scale')
rmSync(ws, { recursive: true, force: true })
rmSync(tmp, { recursive: true, force: true })
mkdirSync(join(ws, 'node_modules'), { recursive: true })
mkdirSync(tmp, { recursive: true })
symlinkSync(join(ext, 'node_modules/qat'), join(ws, 'node_modules/qat'))

// one component of about 2,000 lines: 120 sections, each with state, a handler and markup
const sections = Array.from({ length: 145 }, (_, i) => ({
  setup: `  let count${i} = state(${i})\n  let label${i} = derived(\`section ${i}: \${count${i}}\`)\n  function bump${i}(by: number) {\n    count${i} += by\n  }\n`,
  view: `      <section class="s">\n        <h3>{label${i}}</h3>\n        <button on:click={() => bump${i}(1)}>+1</button>\n        <button on:click={() => bump${i}(10)}>+10</button>\n        {if (count${i} > 100)}<p class="big">{count${i}} is big</p>{/if}\n        <ul>\n          {for (const x of [1, 2, 3])}<li key={x}>{x * count${i}}</li>{/for}\n        </ul>\n      </section>\n`,
}))
const big = `export default function Big({ title }: { title: string }) {\n${sections.map((s) => s.setup).join('')}  let total = derived(${sections.map((_, i) => `count${i}`).join(' + ')})\n  return (\n    <main>\n      <h1>{title} {total}</h1>\n${sections.map((s) => s.view).join('')}      <footer>{cou}</footer>\n    </main>\n  )\n}\n\n<style>\n.s { padding: 4px; }\n.big { color: red; }\n</style>\n`
writeFileSync(join(ws, 'big.qx'), big)
writeFileSync(join(ws, 'tsconfig.json'), JSON.stringify({ compilerOptions: { strict: true, jsx: 'preserve', jsxImportSource: '@qatjs/core', module: 'esnext', moduleResolution: 'bundler', noEmit: true, skipLibCheck: true } }))
const lines = big.split('\n').length
// inlay hints (D138) on, as VS Code's default, or off (`node vscode.mjs --no-inlay`): the difference is their cost
const inlay = !process.argv.includes('--no-inlay')
mkdirSync(join(tmp, 'user/User'), { recursive: true })
writeFileSync(join(tmp, 'user/User/settings.json'), JSON.stringify({ 'editor.inlayHints.enabled': inlay ? 'on' : 'off' }))
const out = join(tmp, 'result.json')
const r = spawnSync(
  code,
  ['--extensionDevelopmentPath=' + ext, '--extensionTestsPath=' + join(here, 'vscode-suite.cjs'), '--user-data-dir=' + join(tmp, 'user'), '--extensions-dir=' + join(tmp, 'extensions'), '--disable-workspace-trust', '--skip-welcome', '--skip-release-notes', '--new-window', ws],
  { env: { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(VSCODE_|ELECTRON_)/.test(k))), QAT_E2E_OUT: out }, stdio: 'inherit', timeout: 300_000 },
)
const result = { lines, inlayHints: inlay, ...JSON.parse(readFileSync(out, 'utf8')) }
console.log('exit', r.status, JSON.stringify(result, null, 2))
mkdirSync(join(here, 'results'), { recursive: true })
writeFileSync(join(here, `results/vscode-latest${inlay ? '' : '-no-inlay'}.json`), JSON.stringify(result, null, 2) + '\n')
