// @vitest-environment happy-dom
// `qatjs migrate` on examples/migrate/react-checkout (hooks, react-router, react-query, zustand,
// styled-components, context): ≥ 70% of React constructs converted automatically, output that the
// Qat compiler accepts as is, the §11 dictionary, and `--audit`.
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { compile } from '@qatjs/compiler'
import { beforeAll, describe, expect, it } from 'vitest'
import { app } from '../../compiler/test/harness'
import { audit, migrateProject } from '../src/migrate.js'

const sample = join(process.cwd(), 'examples/migrate/react-checkout')
const out = (to: string) => join(process.cwd(), `packages/toolchain/test/.out/migrate-${to}`)
const reports: Record<string, ReturnType<typeof migrateProject>> = {}
const read = (to: string, f: string) => readFileSync(join(out(to), f), 'utf8')

beforeAll(() => {
  for (const to of ['tsx', 'qx'] as const) {
    rmSync(out(to), { recursive: true, force: true })
    cpSync(sample, out(to), { recursive: true })
    reports[to] = migrateProject(out(to), { to })
  }
})

describe.each(['tsx', 'qx'] as const)('qatjs migrate --to %s', (to) => {
  const ext = to === 'tsx' ? '.tsx' : '.qx'
  it('converts ≥ 70% of the React constructs automatically', () => {
    const r = reports[to]
    expect(r.constructs).toBeGreaterThan(100)
    expect(r.coverage).toBeGreaterThanOrEqual(0.7)
  })

  it('every converted file compiles with no diagnostics', () => {
    for (const f of reports[to].files) {
      if (!f.out || !/\.(tsx|qx)$/.test(f.out)) continue
      const c = compile(read(to, f.out), { filename: join(out(to), f.out) })
      expect(c.diagnostics.map((d) => `${f.out}:${d.line} ${d.code}`)).toEqual([])
    }
  })

  it('renames files (JSX → ' + ext + ', main → .js), fixes import paths, writes routes.js, updates index.html', () => {
    const files = reports[to].files.map((f) => f.out)
    expect(files).toEqual(expect.arrayContaining([`src/App${ext}`, `src/pages/Checkout${ext}`, `src/pages/Cart${ext}`, `src/components/Summary${ext}`, 'src/main.js', 'src/store/cart.js', 'src/routes.js']))
    expect(existsSync(join(out(to), 'src/pages/Checkout.jsx'))).toBe(false)
    expect(read(to, 'src/pages/Checkout' + ext)).toContain(`import Summary from "../components/Summary${ext}"`)
    expect(read(to, 'src/routes.js')).toContain(`'/': layout("./App${ext}", {\n    "/cart": page("./pages/Cart${ext}"),\n    "/checkout": page("./pages/Checkout${ext}"),\n    "/checkout/:step": page("./pages/Checkout${ext}"),`)
    expect(read(to, 'src/main.js')).toBe(`import { render } from '@qatjs/core'\nimport routes from "./routes.js"\n\nrender(routes, document.getElementById('root'))\n`)
    expect(read(to, 'index.html')).toContain('<script type="module" src="/src/main.js"></script>')
  })

  it('what it cannot convert is a TODO:qat with the original', () => {
    const checkout = read(to, 'src/pages/Checkout' + ext)
    expect(checkout).toContain("// TODO:qat styled Button: ${(p) => (p.disabled ? '#999' : p.theme.primary)} reads the theme")
    expect(checkout).toContain('// TODO:qat original styled template:\n// styled.button`')
    // (a NavLink that only links is an <a>: the router marks the link to the page being shown, D351)
    expect(read(to, 'src/App' + ext)).not.toContain('TODO:qat NavLink')
    expect(read(to, 'src/App' + ext)).toContain('<a href="/cart">Cart</a>')
  })
  it('a forwardRef that only hands its ref on: the element is what the component exposes, once it is there (D350)', () => {
    const input = read(to, 'src/components/Input' + ext)
    expect(input).toContain('mount(() => expose(forwardedRef))')
    expect(input).toContain('<input ref={forwardedRef}')
    expect(input).not.toContain('TODO:qat')
  })
})

describe('the dictionary (main spec §11), --to tsx', () => {
  const c = () => read('tsx', 'src/pages/Checkout.tsx')
  it('useState → state; setX(v) → x.set(v); reads are calls', () => {
    expect(c()).toContain("const name = state('')")
    expect(c()).toContain('attempts.set((n) => n + 1)')
    expect(c()).toContain('order.mutate({ name: name(), email: email(), country: country(), items: items() })')
  })
  it('useMemo → derived, useCallback removed, useEffect([]) → mount, useEffect([a]) → effect, useRef → let + .current gone', () => {
    expect(c()).toContain("const valid = derived(() => name().length > 1 && email().includes('@') && agree())")
    expect(c()).toContain('const submit = (e) => {')
    expect(c()).toContain('mount(() => {\n    nameInput.focus()\n  })')
    expect(c()).toContain('effect(() => {\n    document.title = `Checkout (${items().length})`\n  })')
    expect(c()).toContain('let nameInput: any')
  })
  it('useContext → inject (with the createContext default); Provider → provide with live getters', () => {
    expect(c()).toContain('const theme = inject(ThemeContext) ?? ThemeContext.default')
    expect(read('tsx', 'src/theme.js')).toBe("export const ThemeContext = { default: { primary: '#0a7', highlight: false } }\n")
    expect(read('tsx', 'src/App.tsx')).toContain("provide(ThemeContext, { get primary() { return dark() ? '#7cf' : '#0a7' }, get highlight() { return dark() } })")
  })
  it('react-router: params(), query(), navigate(), <Link> → <a href>', () => {
    expect(c()).toContain('const routeParams = params()')
    expect(c()).toContain("const country = state(query('country', '')() || 'DE')")
    expect(c()).toContain("navigate('/done')")
    expect(c()).toContain('<a href="/cart" class="back">Back to cart</a>')
  })
  it('react-query: useQuery → load (key as a function), useMutation → mutate() with a pending state', () => {
    expect(c()).toContain("const shippingQuery = load(() => fetchShipping(country()), { key: () => ['shipping', country()] })")
    expect(c()).toContain('<If when={shippingQuery.loading()} fallback={<p class="shipping">Shipping: ${shippingQuery.data().price}</p>}>')
    expect(c()).toContain('disabled={!valid() || orderPending()}')
  })
  it('JSX: class, for, onEvent kept, bind:value / bind:checked, && → <If>, .map → <For key>', () => {
    expect(c()).toContain('<label for="name">Name</label>')
    expect(c()).toContain('<input bind:value={name} id="name" ref={nameInput} />')
    expect(c()).toContain('<input bind:checked={agree} type="checkbox" />')
    // (React's onSubmit stays: Qat's name for on:submit on an element, 9b B3)
    expect(c()).toContain('<form class="form" onSubmit={submit}>')
    expect(read('tsx', 'src/components/Summary.tsx')).toContain('<For each={items} key={(item) => item.id}>{(item) => <p class="row" style={{ \'--row-0\': (undefined) ? 700 : 400 }}>')
  })
  it('zustand → store(): state, derived, actions as writes; selectors → the store’s signals', () => {
    const cart = read('tsx', 'src/store/cart.js')
    expect(cart).toContain("import { store } from '@qatjs/store'\n\nexport const cart = store({")
    expect(cart).toContain('total: (s) => s.items.reduce((n, i) => n + i.price * i.qty, 0),')
    expect(cart).toContain('    clear(s) {\n      s.items = []\n      s.coupon = null\n    },')
    expect(c()).toContain('const items = cart.items\n  const total = cart.total\n  const clear = cart.clear')
  })
  it('styled-components → a class, CSS next to the file, custom properties for interpolations', () => {
    expect(read('tsx', 'src/components/Summary.css')).toBe('.box {\n  padding: 16px;\n  border: 1px solid #ddd;\n  background: var(--box-0);\n}\n\n.row {\n  display: flex;\n  justify-content: space-between;\n  font-weight: var(--row-0);\n}\n')
    expect(read('tsx', 'src/components/Summary.tsx')).toContain(`import './Summary.css' with { scope: 'component' }`)
    expect(read('tsx', 'src/components/Summary.tsx')).toContain(`<aside class="box" style={{ '--box-0': (highlight) ? '#fffbe6' : 'white' }}>`)
  })
  it('useReducer → state + dispatch; a custom hook gets accessors (the closure rule)', () => {
    const cart = read('tsx', 'src/pages/Cart.tsx')
    expect(cart).toContain('const dispatch = (action: any) => stateValue.set(reducer(stateValue(), action))')
    expect(cart).toContain('const filter = useDebounce(() => stateValue().filter, () => 200)')
    expect(read('tsx', 'src/hooks/useDebounce.js')).toBe("import { effect, signal } from '@qatjs/core'\n\nexport function useDebounce(value, ms) {\n  const debounced = signal(value())\n  effect(() => {\n    const t = setTimeout(() => debounced.set(value()), ms())\n    return () => clearTimeout(t)\n  })\n  return debounced\n}\n")
  })
})

describe('--to qx', () => {
  it('state variables are plain names; blocks; <style> in the file', () => {
    const c = read('qx', 'src/pages/Checkout.qx')
    expect(c).toContain("let name = state('')")
    expect(c).toContain('(attempts = attempts + 1)')
    expect(c).toContain('{if (shippingQuery.loading)}<p>Loading shipping…</p>{else}<p class="shipping">Shipping: ${shippingQuery.data.price}</p>{/if}')
    expect(c).toContain('<style>\n.form {')
    expect(read('qx', 'src/components/Summary.qx')).toContain('{for (const item of items)}<p class="row" key={item.id}')
  })

  it('the migrated Summary runs: rows, the empty state and the styled custom properties', async () => {
    const t = await app({ 'Summary.qx': read('qx', 'src/components/Summary.qx') }, { items: [{ id: 1, name: 'Kettle', qty: 2, price: 40 }], total: 80, highlight: true })
    expect(t.text()).toBe('Kettle × 2$80Total$80')
    expect(t.q('aside').style.getPropertyValue('--box-0')).toBe('#fffbe6')
    expect(t.all('p.row').map((p) => p.style.getPropertyValue('--row-0'))).toEqual(['400', '700'])
  })
})

describe.each(['tsx', 'qx'])('render props, children as a function, early returns (--to %s), running', (to) => {
  it('the migrated Orders page: the list appears when an order is added; the countdown is the parent’s markup', async () => {
    const ext = to === 'tsx' ? '.tsx' : '.qx'
    const flat = (f: string) => read(to, f).replace(/"\.\.\/components\/(\w+)\.(?:tsx|qx|js)"/g, "'./$1" + ext + "'")
    const t = await app({ ['Orders' + ext]: flat('src/pages/Orders' + ext), ['Countdown' + ext]: flat('src/components/Countdown' + ext), ['OrderList' + ext]: flat('src/components/OrderList' + ext) })
    expect(t.q('.countdown').textContent).toBe('Offer ends in 30s')
    expect(t.q('.empty').textContent).toBe('No orders yet')
    t.q('button').click()
    t.q('button').click()
    expect(t.all('.order').map((o) => o.textContent)).toEqual(['#1: $10', '#2: $10'])
    expect(t.q('.total').textContent).toBe('Total 20')
    expect(t.q('.empty')).toBe(null)
  })
})

describe('qatjs migrate --audit', () => {
  it('classifies every dependency', () => {
    const rows = Object.fromEntries(audit(sample).map((r) => [r.name, [r.verdict, r.detail]]))
    expect(Object.keys(rows).length).toBe(17)
    expect(rows['@testing-library/react']).toBeUndefined()
    expect(rows.react).toEqual(['replaced by', 'qat'])
    expect(rows['react-router-dom']).toEqual(['replaced by', '@qatjs/router'])
    expect(rows['@tanstack/react-query']).toEqual(['replaced by', '@qatjs/load'])
    expect(rows.zustand).toEqual(['replaced by', '@qatjs/store'])
    expect(rows['styled-components'][0]).toBe('replaced by')
    expect(rows['react-hook-form']).toEqual(['replaced by', '@qatjs/form'])
    expect(rows['react-helmet-async']).toEqual(['replaced by', '@qatjs/head'])
    expect(rows['@mui/material'][0]).toBe('keep via bridge-react')
    expect(rows.recharts[0]).toBe('keep via bridge-react')
    expect(rows['date-fns']).toEqual(['works as is', 'framework-independent'])
    expect(rows.zod[0]).toBe('works as is')
    expect(rows.next[0]).toBe('no equivalent')
  })

  it('the CLI: --audit prints the table; --dry --json reports without writing', () => {
    const bin = join(process.cwd(), 'packages/toolchain/bin/qatjs.js')
    const table = execFileSync(process.execPath, [bin, 'migrate', sample, '--audit'], { encoding: 'utf8' })
    expect(table).toMatch(/^react +replaced by +qat$/m)
    expect(table).toMatch(/^@mui\/material +keep via bridge-react +React components/m)
    const json = JSON.parse(execFileSync(process.execPath, [bin, 'migrate', sample, '--dry', '--json'], { encoding: 'utf8' }))
    expect(json.coverage).toBeGreaterThanOrEqual(0.7)
    expect(existsSync(join(sample, 'src/pages/Checkout.jsx'))).toBe(true) // untouched
  })
})

describe('react-router 5: route guard wrappers and HashRouter (Phase 6 dictionary entries)', () => {
  const dir = join(process.cwd(), 'packages/toolchain/test/.out/migrate-guards')
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ name: 'guards', dependencies: { react: '17', 'react-router-dom': '5' } }),
    'src/index.jsx': "import ReactDOM from 'react-dom'\nimport { App } from './App'\nReactDOM.render(<App />, document.getElementById('root'))\n",
    'src/auth.js': 'export const isLoggedIn = () => Boolean(localStorage.getItem("token"))\n',
    'src/App.jsx': `import { HashRouter, Redirect, Route, Switch } from 'react-router-dom'
import { isLoggedIn } from './auth'
import { Home } from './Home'
import { Login } from './Login'
import { Settings } from './Settings'

export function App() {
  const local = isLoggedIn()
  return (
    <HashRouter>
      <a href="/#/settings">Settings</a>
      <Switch>
        <GuestOnly exact path="/login" logged={isLoggedIn()}>
          <Login />
        </GuestOnly>
        <UserOnly exact path="/settings" logged={local}>
          <Settings />
        </UserOnly>
        <Route exact path="/">
          <Home />
        </Route>
      </Switch>
    </HashRouter>
  )
}

function GuestOnly({ children, logged, ...rest }) {
  return (
    <Route {...rest}>
      {children}
      {logged && <Redirect to="/" />}
    </Route>
  )
}

function UserOnly({ children, logged, ...rest }) {
  return (
    <Route {...rest}>
      {children}
      {!logged && <Redirect to="/login" />}
    </Route>
  )
}
`,
    'src/Home.jsx': 'export function Home() {\n  return <h1>Home</h1>\n}\n',
    'src/Login.jsx': 'export function Login() {\n  return <h1>Login</h1>\n}\n',
    'src/Settings.jsx': 'export function Settings() {\n  return <h1>Settings</h1>\n}\n',
  }
  let report: ReturnType<typeof migrateProject>
  beforeAll(async () => {
    const { mkdirSync, writeFileSync } = await import('node:fs')
    const { dirname } = await import('node:path')
    rmSync(dir, { recursive: true, force: true })
    for (const [f, text] of Object.entries(files)) mkdirSync(dirname(join(dir, f)), { recursive: true }), writeFileSync(join(dir, f), text)
    report = migrateProject(dir, { to: 'tsx' })
  })

  it('a wrapper whose condition the routes can import becomes guard() in routes.js, with the import', () => {
    const routes = readFileSync(join(dir, 'src/routes.js'), 'utf8')
    expect(routes).toContain("import { guard, layout, page, router } from '@qatjs/router'")
    expect(routes).toContain('import { isLoggedIn } from "./auth.js"')
    expect(routes).toContain('"/login": guard(() => !isLoggedIn(), page(() => import("./Login.jsx").then((m) => m.Login)), { redirect: "/" }),')
  })

  it('one whose condition is the layout’s own value keeps the guard, with a TODO:qat naming the value', () => {
    const routes = readFileSync(join(dir, 'src/routes.js'), 'utf8')
    expect(routes).toContain("// TODO:qat: local is App's: read the same value here")
    expect(routes).toContain('"/settings": guard(() => local, page(() => import("./Settings.jsx").then((m) => m.Settings)), { redirect: "/login" }),')
  })

  it('the wrapper definitions are gone; HashRouter: links become paths, old /#/ URLs land on their path', () => {
    const app = readFileSync(join(dir, 'src/App.tsx'), 'utf8')
    expect(app).not.toContain('function GuestOnly')
    expect(app).not.toContain('HashRouter')
    expect(app).toContain('href="/settings"')
    expect(readFileSync(join(dir, 'src/index.js'), 'utf8')).toContain("if (location.hash.startsWith('#/')) history.replaceState(null, '', location.hash.slice(1))")
    expect(report.unresolved).toEqual([['route guard wrapper', 1]])
  })
})

describe('qatjs migrate --keep-unconverted (D122): what still holds React runs as a React island', () => {
  const dir = join(process.cwd(), 'packages/toolchain/test/.out/migrate-keep')
  const files: Record<string, string> = {
    'package.json': JSON.stringify({ name: 'keep', dependencies: { react: '^18.3.0', 'react-dom': '^18.3.0', 'react-router-dom': '^5.3.0' }, devDependencies: { 'react-scripts': '5.0.0' } }),
    'public/index.html': '<!doctype html><html><head><link rel="icon" href="%PUBLIC_URL%/favicon.ico"><title>keep</title></head><body><div id="root"></div></body></html>',
    'src/index.jsx': "import ReactDOM from 'react-dom'\nimport { App } from './App'\nReactDOM.render(<App />, document.getElementById('root'))\n",
    'src/store.js': 'let n = 0\nexport const store = { get: () => n, inc: () => n++ }\n',
    'src/useCount.js': "import { useState } from 'react'\nimport { store } from './store'\nexport function useCount() {\n  const [n] = useState(store.get())\n  return n\n}\n",
    'src/Header.jsx': "import { NavLink } from 'react-router-dom'\nimport { useCount } from './useCount'\n\nexport function Header() {\n  const n = useCount()\n  return <nav><NavLink to=\"/\" activeClassName=\"on\">Home {n}</NavLink></nav>\n}\n",
    'src/App.jsx': "import { BrowserRouter, Route, Switch } from 'react-router-dom'\nimport { Header } from './Header'\nimport { Home } from './Home'\n\nexport function App() {\n  return (\n    <BrowserRouter>\n      <Header />\n      <Switch>\n        <Route exact path=\"/\">\n          <Home />\n        </Route>\n      </Switch>\n    </BrowserRouter>\n  )\n}\n",
    'src/Home.jsx': 'export function Home() {\n  return <h1>Home</h1>\n}\n',
  }
  let report: ReturnType<typeof migrateProject>
  beforeAll(async () => {
    const { mkdirSync, writeFileSync } = await import('node:fs')
    const { dirname } = await import('node:path')
    rmSync(dir, { recursive: true, force: true })
    for (const [f, text] of Object.entries(files)) mkdirSync(dirname(join(dir, f)), { recursive: true }), writeFileSync(join(dir, f), text)
    report = migrateProject(dir, { to: 'tsx', keepUnconverted: true })
  })

  it('the file left with a TODO becomes an island over its original; the rest is converted', () => {
    expect(report.bridged).toEqual([{ file: 'src/Header.jsx', react: 'src/Header.react.jsx', constructs: 1 }])
    const wrapper = readFileSync(join(dir, 'src/Header.tsx'), 'utf8')
    expect(wrapper).toContain("import { createRoot } from 'react-dom/client'")
    expect(wrapper).toContain("import { island } from '@qatjs/bridge-react/island'")
    expect(wrapper).toContain('export const Header = island(React_Header, { createElement, createRoot })')
    expect(wrapper).toMatch(/\/\/ TODO:qat NavLink/)
    const original = readFileSync(join(dir, 'src/Header.react.jsx'), 'utf8')
    expect(original.startsWith('/** @jsxImportSource react */\n')).toBe(true)
    expect(original).toContain('<NavLink to="/" activeClassName="on">')
  })

  it('what the island imports that migrate changed comes along as React; a plain module is shared', () => {
    const original = readFileSync(join(dir, 'src/Header.react.jsx'), 'utf8')
    expect(original).toContain("from './useCount.react.js'")
    const hook = readFileSync(join(dir, 'src/useCount.react.js'), 'utf8')
    expect(hook).toContain("import { useState } from 'react'")
    expect(hook).toContain("from './store.js'") // the one store, not a copy
    expect(existsSync(join(dir, 'src/store.react.js'))).toBe(false)
    expect(report.islandPackages).toEqual(['react', 'react-router-dom'])
  })

  it('create-react-app: public/index.html becomes the page, with the entry as its module script', () => {
    const page = readFileSync(join(dir, 'index.html'), 'utf8')
    expect(page).toContain('href="/favicon.ico"')
    expect(page).toContain('<script type="module" src="/src/index.js"></script>')
    expect(existsSync(join(dir, 'public/index.html'))).toBe(false)
  })

  it('--write-package keeps React and the packages islands import, and adds the bridge and the replacements', async () => {
    const { writePackage } = await import('../src/migrate.js')
    const { changes } = writePackage(dir, { write: false, keepReact: true, keep: report.islandPackages })
    expect(changes.kept).toEqual(expect.arrayContaining(['react', 'react-dom', 'react-router-dom']))
    expect(changes.removed).toEqual(['react-scripts'])
    expect(changes.added).toEqual(expect.arrayContaining(['@qatjs/bridge-react', '@qatjs/router', '@qatjs/core']))
  })

  it('the converted files compile; the island and its copies are left to React', () => {
    for (const f of ['src/Header.tsx', 'src/App.tsx', 'src/Home.jsx']) {
      const code = readFileSync(join(dir, f), 'utf8')
      expect(compile(code, { filename: f }).diagnostics.filter((d) => d.severity === 'error'), f).toEqual([])
    }
  })
})

describe('the outside review’s findings on migrate (14 D: M2, M3, M4, M5)', () => {
  const dir = join(process.cwd(), 'packages/toolchain/test/.out/migrate-14d')
  const fresh = () => {
    rmSync(dir, { recursive: true, force: true })
    cpSync(sample, dir, { recursive: true, filter: (p) => !p.includes('node_modules') })
  }
  // (every file under src/, by Node: Windows has no `find`, 14 D)
  const snapshot = () => Object.fromEntries((readdirSync(join(dir, 'src'), { recursive: true, withFileTypes: true }) as any[]).filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name)).sort().map((f) => [f, readFileSync(f, 'utf8')]))
  it('M2: run on its own output, it converts nothing and changes no file; --write-package still writes package.json', async () => {
    fresh()
    const { migrate } = await import('../src/migrate.js')
    const said: string[] = []
    await migrate(dir, { log: (s: string) => said.push(s) })
    const once = snapshot()
    await migrate(dir, { writePackage: true, log: (s: string) => said.push(s) })
    expect(snapshot()).toEqual(once)
    expect(said.join('\n')).toMatch(/already migrated: \d+ source files import qat/)
    expect(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).dependencies['@qatjs/core']).toBeTruthy()
  })
  it('M4: without --write-package it says package.json does not run yet, and the command', async () => {
    fresh()
    const { migrate } = await import('../src/migrate.js')
    const said: string[] = []
    await migrate(dir, { log: (s: string) => said.push(s) })
    // (the app's own folder in the command, and the package the app must list — it named `qat`, D375)
    expect(said.join('\n')).toMatch(/it lists no @qatjs\/core, so the app does not run yet — run `qatjs migrate \S+ --write-package`/)
  })
  it('M3: a .tsx made from JavaScript says so; a callback gets the arguments it declares; the classes React used are warnings', async () => {
    fresh()
    const { migrate } = await import('../src/migrate.js')
    await migrate(dir, { writePackage: true, log: () => {} })
    expect(readFileSync(join(dir, 'src/App.tsx'), 'utf8').split('\n')[0]).toBe('// @ts-nocheck — migrated from JavaScript (App.jsx): add its types, then remove this line')
    const checkout = readFileSync(join(dir, 'src/pages/Checkout.tsx'), 'utf8')
    expect(checkout).not.toContain('(result, vars)')
    expect(JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).qat.lint).toEqual({ 'class-unknown': 'warn' })
  })
  it('the entry keeps its imports for effect, and a namespace import stays one (HospitalRun, 14 D)', async () => {
    fresh()
    const main = join(dir, 'src/main.jsx')
    writeFileSync(main, readFileSync(main, 'utf8').replace("import App from './App'", "import './theme.js'\nimport App from './App'\nimport * as theme from './theme.js'\nimport tokens, * as all from './theme.js'\nconsole.log(theme, tokens, all)"))
    const { migrate } = await import('../src/migrate.js')
    await migrate(dir, { log: () => {} })
    const entry = readFileSync(join(dir, 'src/main.js'), 'utf8')
    expect(entry).toMatch(/^import '\.\/theme\.js'$/m)
    expect(entry).toContain('import * as theme from "./theme.js"')
    expect(entry).toContain('import tokens, * as all from "./theme.js"')
    expect(entry).not.toContain('{ *')
  })
  it('a package the migrated code still imports stays in package.json, and it says so (HospitalRun, 14 D)', async () => {
    fresh()
    const pj = join(dir, 'package.json')
    writeFileSync(pj, readFileSync(pj, 'utf8').replace('"zustand"', '"react-redux": "^9.2.0",\n    "zustand"'))
    writeFileSync(join(dir, 'src/Held.jsx'), "import { useSelector } from 'react-redux'\nexport function Held() {\n  const n = useSelector((s) => s.n)\n  return <p>{n}</p>\n}\n")
    const { migrate } = await import('../src/migrate.js')
    const said: string[] = []
    await migrate(dir, { writePackage: true, log: (s: string) => said.push(s) })
    expect(readFileSync(join(dir, existsSync(join(dir, 'src/Held.tsx')) ? 'src/Held.tsx' : 'src/Held.jsx'), 'utf8')).toContain("from 'react-redux'")
    expect(JSON.parse(readFileSync(pj, 'utf8')).dependencies['react-redux']).toBe('^9.2.0')
    expect(said.join('\n')).toContain('kept react-redux (the migrated code still imports it')
    // (@mui/material and recharts stay, in bridge-react islands: on the app's React)
    expect(JSON.parse(readFileSync(pj, 'utf8')).dependencies).toMatchObject({ react: '^19.2.0', 'react-dom': '^19.2.0', '@mui/material': '^7.3.4' })
    expect(said.join('\n')).toContain('kept react, react-dom (the React libraries kept run on it, in bridge-react islands)')
  })
  it("CRA's and Vite's variables are import.meta.env.PUBLIC_*; one no .env defines is `runtime` (HospitalRun, 14 D)", async () => {
    fresh()
    writeFileSync(join(dir, '.env'), 'REACT_APP_TITLE=Shop\n')
    writeFileSync(join(dir, 'src/config.js'), "export const api = process.env.REACT_APP_API\nexport const title = process.env.REACT_APP_TITLE\nexport const vite = import.meta.env.VITE_TITLE\nexport const sw = `${process.env.PUBLIC_URL}/sw.js`\nexport const mode = process.env.NODE_ENV\n")
    const { migrate } = await import('../src/migrate.js')
    const said: string[] = []
    await migrate(dir, { log: (s: string) => said.push(s) })
    const code = readFileSync(join(dir, 'src/config.js'), 'utf8')
    expect(code).toContain('export const api = import.meta.env.PUBLIC_API')
    expect(code).toContain('export const title = import.meta.env.PUBLIC_TITLE')
    expect(code).toContain('export const vite = import.meta.env.PUBLIC_TITLE')
    expect(code).toContain("`${import.meta.env.BASE_URL.replace(/\\/$/, '')}/sw.js`")
    expect(code).toContain('process.env.NODE_ENV')
    const env = readFileSync(join(dir, '.env'), 'utf8')
    expect(env).toMatch(/^PUBLIC_TITLE=Shop$/m)
    expect(env).toMatch(/^PUBLIC_API=runtime$/m)
    expect(env).not.toMatch(/^PUBLIC_TITLE=runtime$/m)
    expect(said.join('\n')).toContain('.env: PUBLIC_API = runtime')
    rmSync(join(dir, '.env'))
  })
  it('M5: the layout alone at a URL no route matches, as React showed it: "/" and "*" render the layout', () => {
    const routes = read('tsx', 'src/routes.js')
    expect(routes).toContain('"/": page(() => () => null)')
    expect(routes).toContain('"*": page(() => () => null)')
  })
})
