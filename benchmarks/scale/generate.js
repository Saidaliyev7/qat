// The scale app (Phase 5): 1,000 routes and 300 components, about 100,000 lines of .qx, in
// benchmarks/scale/app. Deterministic: the same files on every run. Components form a tree
// (each imports two lower ones); c0 (the header) is shared by every page.
//   node generate.js [--routes 1000] [--components 300]
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const arg = (n, d) => (process.argv.includes(n) ? Number(process.argv[process.argv.indexOf(n) + 1]) : d)
const ROUTES = arg('--routes', 1000)
const COMPONENTS = arg('--components', 300)
const root = join(import.meta.dirname, 'app')
rmSync(root, { recursive: true, force: true })
const files = {}
let lines = 0
const put = (f, text) => ((files[f] = text), (lines += text.split('\n').length))

put('package.json', JSON.stringify({ name: 'scale-app', private: true, type: 'module', dependencies: { qat: '*', '@qat/router': '*', '@qat/store': '*' } }, null, 2) + '\n')
put('tsconfig.json', JSON.stringify({ compilerOptions: { strict: true, jsx: 'preserve', jsxImportSource: 'qat', module: 'esnext', moduleResolution: 'bundler', target: 'es2022', noEmit: true, skipLibCheck: true }, include: ['src'] }, null, 2) + '\n')
put('index.html', '<!doctype html>\n<html lang="en">\n  <head><meta charset="utf-8" /><title>Scale</title><link rel="stylesheet" href="/src/global.css" /></head>\n  <body><div id="app"></div><script type="module" src="/src/main.js"></script></body>\n</html>\n')
put('src/global.css', ':root { --gap: 8px; font-family: system-ui; }\n')
put('src/main.js', "import { render } from 'qat'\nimport routes from './routes.js'\n\nrender(routes, document.getElementById('app'))\n")
put('src/stores/session.js', "import { store } from '@qat/store'\n\nexport const session = store({\n  name: 'session',\n  state: { user: 'Ada', visits: 0 },\n  derived: { greeting: (s) => `Hello, ${s.user}` },\n  actions: {\n    visit(s) {\n      s.visits++\n    },\n  },\n})\n")

const Name = (i) => `C${i}`
for (let i = 0; i < COMPONENTS; i++) {
  const kids = [2 * i + 1, 2 * i + 2].filter((k) => k < COMPONENTS)
  const imports = kids.map((k) => `import ${Name(k)} from './c${k}.qx'`).join('\n')
  const rows = Array.from({ length: 6 }, (_, j) => `      <li class="row" class:odd={${j} % 2 === 1}>\n        <span class="label">{props.label} ${j}</span>\n        <button on:click={() => (count += ${j + 1})}>+${j + 1}</button>\n      </li>`).join('\n')
  put(
    `src/components/c${i}.qx`,
    `// component ${i} of the scale app
${i === 0 ? "import { session } from '../stores/session.js'\n" : ''}${imports}

export interface ${Name(i)}Props {
  label: string
  depth?: number
  items?: { id: number; title: string; done: boolean }[]
}

export default function ${Name(i)}(props: ${Name(i)}Props) {
  let count = state(${i})
  let open = state(${i % 2 === 0})
  let items = state(props.items ?? [{ id: 1, title: 'one', done: false }, { id: 2, title: 'two', done: true }])
  let total = derived(items.filter((x) => !x.done).length + count)
  let title = derived(\`\${props.label} (\${total})\`)
  watch(count, (now, before) => {
    if (now > 1000 && before <= 1000) console.info('${Name(i)} passed 1000')
  })
  function add(title: string) {
    items.push({ id: items.length + 1, title, done: false })
  }
  function toggle(id: number) {
    const item = items.find((x) => x.id === id)
    if (item) item.done = !item.done
  }
  return (
    <section class="c${i}" data-depth={props.depth ?? 0}>
      <header>
        <h3 on:click={() => (open = !open)}>{title}</h3>
        ${i === 0 ? '<p class="greeting">{session.greeting} · {session.visits}</p>' : '<small>{count}</small>'}
      </header>
      {if (open)}
        <ul>
${rows}
        </ul>
        {for (const item of items)}
          <p key={item.id} class:done={item.done} on:click={() => toggle(item.id)}>{item.title}</p>
        {/for}
        <button class="add" on:click={() => add('item ' + items.length)}>Add</button>
      {/if}
${kids.map((k) => `      <${Name(k)} label={props.label + '.${k}'} depth={(props.depth ?? 0) + 1} />`).join('\n')}
    </section>
  )
}

<style>
.c${i} { padding: var(--gap); border-left: 2px solid hsl(${(i * 37) % 360} 50% 60%); }
.row { display: flex; gap: var(--gap); }
.odd { background: #f6f6f6; }
.done { text-decoration: line-through; }
.add { margin-top: var(--gap); }
.label { flex: 1; }
${i === 0 ? '.greeting { color: #555; }\n' : ''}</style>
`,
  )
}

put(
  'src/layouts/main.qx',
  `import Header from '../components/c0.qx'
import routes from '../routes.js'

export default function Main() {
  return (
    <div class="main">
      <nav><a href="/">Home</a> <a href="/p1">Page 1</a> <a href="/p500">Page 500</a></nav>
      {if (routes.pending())}<div class="progress" />{/if}
      <qat-outlet />
    </div>
  )
}

<style>
.main { display: grid; gap: var(--gap); }
.progress { height: 2px; background: #36c; }
</style>
`,
)

for (let i = 0; i < ROUTES; i++) {
  const uses = [0, 1 + (i % (COMPONENTS - 1)), 1 + ((i * 7) % (COMPONENTS - 1))]
  const unique = [...new Set(uses)]
  const cards = Array.from({ length: 10 }, (_, j) => `        <article class="card" class:hot={score > ${j * 10}}>\n          <h4>Card ${j} of page ${i}</h4>\n          <p>{query} · {score + ${j}}</p>\n        </article>`).join('\n')
  put(
    `src/pages/p${i}.qx`,
    `// route ${i} of the scale app
${unique.map((k) => `import ${Name(k)} from '../components/c${k}.qx'`).join('\n')}
import { session } from '../stores/session.js'

export default function Page${i}({ data }: { data: { n: number } }) {
  let query = state('')
  let score = state(data.n)
  let filtered = derived(['a', 'b', 'c', 'd'].filter((x) => x.includes(query)))
  mount(() => session.visit())
  effect(() => {
    document.title = 'Page ${i} · ' + query
  })
  return (
    <main class="page">
      <C0 label="header" />
      <h1>Page ${i}</h1>
      <input bind:value={query} placeholder="filter" />
      <p class="score">score {score} <button on:click={() => score++}>+</button></p>
      <ul>
        {for (const x of filtered)}<li key={x}>{x}</li>{/for}
      </ul>
      <div class="cards">
${cards}
      </div>
${unique.filter((k) => k !== 0).map((k) => `      <${Name(k)} label="p${i}.${k}" />`).join('\n')}
    </main>
  )
}

<style>
.page { max-width: 60rem; }
.cards { display: grid; grid-template-columns: repeat(4, 1fr); gap: var(--gap); }
.card { border: 1px solid #ddd; padding: var(--gap); }
.hot { border-color: #c63; }
.score { font-weight: 600; }
</style>
`,
  )
}

put(
  'src/routes.js',
  `// ${ROUTES} routes, each a split point
import { layout, page, router } from '@qat/router'

export default router({
  '/': layout('./layouts/main.qx', {
    '/': page('./pages/p0.qx', { load: () => ({ n: 0 }) }),
${Array.from({ length: ROUTES }, (_, i) => `    '/p${i}': page('./pages/p${i}.qx', { load: () => ({ n: ${i} }) }),`).join('\n')}
  }),
})
`,
)

for (const [f, text] of Object.entries(files)) {
  mkdirSync(join(root, f, '..'), { recursive: true })
  writeFileSync(join(root, f), text)
}
console.log(`scale app: ${Object.keys(files).length} files, ${lines.toLocaleString('en')} lines (${ROUTES} routes, ${COMPONENTS} components) → ${root}`)
