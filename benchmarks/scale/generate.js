// The scale app (Phase 5): 1,000 routes and 300 components, about 100,000 lines of .qx, in
// benchmarks/scale/app. Deterministic: the same files on every run. Components form a tree
// (each imports two lower ones); c0 (the header) is shared by every page.
//   node generate.js [--routes 1000] [--components 300] [--ssr] [--out app]
// --ssr (Phase 7b, SSR at scale): the same app plus what measure-ssr.js needs — a mark at the app's
// first script, a `.search` input, prioritized copies of a route (`/r/…`, `resume: ['.search']`),
// and the largest route by data: `/big` (2,000 rows of route data) and `/big/fixed` (the remedy
// QX-RESUME-LARGE-SEED suggests: 100 rows of route data, the rest a `stream: 'deferred'` load whose
// data is already resolved when the page renders, so it is seeded, not streamed) and `/big/async`
// (the same rows, the deferred load resolving after a timer: still pending when the page is
// written, so it streams).
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const arg = (n, d) => (process.argv.includes(n) ? Number(process.argv[process.argv.indexOf(n) + 1]) : d)
const ROUTES = arg('--routes', 1000)
const COMPONENTS = arg('--components', 300)
const SSR = process.argv.includes('--ssr')
// (--out <name>: another folder here, e.g. a smaller copy for a test; it resolves this folder's packages)
const root = join(import.meta.dirname, process.argv.includes('--out') ? process.argv[process.argv.indexOf('--out') + 1] : 'app')
rmSync(root, { recursive: true, force: true })
const files = {}
let lines = 0
const put = (f, text) => ((files[f] = text), (lines += text.split('\n').length))

put('package.json', JSON.stringify({ name: 'scale-app', private: true, type: 'module', dependencies: { '@qatjs/core': '*', '@qatjs/router': '*', '@qatjs/store': '*', ...(SSR ? { '@qatjs/load': '*' } : {}) } }, null, 2) + '\n')
put('tsconfig.json', JSON.stringify({ compilerOptions: { strict: true, jsx: 'preserve', jsxImportSource: '@qatjs/core', module: 'esnext', moduleResolution: 'bundler', target: 'es2022', noEmit: true, skipLibCheck: true }, include: ['src'] }, null, 2) + '\n')
put('index.html', '<!doctype html>\n<html lang="en">\n  <head><meta charset="utf-8" /><title>Scale</title><link rel="stylesheet" href="/src/global.css" /></head>\n  <body><div id="app"></div><script type="module" src="/src/main.js"></script></body>\n</html>\n')
put('src/global.css', ':root { --gap: 8px; font-family: system-ui; }\n')
put('src/main.js', "import { render } from '@qatjs/core'\nimport routes from './routes.js'\n\n" + (SSR ? "performance.mark('qat:main')\n" : '') + "render(routes, document.getElementById('app'))\n")
put('src/stores/session.js', "import { store } from '@qatjs/store'\n\nexport const session = store({\n  name: 'session',\n  state: { user: 'Ada', visits: 0 },\n  derived: { greeting: (s) => `Hello, ${s.user}` },\n  actions: {\n    visit(s) {\n      s.visits++\n    },\n  },\n})\n")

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
      <input${SSR ? ' class="search"' : ''} bind:value={query} placeholder="filter" />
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
${SSR ? '.search { width: 12rem; }\n' : ''}</style>
`,
  )
}

put(
  'src/routes.js',
  `// ${ROUTES} routes, each a split point
import { layout, page, router } from '@qatjs/router'${SSR ? "\nimport { rows } from './data.js'" : ''}

export default router({
  '/': layout('./layouts/main.qx', {
    '/': page('./pages/p0.qx', { load: () => ({ n: 0 }) }),
${Array.from({ length: ROUTES }, (_, i) => `    '/p${i}': page('./pages/p${i}.qx', { load: () => ({ n: ${i} }) }),`).join('\n')}${
    SSR
      ? `
    '/r/p500': page('./pages/p500.qx', { resume: ['.search'], load: () => ({ n: 500 }) }),
    '/big': page('./pages/big.qx', { load: () => rows(0, 2000) }),
    '/big/fixed': page('./pages/big-fixed.qx', { load: () => rows(0, 100) }),
    '/r/big/fixed': page('./pages/big-fixed.qx', { resume: ['.search'], load: () => rows(0, 100) }),
    '/big/async': page('./pages/big-async.qx', { load: () => rows(0, 100) }),`
      : ''
  }
  }),
})
`,
)

if (SSR) {
  put('src/data.js', `// the largest route's data: deterministic rows (an order table)
export const rows = (from, to) =>
  Promise.resolve(Array.from({ length: to - from }, (_, k) => ({ id: from + k, name: 'Customer ' + (from + k), email: 'customer' + (from + k) + '@example.org', total: ((from + k) * 7919) % 100000 / 100, status: ['open', 'paid', 'shipped'][(from + k) % 3] })))

// the same rows after a macrotask (as from a database or the network): pending when the page is written
export const rowsLater = async (from, to) => {
  await new Promise((resolve) => setTimeout(resolve, 5))
  return rows(from, to)
}
`)
  const table = (src) => `      <table class="orders">
        <tbody>
          {for (const r of ${src})}<tr key={r.id} class:paid={r.status === 'paid'}><td>{r.name}</td><td>{r.email}</td><td>{r.total}</td><td>{r.status}</td></tr>{/for}
        </tbody>
      </table>`
  const style = `<style>
.orders { width: 100%; }
.paid { color: #070; }
.search { width: 12rem; }
.more { color: #555; }
</style>
`
  put(
    'src/pages/big.qx',
    `// the largest route by data: 2,000 rows of route data (QX-RESUME-LARGE-SEED)
import C0 from '../components/c0.qx'

export default function Big({ data }: { data: { id: number; name: string; email: string; total: number; status: string }[] }) {
  let query = state('')
  return (
    <main class="page">
      <C0 label="header" />
      <h1>Orders</h1>
      <input class="search" bind:value={query} placeholder="filter" />
${table('data')}
    </main>
  )
}

${style}`,
  )
  put(
    'src/pages/big-fixed.qx',
    `// the same page with the remedy: 100 rows of route data, the rest a deferred load — but its data is
// already resolved when the page renders, so it is in the markup and seeded, not streamed (D187)
import C0 from '../components/c0.qx'
import { rows } from '../data.js'

export default function BigFixed({ data }: { data: { id: number; name: string; email: string; total: number; status: string }[] }) {
  let query = state('')
  let more = load(() => rows(100, 2000), { stream: 'deferred' })
  return (
    <main class="page">
      <C0 label="header" />
      <h1>Orders</h1>
      <input class="search" bind:value={query} placeholder="filter" />
${table('data')}
      {if (more.loading)}<p class="more">Loading more orders…</p>{else}
${table('more.data ?? []')}
      {/if}
    </main>
  )
}

${style}`,
  )
  put(
    'src/pages/big-async.qx',
    `// the remedy with data that arrives later: 100 rows of route data, the rest a deferred load that
// resolves after a timer — pending when the page is written, so it streams (not a seed)
import C0 from '../components/c0.qx'
import { rowsLater } from '../data.js'

export default function BigAsync({ data }: { data: { id: number; name: string; email: string; total: number; status: string }[] }) {
  let query = state('')
  let more = load(() => rowsLater(100, 2000), { stream: 'deferred' })
  return (
    <main class="page">
      <C0 label="header" />
      <h1>Orders</h1>
      <input class="search" bind:value={query} placeholder="filter" />
${table('data')}
      {if (more.loading)}<p class="more">Loading more orders…</p>{else}
${table('more.data ?? []')}
      {/if}
    </main>
  )
}

${style}`,
  )
}

for (const [f, text] of Object.entries(files)) {
  mkdirSync(join(root, f, '..'), { recursive: true })
  writeFileSync(join(root, f), text)
}
console.log(`scale app: ${Object.keys(files).length} files, ${lines.toLocaleString('en')} lines (${ROUTES} routes, ${COMPONENTS} components) → ${root}`)
