// The styles qatjs check reads (9b B4): a stylesheet any module of the page imports is global — a
// component's own `import './card.css'`, through the import graph — and a project stylesheet's
// `var(--name)` must name a custom property some stylesheet declares (or carry a fallback).
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkAll, globalStylesheets } from '../src'

const dir = join(process.cwd(), 'packages/language/test/.styles-graph')
const files: Record<string, string> = {
  'package.json': '{ "name": "styles-graph", "private": true }\n',
  'index.html': '<!doctype html><html lang="en"><body><script type="module" src="/src/main.js"></script></body></html>\n',
  'src/main.js': "import './theme.css'\nimport App from './app.qx'\nexport default App\n",
  'src/theme.css': ':root { --accent: #0a66c2; }\n',
  'src/app.qx': "import Card from './ui/card.qx'\nexport default function App() { return <main class=\"page\"><Card /></main> }\n",
  'src/ui/card.qx': "import './card.css'\nexport default function Card() { return <article class=\"card card-title missing\">x</article> }\n",
  'src/ui/card.css': '.card { color: var(--accent); border-color: var(--line, #ccc); background: var(--nowhere); --local: 1px; padding: var(--local); }\n.card-title { }\n.page { }\n',
  // (a copy nothing imports: its own stylesheet is not the page's, but it is the copy's)
  'src/ui/toggle.qx': "import './toggle.css'\nexport default function Toggle() { return <span class=\"toggle gone card\">x</span> }\n",
  'src/ui/toggle.css': '.toggle { }\n',
}
rmSync(dir, { recursive: true, force: true })
for (const [f, text] of Object.entries(files)) {
  mkdirSync(join(dir, f, '..'), { recursive: true })
  writeFileSync(join(dir, f), text)
}

describe('styles through the import graph; tokens in stylesheets', () => {
  it('a component’s own stylesheet is global: found through the modules the page imports', () => {
    expect([...globalStylesheets(dir).keys()].map((f) => f.slice(dir.length + 1).replaceAll('\\', '/'))).toEqual(['src/theme.css', 'src/ui/card.css'])
  })
  it('qatjs check: the component’s classes are known (one is not); an undeclared token without a fallback is QX-TOKEN-UNKNOWN', async () => {
    const d = (await checkAll(dir)).filter((x) => x.code.startsWith('QX-'))
    expect(d.map((x) => `${x.file} ${x.code} ${x.message}`)).toEqual([
      'src/ui/card.css QX-TOKEN-UNKNOWN `--nowhere` is declared neither in this file nor in the project’s stylesheets',
      'src/ui/card.qx QX-CLASS-UNKNOWN The class `missing` is defined by no rule here, in the global stylesheets or in Tailwind',
      'src/ui/toggle.qx QX-CLASS-UNKNOWN The class `gone` is defined by no rule here, in the global stylesheets or in Tailwind',
    ])
  })
  it('a module no page imports is checked against what it imports itself, and the global ones; its stylesheet stays out of the page’s (11b, D299)', () => {
    expect([...globalStylesheets(dir).keys()].map((f) => f.slice(dir.length + 1).replaceAll('\\', '/'))).not.toContain('src/ui/toggle.css')
  })
})
