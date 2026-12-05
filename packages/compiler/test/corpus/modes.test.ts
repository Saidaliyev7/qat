// Corpus: render modes (additions §6.2.0, §4.2) — the server/client boundary as compile errors in
// `qatjs check`. A compile-error matrix (each rule × each mode × the allowed and the forbidden place),
// then the places one by one, the .tsx surface, suppression and the fix-its.
import { describe, expect, it } from 'vitest'
import { type Diagnostic, check, compile, compileRoutes } from '../../src/index'

const MODES = ['client', 'server', 'static', 'island'] as const
type Mode = (typeof MODES)[number]

/** a table with one layout and one page: `page('./pages/home.qx', { mode })` */
const table = (mode: string | null, extra = '') => `import { router, page, layout } from '@qatjs/router'
export default router({
  '/': layout('./layouts/shell.qx', {
    '/': page('./pages/home.qx'${mode ? `, { mode: '${mode}' }` : ''}),${extra}
  }),
})
`
const SHELL = `export default function Shell({ children }) { return <main>{children}</main> }`
const ENV = { public: ['MODE', 'DEV', 'PROD', 'PUBLIC_API'], private: ['API_SECRET'] }

/** check an app: `files` are compiled (.qx/.tsx), `modules` are the rest (.js/.ts) */
function app(mode: string | null, files: Record<string, string>, modules: Record<string, string> = {}, routes = table(mode)): Diagnostic[] {
  return check({ 'src/layouts/shell.qx': SHELL, ...prefix(files) }, { modules: { 'src/routes.js': routes, ...prefix(modules) }, env: ENV })
}
const prefix = (o: Record<string, string>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k.startsWith('src/') ? k : 'src/' + k, v]))
const codes = (ds: Diagnostic[]) => ds.map((d) => d.code)
const errors = (ds: Diagnostic[], code: string) => ds.filter((d) => d.code === code && d.severity === 'error')
const warnings = (ds: Diagnostic[], code: string) => ds.filter((d) => d.code === code && d.severity === 'warning')

// ---------------------------------------------------------------- the matrix
interface Rule {
  code: string
  /** the modes where the forbidden place is reported (an error, or a warning with `warning`) */
  errorIn: Mode[]
  warning?: boolean
  forbidden: () => [Record<string, string>, Record<string, string>?]
  allowed: () => [Record<string, string>, Record<string, string>?]
}
const RULES: Record<string, Rule> = {
  '1. DOM APIs in server code': {
    code: 'QX-SERVER-DOM',
    errorIn: ['server', 'static', 'island'],
    // a load function runs on the server
    forbidden: () => [{ 'pages/home.qx': `export default function Home() {\n  let r = load(() => fetch('/api/items?w=' + window.innerWidth).then((x) => x.json()))\n  return <p>{r.data}</p>\n}` }],
    // mount, effect and handlers run in the browser
    allowed: () => [
      {
        'pages/home.qx': `export default function Home() {\n  let w = state(0)\n  mount(() => { w = window.innerWidth })\n  effect(() => { document.title = String(w) })\n  return <button on:click={() => localStorage.clear()}>{w}</button>\n}`,
      },
    ],
  },
  // 'server'/'static' resume every component; 'island' would not run the pure ones (a warning)
  '2. pure components a server route resumes for nothing': {
    code: 'QX-SERVER-INTERACTIVE',
    errorIn: ['server', 'static'],
    warning: true,
    forbidden: () => [
      {
        'pages/home.qx': `import Badge from '../components/badge.qx'\nexport default function Home() { return <Badge label="new" /> }`,
        'components/badge.qx': `export default function Badge({ label }) { return <span class="badge">{label}</span> }`,
      },
    ],
    allowed: () => [
      {
        'pages/home.qx': `import Likes from '../components/likes.qx'\nexport default function Home() { return <Likes /> }`,
        'components/likes.qx': `export default function Likes() {\n  let n = state(0)\n  return <button on:click={() => n++}>{n}</button>\n}`,
      },
    ],
  },
  '3. private env in client code': {
    code: 'QX-ENV-PRIVATE',
    // every route module reaches the browser bundle (compress inlines the value): every mode
    errorIn: ['client', 'server', 'static', 'island'],
    forbidden: () => [{ 'pages/home.qx': `export default function Home() {\n  let r = load(() => fetch(import.meta.env.API_SECRET))\n  return <p>{r.data}</p>\n}` }],
    allowed: () => [{ 'pages/home.qx': `export default function Home() {\n  let r = load(() => fetch(import.meta.env.PUBLIC_API))\n  return <p>{r.data}</p>\n}` }],
  },
  '4. global state on the server': {
    code: 'QX-SERVER-GLOBAL',
    errorIn: ['server', 'static', 'island'],
    forbidden: () => [
      { 'pages/home.qx': `import { cart } from '../stores/cart.js'\nexport default function Home() { return <p>{cart.items.length}</p> }` },
      { 'stores/cart.js': `import { store } from '@qatjs/store'\nexport const cart = store({ state: { items: [] } })\n` },
    ],
    // store.scoped + provide/inject: one instance per render
    allowed: () => [
      { 'pages/home.qx': `import { Cart, makeCart } from '../stores/cart.js'\nexport default function Home() {\n  provide(Cart, makeCart)\n  let cart = inject(Cart)\n  return <p>{cart.items.length}</p>\n}` },
      { 'stores/cart.js': `import { store } from '@qatjs/store'\nexport const Cart = Symbol('cart')\nexport const makeCart = store.scoped({ state: { items: [] } })\n` },
    ],
  },
  '6. a shared document on a static route (@qatjs/core/sync, 12 B1)': {
    code: 'QX-SYNC-STATIC',
    errorIn: ['static'],
    forbidden: () => [{ 'pages/home.qx': `import { todos } from '../todos.js'\nexport default function Home() { return <p>{todos.length}</p> }` }, { 'todos.js': `import { shared } from '@qatjs/core/sync'\nexport const todos = shared([], { room: 'todos' })\n` }],
    // (a static page's data from a load: built once, as the page is)
    allowed: () => [{ 'pages/home.qx': `export default function Home() {\n  let r = load(() => fetch('/api/todos').then((x) => x.json()), { cache: 'static' })\n  return <p>{r.data?.length}</p>\n}` }],
  },
  '8. a vault store on the server (Phase 13.2)': {
    code: 'QX-VAULT-IN-SERVER-RENDER',
    errorIn: ['server', 'static', 'island'],
    forbidden: () => [{ 'pages/home.qx': `import { notes } from '../notes.js'\nexport default function Home() { return <p>{notes.items.length}</p> }` }, { 'notes.js': `import { store } from '@qatjs/store'\nexport const notes = store({ name: 'notes', state: { items: [] }, persist: 'vault' })\n` }],
    // (under a test on the vault's status: the server, locked, renders the skeleton)
    allowed: () => [
      { 'pages/home.qx': `import { vault } from '@qatjs/vault'\nimport { notes } from '../notes.js'\nexport default function Home() {\n  return <main>{if (vault.status() === 'unlocked')}<p>{notes.items.length}</p>{else}<p class="skeleton">Locked</p>{/if}</main>\n}` },
      { 'notes.js': `import { store } from '@qatjs/store'\nexport const notes = store({ name: 'notes', state: { items: [] }, persist: 'vault' })\n` },
    ],
  },
  '7. a scenario on a static route (@qatjs/core/scenario, 12 B3)': {
    code: 'QX-SCENARIO-STATIC',
    errorIn: ['static'],
    forbidden: () => [{ 'pages/home.qx': `import { scenario } from '@qatjs/core/scenario'\nexport default function Home() {\n  const s = scenario({ name: 'Try' })\n  return <p>{s.name}</p>\n}` }],
    allowed: () => [{ 'pages/home.qx': `export default function Home() { return <p>Prices</p> }` }],
  },
  '5. user data in a static fragment': {
    code: 'QX-CACHE-LEAK',
    errorIn: ['server', 'static', 'island'],
    forbidden: () => [
      {
        'pages/home.qx': `export default function Home() {\n  let me = load(() => fetch('/api/me').then((r) => r.json()), { cache: 'user' })\n  let deals = load(() => fetch('/api/deals?for=' + me.data?.id).then((r) => r.json()), { cache: 'static' })\n  return <p>{deals.data}</p>\n}`,
      },
    ],
    // user data into a user load, public data into a static one
    allowed: () => [
      {
        'pages/home.qx': `export default function Home() {\n  let me = load(() => fetch('/api/me').then((r) => r.json()), { cache: 'user' })\n  let mine = load(() => fetch('/api/orders?for=' + me.data?.id).then((r) => r.json()), { cache: 'user' })\n  let deals = load(() => fetch('/api/deals').then((r) => r.json()), { cache: 'static' })\n  return <p>{mine.data}{deals.data}</p>\n}`,
      },
    ],
  },
}

describe('the compile-error matrix: each rule × {client, server, static, island} × {allowed, forbidden}', () => {
  for (const [name, rule] of Object.entries(RULES))
    describe(name, () => {
      const reported = (ds: Diagnostic[]) => (rule.warning ? warnings : errors)(ds, rule.code)
      for (const mode of MODES) {
        it(`${mode}: the forbidden place ${rule.errorIn.includes(mode) ? (rule.warning ? 'is a warning' : 'is an error') : 'is allowed'}`, () => {
          const [files, modules] = rule.forbidden()
          const ds = app(mode, files, modules)
          expect(reported(ds).length, codes(ds).join(', ')).toBe(rule.errorIn.includes(mode) ? 1 : 0)
          expect(errors(ds, rule.code)).toEqual(rule.warning ? [] : errors(ds, rule.code))
          // (each forbidden place breaks this rule only)
          expect(codes(ds.filter((d) => d.code !== rule.code))).toEqual([])
        })
        it(`${mode}: the allowed place is allowed`, () => {
          const [files, modules] = rule.allowed()
          const ds = app(mode, files, modules)
          expect(reported(ds), codes(ds).join(', ')).toEqual([])
        })
      }
    })
})

// ---------------------------------------------------------------- 1. QX-SERVER-DOM, place by place
describe('QX-SERVER-DOM: what runs on the server', () => {
  const dom = (files: Record<string, string>, modules: Record<string, string> = {}, mode = 'server', routes?: string) => errors(app(mode, files, modules, routes ?? table(mode)), 'QX-SERVER-DOM')
  const home = (body: string, jsx = '<p/>') => ({ 'pages/home.qx': `export default function Home() {\n${body}\nreturn ${jsx}\n}` })

  it('a statement in setup, with a fix-it that moves it into mount', () => {
    const [d] = dom(home(`document.title = 'Home'`))
    expect(d.message).toBe("`document` is a browser API, and the setup of <Home> runs on the server on the server route `/`")
    expect([d.file, d.line, d.col]).toEqual(['src/pages/home.qx', 2, 1])
    expect(d.fix!.edits[0].text).toBe("mount(() => {\n  document.title = 'Home'\n})")
  })
  it('a value in setup (no fix-it: it is not a statement of its own)', () => {
    const [d] = dom(home(`let wide = state(innerWidth > 800)`, '<p>{wide}</p>'))
    expect(d.message).toContain('`innerWidth`')
    expect(d.fix).toBeUndefined()
  })
  it('the markup: a text expression, an attribute, a block head', () => {
    expect(dom(home('', '<p>{location.pathname}</p>')).map((d) => d.message)).toEqual([expect.stringContaining('the markup of <Home>')])
    expect(dom(home('', '<a href={location.href}>x</a>'))).toHaveLength(1)
    expect(dom(home('', '<div>{if (matchMedia("(min-width: 1px)").matches)}<p/>{/if}</div>'))).toHaveLength(1)
  })
  it('a render function and an array callback run on the spot', () => {
    expect(dom(home('let xs = state([1])', '<ul>{for (const x of xs)}<li>{x * devicePixelRatio}</li>{/for}</ul>'))).toHaveLength(1)
    expect(dom(home('const ys = [1].map((x) => x * scrollY)', '<p>{ys}</p>'))).toHaveLength(1)
  })
  it("a load's function and its key", () => {
    expect(dom(home(`let r = load(() => fetch('/x', { headers: { lang: navigator.language } }))`, '<p>{r.data}</p>'))).toHaveLength(1)
    expect(dom(home(`let r = load(() => fetch('/x'), { key: ['x', sessionStorage.getItem('k')] })`, '<p>{r.data}</p>'))).toHaveLength(1)
  })
  it('module code of a file the route imports (a plain module too)', () => {
    const files = { 'pages/home.qx': `import { theme } from '../theme.js'\nexport default function Home() { return <p>{theme}</p> }` }
    const [d] = dom(files, { 'theme.js': `export const theme = localStorage.getItem('theme') ?? 'light'\n` })
    expect([d.file, d.line]).toEqual(['src/theme.js', 1])
    expect(d.message).toContain("this module's top-level code")
  })
  it('static(…) is evaluated at build time', () => {
    expect(dom(home('const built = static(() => document.lastModified)', '<p>{built}</p>'), {}, 'static')).toHaveLength(1)
  })
  it("the route's own load, its layout's load and the guard around it, in the route table", () => {
    const routes = `import { router, page, layout, guard } from '@qatjs/router'
function loadHome() { return fetch('/x?ref=' + document.referrer) }
export default router({
  '/': layout('./layouts/shell.qx', {
    '/': page('./pages/home.qx', { mode: 'server', load: loadHome }),
    '/a': guard(() => localStorage.getItem('ok') === '1', page('./pages/home.qx', { mode: 'server' })),
    '/b': page('./pages/home.qx', { mode: 'server', load: () => fetch(location.href) }),
    '/c': page('./pages/home.qx', { load: () => fetch(history.length + '') }),
  }, { load: () => fetch('/user?w=' + screen.width) }),
})
`
    const ds = dom(home(''), {}, 'server', routes)
    expect(ds.map((d) => d.message.split('`')[1])).toEqual(['document', 'localStorage', 'location', 'screen'])
    // (`/c` is a client route: its load runs in the browser)
    expect(ds.every((d) => d.file === 'src/routes.js' && d.message.includes("the route's load or guard"))).toBe(true)
  })
  it('a layout of a server route is rendered on the server too', () => {
    const ds = check({ 'src/layouts/shell.qx': `export default function Shell({ children }) {\n  const w = window.innerWidth\n  return <main>{children}</main>\n}`, ...prefix(home('')) }, { modules: { 'src/routes.js': table('server') } })
    expect(errors(ds, 'QX-SERVER-DOM').map((d) => d.file)).toEqual(['src/layouts/shell.qx'])
  })
  it("perRoute (mode: 'auto', D290): a fault in a file two routes reach, once per route — not once", () => {
    const routes = table('server', `\n    '/b': page('./pages/home.qx', { mode: 'server' }),`)
    const files = { 'src/layouts/shell.qx': `export default function Shell({ children }) {\n  const w = window.innerWidth\n  return <main>{children}</main>\n}`, ...prefix(home('')) }
    const route = (ds: Diagnostic[]) => errors(ds, 'QX-SERVER-DOM').map((d) => (d.args as any)?.route)
    expect(route(check(files, { modules: { 'src/routes.js': routes } }))).toEqual(['/'])
    expect(route(check(files, { modules: { 'src/routes.js': routes }, perRoute: true }))).toEqual(['/', '/b'])
  })
  it('client-only places: mount, unmount, idle, effect, the watch callback, on:, a function only defined', () => {
    const body = `let n = state(0)
mount(() => document.body.classList.add('x'))
unmount(() => document.body.classList.remove('x'))
idle(() => localStorage.setItem('seen', '1'))
effect(() => { document.title = String(n) })
watch(n, (now) => history.replaceState(null, '', '?n=' + now))
const share = () => navigator.share({ url: location.href })`
    expect(dom(home(body, '<button on:click={share}>{n}</button>'), {}, 'island')).toEqual([])
  })
  it("watch's source runs at setup", () => expect(dom(home(`watch(innerWidth, () => {})`))).toHaveLength(1))
  it('code under a typeof guard', () => {
    expect(dom(home(`if (typeof window !== 'undefined') window.scrollTo(0, 0)`))).toEqual([])
    expect(dom(home(`const w = typeof window === 'undefined' ? 0 : window.innerWidth`, '<p>{w}</p>'))).toEqual([])
    expect(dom(home(`const ok = typeof document !== 'undefined' && document.hidden`, '<p>{ok}</p>'))).toEqual([])
    expect(dom(home(`if (typeof window === 'undefined') {} else { document.title = 'x' }`))).toEqual([])
  })
  it('globalThis.localStorage and self.document', () => expect(dom(home(`const t = globalThis.localStorage.getItem('t') + self.document.title`, '<p>{t}</p>'))).toHaveLength(2))
  it('a local named like a global is not the global', () => expect(dom(home(`const location = { pathname: '/' }`, '<p>{location.pathname}</p>'))).toEqual([]))
  it("a cache: 'user' load runs in the browser on a static route, on the server on a server route", () => {
    const files = home(`let me = load(() => fetch('/me?tz=' + Intl.DateTimeFormat().resolvedOptions().timeZone + navigator.language), { cache: 'user' })`, '<p>{me.data}</p>')
    expect(dom(files, {}, 'static')).toEqual([])
    expect(dom(files, {}, 'server')).toHaveLength(1)
    expect(dom(files, {}, 'island')).toHaveLength(1)
    // (`then: 'user'` renders a public value on the server first: it runs there)
    expect(dom(home(`let p = load(() => fetch('/p?l=' + navigator.language), { cache: 'static', then: 'user' })`, '<p>{p.data}</p>'), {}, 'static')).toHaveLength(1)
  })
  it('a module only a client route reaches is not checked', () => {
    const routes = `import { router, page } from '@qatjs/router'\nexport default router({ '/': page('./pages/home.qx', { mode: 'server' }), '/app': page('./pages/app.qx') })\n`
    const ds = check({ 'src/pages/home.qx': `export default function Home() { return <p/> }`, 'src/pages/app.qx': `export default function App() {\n  document.title = 'App'\n  return <p/>\n}` }, { modules: { 'src/routes.js': routes } })
    expect(codes(ds)).toEqual([])
  })
  it('one report per place, naming the first server route that reaches it', () => {
    const routes = `import { router, page } from '@qatjs/router'\nexport default router({ '/a': page('./pages/home.qx', { mode: 'server' }), '/b': page('./pages/home.qx', { mode: 'static' }) })\n`
    const ds = check(prefix(home(`document.title = 'x'`)), { modules: { 'src/routes.js': routes } })
    expect(errors(ds, 'QX-SERVER-DOM').map((d) => d.message.match(/route `[^`]+`/)![0])).toEqual(['route `/a`'])
  })
})

// ---------------------------------------------------------------- 2. QX-SERVER-INTERACTIVE
// 'server' and 'static' ship and resume every component; 'island' never runs the pure ones in the
// browser. The warning says where that would save JavaScript; nothing where every component works.
describe('QX-SERVER-INTERACTIVE: what island mode would not run', () => {
  const likes = `export default function Likes() {\n  let n = state(0)\n  return <button on:click={() => n++}>{n}</button>\n}`
  const badge = `export default function Badge({ label }) { return <span class="badge">{label}</span> }`
  const price = `export function Price({ value }) { return <b>{value}</b> }\nexport function Note() { return <small>note</small> }`
  it('names the pure components and the route, at the route mode, with `island` as the fix-it', () => {
    const ds = app('server', { 'pages/home.qx': `import Likes from '../components/likes.qx'\nimport Badge from '../components/badge.qx'\nimport { Price, Note } from '../components/price.qx'\nexport default function Home() { return <div><Likes /><Badge label="new" /><Price value={3} /><Note /></div> }`, 'components/likes.qx': likes, 'components/badge.qx': badge, 'components/price.qx': price })
    const [d] = warnings(ds, 'QX-SERVER-INTERACTIVE')
    expect(d.message).toBe("The server route `/` resumes 3 components in the browser that do nothing there (<Badge>, <Note>, <Price>)")
    expect([d.file, d.line, d.col]).toEqual(['src/routes.js', 4, 42])
    expect(d.fix!.edits[0].text).toBe("'island'")
    expect(errors(ds, 'QX-SERVER-INTERACTIVE')).toEqual([])
  })
  it('a route whose components are all interactive gets nothing; state, bind:, mount, idle, effect, loads, context and children are not pure', () => {
    const none = (body: string, jsx: string) => codes(app('static', { 'pages/home.qx': `import C from '../components/c.qx'\nexport default function Home() { return <C /> }`, 'components/c.qx': `export default function C({ children }) {\n${body}\nreturn ${jsx}\n}` }))
    expect(none(`let q = state('')`, '<input aria-label="q" bind:value={q} />')).toEqual([])
    expect(none(`mount(() => {})`, '<p/>')).toEqual([])
    expect(none(`idle(() => {})`, '<p/>')).toEqual([])
    expect(none(`let n = state(0)\neffect(() => console.log(n))`, '<p>{n}</p>')).toEqual([])
    expect(none(`let r = load(() => fetch('/x'))`, '<p>{r.data}</p>')).toEqual([])
    expect(none(``, '<div>{children}</div>')).toEqual([])
  })
  it("the route's own page and layouts are not counted (the router renders them); an island route gets nothing", () => {
    expect(codes(app('server', { 'pages/home.qx': `export default function Home() { return <p>static</p> }` }))).toEqual([])
    expect(codes(app('island', { 'pages/home.qx': `import Badge from '../components/badge.qx'\nexport default function Home() { return <Badge label="x" /> }`, 'components/badge.qx': badge }))).toEqual([])
  })
  it('through a re-exporting plain module: one report per route, each component once', () => {
    const ds = app('server', { 'pages/home.qx': `import { Badge } from '../components/index.js'\nexport default function Home() { return <div><Badge label="a" /><Badge label="b" /></div> }`, 'components/badge.qx': badge.replace('export default function', 'export function') }, { 'components/index.js': `export { Badge } from './badge.qx'\n` })
    expect(warnings(ds, 'QX-SERVER-INTERACTIVE').map((d) => d.message.match(/\(([^)]*)\)/)![1])).toEqual(['<Badge>'])
  })
  it('a type-only import is not a dependency', () => {
    const ds = app('server', { 'pages/home.qx': `import type { Props } from '../components/badge.qx'\nexport default function Home() { return <p/> }`, 'components/badge.qx': badge })
    expect(warnings(ds, 'QX-SERVER-INTERACTIVE')).toEqual([])
  })
})

// ---------------------------------------------------------------- 3. QX-ENV-PRIVATE on server routes
describe('QX-ENV-PRIVATE: a server mode does not make a variable private-safe', () => {
  const home = { 'pages/home.qx': `export default function Home() { return <p/> }` }
  it("in the route table's load of a server route (the table is in the browser bundle too)", () => {
    const routes = table('server').replace("{ mode: 'server' }", "{ mode: 'server', load: () => fetch('/x', { headers: { key: import.meta.env.API_SECRET } }) }")
    expect(errors(app('server', home, {}, routes), 'QX-ENV-PRIVATE').map((d) => d.file)).toEqual(['src/routes.js'])
  })
  it('in a plain module a server page imports, in every mode', () => {
    for (const mode of MODES) {
      const files = { 'pages/home.qx': `import { key } from '../keys.js'\nexport default function Home() { return <p>{key}</p> }` }
      expect(errors(app(mode, files, { 'keys.js': `export const key = import.meta.env.API_SECRET\n` }), 'QX-ENV-PRIVATE').map((d) => d.file)).toEqual(['src/keys.js'])
    }
  })
  it('a module the browser never loads (a Node script) is not checked', () => {
    expect(errors(app('server', home, { 'scripts/seed.js': `console.log(import.meta.env.API_SECRET)\n` }), 'QX-ENV-PRIVATE')).toEqual([])
  })
})

// ---------------------------------------------------------------- 8. QX-VAULT-IN-SERVER-RENDER
describe('QX-VAULT-IN-SERVER-RENDER', () => {
  const NOTES = { 'notes.js': `import { store } from '@qatjs/store'\nexport const notes = store({ name: 'notes', state: { items: [] }, persist: 'vault' })\n` }
  it('a vault store read on the server: at its store() call, in place of QX-SERVER-GLOBAL', () => {
    const ds = app('server', { 'pages/home.qx': `import { notes } from '../notes.js'\nexport default function Home() { return <p>{notes.items.length}</p> }` }, NOTES)
    const [d] = errors(ds, 'QX-VAULT-IN-SERVER-RENDER')
    expect([d.file, d.line]).toEqual(['src/notes.js', 2])
    expect(d.message).toContain('the server holds no key')
    expect(errors(ds, 'QX-SERVER-GLOBAL')).toEqual([])
  })
  it('a branch on vault.status, a ternary and && on it, mount and handlers run in the browser', () => {
    for (const body of [
      `return <p>{vault.status() === 'unlocked' ? notes.items.length : '…'}</p>`,
      `return <p>{vault.status() === 'unlocked' && notes.items.length}</p>`,
      `mount(() => console.log(notes.items))\n  return <button on:click={() => notes.items.push('x')}>add</button>`,
    ])
      expect(errors(app('server', { 'pages/home.qx': `import { vault } from '@qatjs/vault'\nimport { notes } from '../notes.js'\nexport default function Home() {\n  ${body}\n}` }, NOTES), 'QX-VAULT-IN-SERVER-RENDER'), body).toEqual([])
  })
  it('the other branch still runs on the server', () => {
    const page = `import { vault } from '@qatjs/vault'\nimport { notes } from '../notes.js'\nexport default function Home() {\n  return <main>{if (vault.status() === 'unlocked')}<p>ok</p>{else}<p>{notes.items.length}</p>{/if}</main>\n}`
    expect(errors(app('server', { 'pages/home.qx': page }, NOTES), 'QX-VAULT-IN-SERVER-RENDER')).toHaveLength(1)
  })
})

// ---------------------------------------------------------------- 4. QX-SERVER-GLOBAL
describe('QX-SERVER-GLOBAL', () => {
  const reads = `import { cart } from '../stores/cart.js'\nexport default function Home() { return <p>{cart.count}</p> }`
  it('a global store a route reads: at the store() call, pointing at store.scoped / provide', () => {
    const [d] = errors(app('island', { 'pages/home.qx': reads }, { 'stores/cart.js': `import { store } from '@qatjs/store'\nexport const cart = store({ state: { count: 0 } })\n` }), 'QX-SERVER-GLOBAL')
    expect([d.file, d.line, d.col]).toEqual(['src/stores/cart.js', 2, 21])
    expect(d.message).toBe('`cart` is a module-scope store() read on the island route `/` (in src/pages/home.qx), so one user’s state would leak to the others')
  })
  it('a module-scope signal (plain module) and a module-scope state (.qx)', () => {
    expect(errors(app('server', { 'pages/home.qx': `import { count } from '../count.js'\nexport default function Home() { return <p>{count}</p> }` }, { 'count.js': `import { signal } from '@qatjs/core'\nexport const count = signal(0)\n` }), 'QX-SERVER-GLOBAL')).toHaveLength(1)
    expect(errors(app('server', { 'pages/home.qx': `let visits = state(0)\nexport default function Home() { return <p>{visits}</p> }` }), 'QX-SERVER-GLOBAL').map((d) => d.message.slice(0, 40))).toEqual(['`visits` is a module-scope state() read '])
  })
  it('read in the route table (a guard) counts', () => {
    const routes = `import { router, page, guard } from '@qatjs/router'\nimport { cart } from './stores/cart.js'\nexport default router({ '/': guard(() => cart.count > 0, page('./pages/home.qx', { mode: 'server' })) })\n`
    const ds = check({ 'src/pages/home.qx': `export default function Home() { return <p/> }` }, { modules: { 'src/routes.js': routes, 'src/stores/cart.js': `import { store } from '@qatjs/store'\nexport const cart = store({ state: { count: 0 } })\n` } })
    expect(errors(ds, 'QX-SERVER-GLOBAL').map((d) => d.message.match(/\(in [^)]+\)/)![0])).toEqual(['(in src/routes.js)'])
  })
  // (a route's guard and load run for that route only: the table's reads are kept per function)
  describe('a read in another route’s function', () => {
    const SESSION = `import { store } from '@qatjs/store'\nexport const session = store({ state: { user: null } })\n`
    const PAGE = `export default function P() { return <p/> }`
    const two = (routes: string, modules: Record<string, string> = {}) =>
      check({ 'src/pages/home.qx': PAGE, 'src/pages/about.qx': PAGE }, { modules: { 'src/routes.js': `import { router, page, guard } from '@qatjs/router'\n${routes}`, 'src/stores/session.js': SESSION, ...modules } })
    const IMPORT = `import { session } from './stores/session.js'\n`
    it('a guard on a client route is not a read on the server route beside it', () => {
      const ds = two(`${IMPORT}export default router({\n  '/': guard(() => !!session.user, page('./pages/home.qx')),\n  '/about': page('./pages/about.qx', { mode: 'server' }),\n})\n`)
      expect(errors(ds, 'QX-SERVER-GLOBAL')).toEqual([])
    })
    it('a named guard, and a load, of a client route', () => {
      const ds = two(`${IMPORT}const signedIn = () => !!session.user\nexport default router({\n  '/': guard(signedIn, page('./pages/home.qx', { load: () => session.user })),\n  '/about': page('./pages/about.qx', { mode: 'server' }),\n})\n`)
      expect(errors(ds, 'QX-SERVER-GLOBAL')).toEqual([])
    })
    it('the guard on the server route itself is reported, for that route', () => {
      const ds = two(`${IMPORT}export default router({\n  '/': page('./pages/home.qx'),\n  '/about': guard(() => !!session.user, page('./pages/about.qx', { mode: 'server' })),\n})\n`)
      expect(errors(ds, 'QX-SERVER-GLOBAL').map((d) => d.message)).toEqual(['`session` is a module-scope store() read on the server route `/about` (in src/routes.js), so one user’s state would leak to the others'])
    })
    it('two server routes, the guard on the second: reported for the second', () => {
      const ds = two(`${IMPORT}export default router({\n  '/': page('./pages/home.qx', { mode: 'server' }),\n  '/about': guard(() => !!session.user, page('./pages/about.qx', { mode: 'server' })),\n})\n`)
      expect(errors(ds, 'QX-SERVER-GLOBAL').map((d) => d.message.match(/route `[^`]+`/)![0])).toEqual(['route `/about`'])
    })
    it('a store of the table’s own module, read by a client route’s guard', () => {
      const own = (home: string, about: string) => check({ 'src/pages/home.qx': PAGE, 'src/pages/about.qx': PAGE }, { modules: { 'src/routes.js': `import { router, page, guard } from '@qatjs/router'\nimport { store } from '@qatjs/store'\nconst session = store({ state: { user: null } })\nexport default router({\n  '/': ${home},\n  '/about': ${about},\n})\n` } })
      const G = (p: string) => `guard(() => !!session.user, ${p})`
      expect(errors(own(G(`page('./pages/home.qx')`), `page('./pages/about.qx', { mode: 'server' })`), 'QX-SERVER-GLOBAL')).toEqual([])
      expect(errors(own(`page('./pages/home.qx')`, G(`page('./pages/about.qx', { mode: 'server' })`)), 'QX-SERVER-GLOBAL')).toHaveLength(1)
    })
    it('read at the table’s module scope: every server route of it', () => {
      const ds = two(`${IMPORT}const first = session.user\nexport default router({\n  '/': guard(() => !!session.user, page('./pages/home.qx')),\n  '/about': page('./pages/about.qx', { mode: 'server' }),\n})\n`)
      expect(errors(ds, 'QX-SERVER-GLOBAL')).toHaveLength(1)
    })
  })
  it('imported and never read, or never imported, is not reported', () => {
    expect(errors(app('server', { 'pages/home.qx': `import { cart } from '../stores/cart.js'\nexport default function Home() { return <p/> }` }, { 'stores/cart.js': `import { store } from '@qatjs/store'\nexport const cart = store({ state: {} })\n` }), 'QX-SERVER-GLOBAL')).toEqual([])
    expect(errors(app('server', { 'pages/home.qx': `export default function Home() { return <p/> }` }, { 'stores/cart.js': `import { store } from '@qatjs/store'\nexport const cart = store({ state: {} })\nexport const n = cart.count\n` }), 'QX-SERVER-GLOBAL')).toEqual([])
  })
  it('read only in the browser (a handler, mount) is not shared on the server', () => {
    const files = { 'pages/home.qx': `import { cart } from '../stores/cart.js'\nexport default function Home() {\n  mount(() => console.log(cart.count))\n  return <button on:click={() => cart.add()}>add</button>\n}` }
    expect(errors(app('island', files, { 'stores/cart.js': `import { store } from '@qatjs/store'\nexport const cart = store({ state: { count: 0 } })\n` }), 'QX-SERVER-GLOBAL')).toEqual([])
  })
  it('a namespace import that reads it', () => {
    expect(errors(app('static', { 'pages/home.qx': `import * as stores from '../stores/cart.js'\nexport default function Home() { return <p>{stores.cart.count}</p> }` }, { 'stores/cart.js': `import { store } from '@qatjs/store'\nexport const cart = store({ state: { count: 0 } })\n` }), 'QX-SERVER-GLOBAL')).toHaveLength(1)
  })
  it('state inside a component is per instance', () => {
    expect(errors(app('server', { 'pages/home.qx': `export default function Home() { let n = state(0); return <p>{n}</p> }` }), 'QX-SERVER-GLOBAL')).toEqual([])
  })
})

// ---------------------------------------------------------------- 5. QX-CACHE-LEAK
describe('QX-CACHE-LEAK', () => {
  const page = (body: string, jsx = '<p/>') => ({ 'pages/home.qx': `export default function Home() {\n${body}\nreturn ${jsx}\n}` })
  const leaks = (files: Record<string, string>, mode = 'server') => errors(app(mode, files), 'QX-CACHE-LEAK')
  const me = `let me = load(() => fetch('/me').then((r) => r.json()), { cache: 'user' })`
  it("reported at the shared load's cache, with 'user' as the fix-it", () => {
    const [d] = leaks(page(`${me}\nlet deals = load(() => fetch('/deals?u=' + me.data?.id), { cache: 'static' })`))
    expect(d.message).toBe("`deals` is cached as 'static', one copy for everyone, and reads `me` from `me`, a cache: 'user' load, so one user’s data would be served to all on the server route `/`")
    expect([d.line, d.col]).toEqual([3, 67])
    expect(d.fix!.edits[0].text).toBe("'user'")
  })
  it('a duration is shared too', () => expect(leaks(page(`${me}\nlet deals = load(() => fetch('/deals?u=' + me.data?.id), { cache: '5m' })`))).toHaveLength(1))
  it('through a derived value, and through the key', () => {
    expect(leaks(page(`${me}\nlet id = derived(me.data?.id)\nlet deals = load(() => fetch('/deals?u=' + id), { cache: 'static' })`))).toHaveLength(1)
    expect(leaks(page(`${me}\nlet deals = load(() => fetch('/deals'), { cache: 'static', key: ['deals', me.data?.id] })`))).toHaveLength(1)
  })
  it("through a prop into a child component's static load", () => {
    const ds = leaks({
      'pages/home.qx': `import Deals from '../components/deals.qx'\nexport default function Home() {\n${me}\nreturn <Deals user={me.data?.id} />\n}`,
      'components/deals.qx': `export default function Deals({ user }) {\n  let deals = load(() => fetch('/deals?u=' + user), { cache: 'static' })\n  return <p>{deals.data}</p>\n}`,
    })
    expect(ds.map((d) => [d.file, d.args?.user])).toEqual([['src/components/deals.qx', 'me (in <Home>, src/pages/home.qx)']])
  })
  it("a public value replaced by the user's (then: 'user') is not user data on the server", () => {
    expect(leaks(page(`let p = load(() => fetch('/p'), { cache: 'static', then: 'user' })\nlet q = load(() => fetch('/q?' + p.data), { cache: 'static' })`))).toEqual([])
  })
  it('a client route has no server fragments', () => {
    expect(leaks(page(`${me}\nlet deals = load(() => fetch('/deals?u=' + me.data?.id), { cache: 'static' })`), 'client')).toEqual([])
  })
})

// ---------------------------------------------------------------- the graph QX-CACHE-LEAK follows
describe('the reactive graph: a load reads what its function and its key read', () => {
  const readers = (src: string, file: string, name: string) => compile(src, { filename: file, graph: true }).meta.graph![0].reactive.find((r) => r.name === name)!.readers.map((r) => `${r.kind} ${r.target}`)
  it('.qx: the function, an array key, a function key (was: a handler, read once)', () => {
    const src = `export default function A({ id }) {\n  let a = load(() => fetch('/a/' + id))\n  let b = load(() => fetch('/b'), { key: ['b', id] })\n  let c = load(() => fetch('/c'), { key: () => ['c', id] })\n  return <p>{a.data}{b.data}{c.data}</p>\n}`
    expect(readers(src, 'a.qx', 'id')).toEqual(['load a', 'load b', 'load c'])
  })
  it(".tsx: derived's getter is a derived read", () => {
    const src = `import { state, derived, mount } from '@qatjs/core'\nexport default function A() {\n  const n = state(1)\n  const d = derived(() => n() * 2)\n  mount(() => n.set(2))\n  return <p>{d()}</p>\n}`
    expect(readers(src, 'a.tsx', 'n')).toEqual(['derived d'])
  })
})

// ---------------------------------------------------------------- the .tsx surface
describe('.tsx files are checked the same way', () => {
  const routes = table('server').replace("'./pages/home.qx'", "'./pages/home.tsx'")
  it('DOM in setup (the fix-it calls the mount import), interactive syntax, a user load into a static one', () => {
    const src = `import { state, load, mount } from '@qatjs/core'
export default function Home() {
  const n = state(0)
  document.title = 'Home'
  const me = load(() => fetch('/me'), { cache: 'user' })
  const deals = load(() => fetch('/d?u=' + me.data), { cache: 'static' })
  return <button on:click={() => n.set(n() + 1)}>{n()}{deals.data}</button>
}
`
    const ds = check({ 'src/layouts/shell.qx': SHELL, 'src/pages/home.tsx': src }, { modules: { 'src/routes.js': routes } })
    expect(codes(ds.filter((d) => d.severity === 'error')).sort()).toEqual(['QX-CACHE-LEAK', 'QX-SERVER-DOM'])
    expect(ds.find((d) => d.code === 'QX-SERVER-DOM')!.fix!.edits[0].text).toBe("mount(() => {\n  document.title = 'Home'\n})")
    // without the import there is nothing to call: no fix-it
    const bare = check({ 'src/layouts/shell.qx': SHELL, 'src/pages/home.tsx': `export default function Home() {\n  document.title = 'Home'\n  return <p />\n}\n` }, { modules: { 'src/routes.js': routes } })
    expect(bare.map((d) => [d.code, !!d.fix])).toEqual([['QX-SERVER-DOM', false]])
  })
})

// ---------------------------------------------------------------- the effective mode (QAT_MODE)
// A page's mode is its literal `mode`, else the default the toolchain passes (QAT_MODE), else
// client: routeMode, as `qatjs compress` builds the route.
describe('the effective mode: the literal, else the default (QAT_MODE), else client', () => {
  const dom = { 'pages/home.qx': `export default function Home() {\n  document.title = 'x'\n  return <p>x</p>\n}` }
  const run = (literal: string | null, mode: string | undefined, files: Record<string, string>) =>
    check({ 'src/layouts/shell.qx': SHELL, ...prefix(files) }, { modules: { 'src/routes.js': table(literal) }, env: ENV, ...(mode ? { mode } : {}) })
  it('QX-SERVER-DOM: absent on a client route, present with the default server or static', () => {
    expect(codes(run(null, undefined, dom))).toEqual([])
    expect(codes(run(null, 'client', dom))).toEqual([])
    const [d] = errors(run(null, 'server', dom), 'QX-SERVER-DOM')
    expect([d.file, d.line, d.message.includes('server route `/`')]).toEqual(['src/pages/home.qx', 2, true])
    expect(errors(run(null, 'static', dom), 'QX-SERVER-DOM')).toHaveLength(1)
  })
  it('a literal mode wins over the default, as in compress', () => {
    expect(errors(run('server', 'client', dom), 'QX-SERVER-DOM')).toHaveLength(1)
    expect(codes(run('client', 'server', dom))).toEqual([])
  })
  it("QX-SEO-CLIENT-ONLY: a cache: 'user' load shown, only when the default is static", () => {
    const user = { 'pages/home.qx': `export default function Home() {\n  let me = load(() => fetch('/me').then((x) => x.json()), { cache: 'user' })\n  return <p>{me.data}</p>\n}` }
    expect(warnings(run(null, undefined, user), 'QX-SEO-CLIENT-ONLY')).toEqual([])
    expect(warnings(run(null, 'server', user), 'QX-SEO-CLIENT-ONLY')).toEqual([])
    expect(warnings(run(null, 'static', user), 'QX-SEO-CLIENT-ONLY')[0].message).toContain('the static route `/`')
  })
  it('QX-SERVER-INTERACTIVE from the default: at the page call, without a fix-it (no literal to replace)', () => {
    const pure = { 'pages/home.qx': `import Note from '../components/note.qx'\nexport default function Home() { return <Note /> }`, 'components/note.qx': `export default function Note() { return <small>x</small> }` }
    const [d] = warnings(run(null, 'server', pure), 'QX-SERVER-INTERACTIVE')
    expect([d.file, d.line, d.col, d.fix]).toEqual(['src/routes.js', 4, 10, undefined])
  })
})

// ---------------------------------------------------------------- modes, suppression, the output
describe('modes and suppression', () => {
  it("QX-ROUTE-MODE: a mode that does not exist", () => {
    const [d] = app('ssr', { 'pages/home.qx': `export default function Home() { return <p/> }` })
    expect([d.code, d.file, d.message]).toEqual(['QX-ROUTE-MODE', 'src/routes.js', "The render mode 'ssr' is not one Qat knows"])
  })
  it('no mode is the client mode: nothing is checked', () => {
    expect(codes(app(null, { 'pages/home.qx': `export default function Home() {\n  document.title = 'x'\n  return <button on:click={() => 1}>x</button>\n}` }))).toEqual([])
  })
  it('qat-ignore on the line or the line above, and package.json#qat.lint', () => {
    const files = { 'pages/home.qx': `export default function Home() {\n  // qat-ignore QX-SERVER-DOM — the adapter polyfills it\n  document.title = 'x'\n  const w = window.innerWidth // qat-ignore server-dom\n  return <p>{w}</p>\n}` }
    expect(errors(app('server', files), 'QX-SERVER-DOM')).toEqual([])
    const routes = table('server').replace("{ mode: 'server' }", "{ mode: 'server' } /* qat-ignore QX-SERVER-INTERACTIVE */")
    const pure = { 'pages/home.qx': `import Note from '../components/note.qx'\nexport default function Home() { return <Note /> }`, 'components/note.qx': `export default function Note() { return <small>x</small> }` }
    expect(warnings(app('server', pure), 'QX-SERVER-INTERACTIVE')).toHaveLength(1)
    expect(warnings(app('server', pure, {}, routes), 'QX-SERVER-INTERACTIVE')).toEqual([])
    const off = check({ 'src/layouts/shell.qx': SHELL, 'src/pages/home.qx': `export default function Home() {\n  document.title = 'x'\n  return <p/>\n}` }, { modules: { 'src/routes.js': table('server') }, lint: { 'server-dom': 'warn' } })
    expect(off.map((d) => [d.code, d.severity])).toEqual([['QX-SERVER-DOM', 'warning']])
  })
  it('compile output is unchanged by the boundary facts', () => {
    const src = `export default function Home() {\n  let n = state(0)\n  let r = load(() => fetch('/x'), { cache: 'user' })\n  return <button on:click={() => n++}>{n}{r.data}</button>\n}`
    const a = compile(src, { filename: 'home.qx' })
    const b = compile(src, { filename: 'home.qx', boundary: true, graph: true })
    expect(b.code).toBe(a.code)
    expect(b.map).toEqual(a.map)
    expect(b.meta.boundary!.loads.map((l) => [l.name, l.cache])).toEqual([['r', 'user']])
  })
  it('the route table reports each page with its mode and what it runs', () => {
    const r = compileRoutes(`import { router, page, layout, guard } from '@qatjs/router'
export default router({
  '/': layout('./layouts/shell.qx', {
    '/': page('./pages/home.qx', { mode: 'static', load: () => 1 }),
    '/a': guard(() => true, page(() => import('./pages/a.qx'), { mode: 'island', catch: './pages/e.qx' })),
  }, { load: () => 2, catch: './pages/layout-error.qx' }),
  '*': page('./pages/404.qx', { mode: 'static' }),
})
`)
    expect(r.sites.map((s) => [s.path, s.file, s.mode, s.layouts, s.catches, s.runs.length])).toEqual([
      ['/', './pages/home.qx', 'static', ['./layouts/shell.qx'], ['./pages/layout-error.qx'], 2],
      ['/a', './pages/a.qx', 'island', ['./layouts/shell.qx'], ['./pages/layout-error.qx', './pages/e.qx'], 2],
      ['*', './pages/404.qx', 'static', [], [], 0],
    ])
    expect(r.routes.map((x) => x.mode)).toEqual(['static'])
    expect(r.lazy.sort()).toEqual(['./layouts/shell.qx', './pages/404.qx', './pages/e.qx', './pages/home.qx', './pages/layout-error.qx'])
  })
})
