// The sample workspace suite.cjs drives (shared by run.mjs and test/vsix/install.mjs).
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const FILES = {
  'card.qx': `export default function Card({ title }: { title: string }) {\n  let emit = emits<{ pick: number }>()\n  return <h2 on:click={() => emit('pick', 1)}>{title}</h2>\n}\n`,
  'app.qx': `import Card from './card.qx'\nexport default function App() {\n  let count = state(0)\n  let label: string = count\n  return <div className="box" on:click={() => count++}><Card title="x" />{cou}</div>\n}\n`,
  'main.tsx': `import Card from './card.qx'\nexport const view = <Card title="x" on:pick={(n) => n.toFixed()} />\nexport const bad = <Card title={1} />\n`,
  'grammar.qx': `export default function G() {\n  let n = state(0)\n  let d = derived(n * 2)\n  let ok = state(true)\n  return <form on:click|prevent={() => n++}>\n    {if (ok)}<input bind:value={n} class:on={ok} />{/if}\n    {for (const x of [1])}<b>{x}</b>{/for}\n  </form>\n}\n<style>\nb { color: red }\n</style>\n`,
  'index.html': `<link rel="stylesheet" href="/global.css"><script type="module" src="/main.js"></script>`,
  'global.css': `:root { --brand: red; }\n.btn { padding: 4px; }\n.btn-primary { color: var(--brand); }\n`,
  'styled.qx': `export default function S() {\n  return <p class="btn ">x</p>\n}\n<style>\n.note { color: var(--b) }\n</style>\n`,
  'tsconfig.json': JSON.stringify({ compilerOptions: { strict: true, jsx: 'preserve', jsxImportSource: '@qatjs/core', module: 'esnext', moduleResolution: 'bundler', noEmit: true, skipLibCheck: true } }),
}

/** the workspace in `dir` (emptied first), with `qat` (its jsxImportSource) linked from `@qatjs/core` */
export function writeWorkspace(dir, qat) {
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(join(dir, 'node_modules'), { recursive: true })
  symlinkSync(qat, join(dir, 'node_modules/qat'))
  for (const [f, src] of Object.entries(FILES)) writeFileSync(join(dir, f), src)
}

// the environment without the parent editor's VSCODE_* and ELECTRON_* variables, which would attach to that instance
export const cleanEnv = (extra = {}) => ({ ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(VSCODE_|ELECTRON_)/.test(k))), ...extra })
