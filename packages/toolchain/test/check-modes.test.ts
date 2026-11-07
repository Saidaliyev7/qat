// `qatjs check --json` and render modes (additions §6.2.0): the server/client boundary through the
// real binary — the route table's modes, the import graph, env, suppression and the fix-its.
import { execFileSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { describe, expect, it } from 'vitest'

const bin = process.cwd() + '/packages/toolchain/bin/qatjs.js'
const dir = process.cwd() + '/packages/toolchain/test/.out/check-modes/'
const run = (...args: string[]) => {
  try {
    return { code: 0, out: execFileSync(process.execPath, [bin, ...args], { encoding: 'utf8' }) }
  } catch (e: any) {
    return { code: e.status as number, out: e.stdout as string }
  }
}
const write = (files: Record<string, string>) => {
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(dirname(dir + f), { recursive: true })
    writeFileSync(dir + f, text)
  }
}

rmSync(dir, { recursive: true, force: true })
write({
  'package.json': JSON.stringify({ name: 'modes-app', private: true, type: 'module', dependencies: { '@qatjs/core': '*', '@qatjs/router': '*', '@qatjs/load': '*', '@qatjs/store': '*', '@qatjs/form': '*', '@qatjs/head': '*' } }),
  '.env': 'API_SECRET=s3cret\nPUBLIC_API=/api\n',
  'src/routes.js': `import { router, page, layout } from '@qatjs/router'
export default router({
  '/': layout('./layouts/shell.qx', {
    '/': page('./pages/home.qx', { mode: 'server' }),
    '/deals': page('./pages/deals.qx', { mode: 'static' }),
    '/live': page('./pages/live.qx', { mode: 'island' }),
    '/app': page('./pages/app.qx'),
    '/odd': page('./pages/app.qx', { mode: 'edge' }),
  }),
})
`,
  'src/layouts/shell.qx': `export default function Shell({ children }) {\n  return <main>{children}</main>\n}\n`,
  'src/components/likes.qx': `export default function Likes() {\n  let n = state(0)\n  return <button on:click={() => n++}>{n}</button>\n}\n`,
  // pure: resumed for nothing on a server route ('island' would not run it)
  'src/components/badge.qx': `export default function Badge({ label }) {\n  return <span>{label}</span>\n}\n`,
  'src/stores/cart.js': `import { store } from '@qatjs/store'\nexport const cart = store({ state: { count: 0 } })\n`,
  // server: a browser API in setup, a private variable in a load, a global store, an interactive
  // child (fine: a server route resumes it) and a pure one (island mode would not run it)
  'src/pages/home.qx': `import Likes from '../components/likes.qx'
import { cart } from '../stores/cart.js'
export default function Home() {
  document.title = 'Home'
  let r = load(() => fetch(import.meta.env.API_SECRET).then((x) => x.json()))
  return <section><p>{cart.count} {r.data}</p><Likes /><Badge label="new" /></section>
}
import Badge from '../components/badge.qx'
`,
  // static: a user load flows into a static one
  'src/pages/deals.qx': `export default function Deals() {
  let me = load(() => fetch('/me').then((x) => x.json()), { cache: 'user' })
  let deals = load(() => fetch('/deals?u=' + me.data?.id).then((x) => x.json()), { cache: 'static' })
  return <p>{deals.data}</p>
}
`,
  // island: the interactive child is fine; the browser APIs are in mount and a handler
  'src/pages/live.qx': `import Likes from '../components/likes.qx'
export default function Live() {
  let w = state(0)
  mount(() => { w = window.innerWidth })
  return <section>{w}<button on:click={() => localStorage.setItem("seen", "1")}>seen</button><Likes /></section>
}
`,
  // client: anything goes (except a private variable, which reaches the browser in every mode)
  'src/pages/app.qx': `import { secret } from '../secret.js'
export default function App() {
  document.title = 'App'
  return <button on:click={() => history.back()}>{import.meta.env.PUBLIC_API}{secret}</button>
}
`,
  // env: a plain module the browser loads is checked; a Node script next to the app is not
  'src/secret.js': `export const secret = import.meta.env.API_SECRET\n`,
  'index.html': `<!doctype html><script type="module" src="/src/main.js"></script>`,
  'src/main.js': `import routes from './routes.js'\nconsole.log(routes, import.meta.env.MODE)\n`,
  'scripts/seed.js': `console.log(import.meta.env.API_SECRET)\n`,
})

const EXPECTED = [
  'src/pages/deals.qx:3:91 QX-CACHE-LEAK error',
  'src/pages/home.qx:4:3 QX-SERVER-DOM error',
  'src/pages/home.qx:5:44 QX-ENV-PRIVATE error',
  'src/routes.js:4:42 QX-SERVER-INTERACTIVE warning',
  "src/routes.js:8:44 QX-ROUTE-MODE error",
  "src/secret.js:1:39 QX-ENV-PRIVATE error",
  'src/stores/cart.js:2:21 QX-SERVER-GLOBAL error',
]
const line = (d: any) => `${d.file}:${d.line}:${d.col} ${d.code} ${d.severity}`

describe('qatjs check --json: render modes', () => {
  it('--no-types: each boundary rule once, at its place, with its fix-it, and exit 1', () => {
    const r = run('check', dir, '--no-types', '--json')
    expect(r.code).toBe(1)
    const ds = JSON.parse(r.out).diagnostics
    expect(ds.map(line)).toEqual(EXPECTED)
    const by = (code: string) => ds.find((d: any) => d.code === code)
    expect(by('QX-SERVER-DOM').fix.edits[0].text).toBe("mount(() => {\n  document.title = 'Home'\n})")
    expect(by('QX-SERVER-INTERACTIVE').message).toBe("The server route `/` resumes 1 component in the browser that do nothing there (<Badge>)")
    expect(by('QX-SERVER-INTERACTIVE').fix.edits[0].text).toBe("'island'")
    expect(by('QX-CACHE-LEAK').fix.edits[0].text).toBe("'user'")
    expect(by('QX-SERVER-GLOBAL').message).toContain('would leak')
    expect(by('QX-SERVER-GLOBAL').action).toContain('store.scoped')
    expect(by('QX-ENV-PRIVATE').message).toContain('API_SECRET')
  }, 30_000)

  it('with TypeScript: the same compiler diagnostics', () => {
    const r = run('check', dir, '--json')
    expect(r.code).toBe(1)
    expect(JSON.parse(r.out).diagnostics.filter((d: any) => d.code.startsWith('QX-')).map(line)).toEqual(EXPECTED)
  }, 30_000)

  it('package.json#qat.lint and qat-ignore suppress them', () => {
    write({ 'package.json': JSON.stringify({ name: 'modes-app', private: true, type: 'module', dependencies: { '@qatjs/core': '*', '@qatjs/router': '*', '@qatjs/load': '*', '@qatjs/store': '*', '@qatjs/form': '*', '@qatjs/head': '*' }, qat: { lint: { 'server-dom': 'off', 'cache-leak': 'warn' } } }) })
    write({ 'src/stores/cart.js': `import { store } from '@qatjs/store'\n// qat-ignore QX-SERVER-GLOBAL — one process per user (a desktop app)\nexport const cart = store({ state: { count: 0 } })\n` })
    const ds = JSON.parse(run('check', dir, '--no-types', '--json').out).diagnostics
    expect(ds.map(line)).toEqual([
      'src/pages/deals.qx:3:91 QX-CACHE-LEAK warning',
      'src/pages/home.qx:5:44 QX-ENV-PRIVATE error',
      'src/routes.js:4:42 QX-SERVER-INTERACTIVE warning',
      "src/routes.js:8:44 QX-ROUTE-MODE error",
      "src/secret.js:1:39 QX-ENV-PRIVATE error",
    ])
  }, 30_000)
})

// QAT_MODE: `qatjs check` resolves a page's mode as `qatjs compress` builds it — the literal `mode`,
// else QAT_MODE, else client (routeMode).
describe('qatjs check: QAT_MODE, as compress resolves it', () => {
  const app = process.cwd() + '/packages/toolchain/test/.out/check-modes-env/'
  rmSync(app, { recursive: true, force: true })
  const put = (files: Record<string, string>) => {
    for (const [f, text] of Object.entries(files)) {
      mkdirSync(dirname(app + f), { recursive: true })
      writeFileSync(app + f, text)
    }
  }
  const setup = (name: string) => `export default function ${name}() {\n  document.title = '${name}'\n  return <p>x</p>\n}\n`
  put({
    'package.json': JSON.stringify({ name: 'modes-env-app', private: true, type: 'module', dependencies: { '@qatjs/core': '*', '@qatjs/router': '*', '@qatjs/load': '*', '@qatjs/store': '*', '@qatjs/form': '*', '@qatjs/head': '*' } }),
    'src/routes.js': `import { router, page } from '@qatjs/router'\nexport default router({\n  '/': page('./pages/home.qx'),\n  '/admin': page('./pages/admin.qx', { mode: 'server' }),\n})\n`,
    'src/pages/home.qx': setup('Home'),
    'src/pages/admin.qx': setup('Admin'),
  })
  const checkWith = (mode: string | null, ...args: string[]) => {
    const env = { ...process.env }
    delete env.QAT_MODE
    if (mode) env.QAT_MODE = mode
    try {
      return execFileSync(process.execPath, [bin, 'check', app, ...args], { encoding: 'utf8', env })
    } catch (e: any) {
      return e.stdout as string
    }
  }
  const dom = (mode: string | null, ...args: string[]) =>
    JSON.parse(checkWith(mode, '--json', ...args))
      .diagnostics.filter((d: any) => d.code === 'QX-SERVER-DOM')
      .map(line)

  it('--no-types: absent on a client route without QAT_MODE, present with QAT_MODE=server or static; a literal mode wins over QAT_MODE=client', () => {
    expect(dom(null, '--no-types')).toEqual(['src/pages/admin.qx:2:3 QX-SERVER-DOM error'])
    expect(dom('server', '--no-types')).toEqual(['src/pages/admin.qx:2:3 QX-SERVER-DOM error', 'src/pages/home.qx:2:3 QX-SERVER-DOM error'])
    expect(dom('static', '--no-types')).toEqual(['src/pages/admin.qx:2:3 QX-SERVER-DOM error', 'src/pages/home.qx:2:3 QX-SERVER-DOM error'])
    expect(dom('client', '--no-types')).toEqual(['src/pages/admin.qx:2:3 QX-SERVER-DOM error'])
  }, 60_000)

  it('with TypeScript (checkAll): the same', () => {
    expect(dom(null)).toEqual(['src/pages/admin.qx:2:3 QX-SERVER-DOM error'])
    expect(dom('server')).toEqual(['src/pages/admin.qx:2:3 QX-SERVER-DOM error', 'src/pages/home.qx:2:3 QX-SERVER-DOM error'])
  }, 60_000)

  it('--json carries what the text output reports', () => {
    const json = JSON.parse(checkWith('server', '--no-types', '--json')).diagnostics.map((d: any) => `${d.file}:${d.line}:${d.col} ${d.severity} ${d.code}`)
    const text = checkWith('server', '--no-types').split('\n').filter((l) => / QX-/.test(l)).map((l) => l.split(' ').slice(0, 3).join(' '))
    expect(json).toContain('src/pages/home.qx:2:3 error QX-SERVER-DOM')
    expect(text).toEqual(json)
  }, 60_000)
})
