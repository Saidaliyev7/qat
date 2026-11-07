// Corpus: what the server does not render (Phase 7b). QX-RESUME-STRUCTURE — a `cache: 'user'` value
// the server leaves out decides an {if}/{switch}, so that branch is built in the browser.
// QX-SEO-CLIENT-ONLY — content a crawler without JavaScript does not get: a `cache: 'user'` load
// shown on a static route, a deferred load filling the page's headings/title/meta on a server
// route, state filled in mount/effect/idle that decides a block or a heading.
import { describe, expect, it } from 'vitest'
import { type Diagnostic, check } from '../../src/index'

const table = (mode: string) => `import { router, page, layout } from '@qatjs/router'
export default router({
  '/': layout('./layouts/shell.qx', {
    '/': page('./pages/home.qx', { mode: '${mode}' }),
  }),
})
`
const SHELL = `export default function Shell({ children }) { return <main>{children}</main> }`
function app(mode: string, files: Record<string, string>): Diagnostic[] {
  const pre = Object.fromEntries(Object.entries(files).map(([k, v]) => ['src/' + k, v]))
  return check({ 'src/layouts/shell.qx': SHELL, ...pre }, { modules: { 'src/routes.js': table(mode) } })
}
const of = (ds: Diagnostic[], code: string) => ds.filter((d) => d.code === code)
const apply = (src: string, d: Diagnostic) => {
  let out = src
  for (const e of [...d.fix!.edits].sort((a, b) => b.start - a.start)) out = out.slice(0, e.start) + e.text + out.slice(e.end)
  return out
}

const USER_IF = `export default function Home() {
  let me = load(() => fetch('/api/me').then((r) => r.json()), { cache: 'user' })
  return <header>{if (me.data)}<a href="/account">Account</a>{else}<a href="/login">Sign in</a>{/if}</header>
}`

describe('QX-RESUME-STRUCTURE', () => {
  it("a cache: 'user' load decides an {if} on a static route: the branch is the browser's", () => {
    const [d] = of(app('static', { 'pages/home.qx': USER_IF }), 'QX-RESUME-STRUCTURE')
    expect(d.severity).toBe('warning')
    expect(d.message).toContain('`me`')
    expect(d.message).toContain('{if}')
    expect(d.related?.[0].line).toBe(3)
    expect(d.message).toContain('static route `/`')
    expect(d.line).toBe(2)
  })
  it('on a server route the user load renders per request: nothing to report', () => {
    expect(of(app('server', { 'pages/home.qx': USER_IF }), 'QX-RESUME-STRUCTURE')).toEqual([])
    expect(of(app('client', { 'pages/home.qx': USER_IF }), 'QX-RESUME-STRUCTURE')).toEqual([])
  })
  it("then: 'user' on a server route: the shared value renders, the user's own may flip the branch", () => {
    const src = USER_IF.replace("{ cache: 'user' }", "{ cache: 'user', then: 'user' }")
    const [d] = of(app('server', { 'pages/home.qx': src }), 'QX-RESUME-STRUCTURE')
    expect(d.message).toContain("cache: 'user', then: 'user'")
  })
  it('through a derived value, into a {switch}', () => {
    const src = `export default function Home() {
  let me = load(() => fetch('/api/me').then((r) => r.json()), { cache: 'user' })
  let role = derived(me.data?.role ?? 'guest')
  return <nav>{switch (role)}{case 'admin'}<a href="/admin">Admin</a>{default}<span>Welcome</span>{/switch}</nav>
}`
    const [d] = of(app('static', { 'pages/home.qx': src }), 'QX-RESUME-STRUCTURE')
    expect(d.message).toContain('{switch}')
  })
  it('through a prop, in a child component', () => {
    const ds = app('static', {
      'pages/home.qx': `import Menu from '../components/menu.qx'
export default function Home() {
  let me = load(() => fetch('/api/me').then((r) => r.json()), { cache: 'user' })
  return <Menu user={me.data} />
}`,
      'components/menu.qx': `export default function Menu({ user }) { return <ul>{if (user)}<li>Account</li>{/if}</ul> }`,
    })
    expect(of(ds, 'QX-RESUME-STRUCTURE').map((d) => d.file)).toEqual(['src/pages/home.qx'])
  })
  it('a user load shown only as text decides no structure', () => {
    const src = `export default function Home() {
  let me = load(() => fetch('/api/me').then((r) => r.json()), { cache: 'user' })
  return <p>{me.data?.name}</p>
}`
    expect(of(app('static', { 'pages/home.qx': src }), 'QX-RESUME-STRUCTURE')).toEqual([])
  })
  it('qat-ignore', () => {
    const src = USER_IF.replace('  let me', '  // qat-ignore QX-RESUME-STRUCTURE QX-SEO-CLIENT-ONLY\n  let me')
    const ds = app('static', { 'pages/home.qx': src })
    expect(of(ds, 'QX-RESUME-STRUCTURE')).toEqual([])
    expect(of(ds, 'QX-SEO-CLIENT-ONLY')).toEqual([])
  })
})

describe('QX-SEO-CLIENT-ONLY', () => {
  it("a cache: 'user' load shown on a static route, with the then: 'user' fix-it", () => {
    const src = `export default function Home() {
  let picks = load(() => fetch('/api/picks').then((r) => r.json()), { cache: 'user' })
  return <p>{picks.data?.title}</p>
}`
    const [d] = of(app('static', { 'pages/home.qx': src }), 'QX-SEO-CLIENT-ONLY')
    expect(d.severity).toBe('warning')
    expect(d.message).toContain("cache: 'user' load shown in <Home>")
    expect(apply(src, d)).toContain("{ cache: 'static', then: 'user' }")
    // and the fixed file is clean
    expect(of(app('static', { 'pages/home.qx': apply(src, d) }), 'QX-SEO-CLIENT-ONLY')).toEqual([])
  })
  it("a deferred load fills the page's <h1> on a server route: fix-it stream: 'critical'", () => {
    const src = `export default function Home() {
  let post = load(() => fetch('/api/post').then((r) => r.json()))
  return <article><h1>{post.data?.title}</h1></article>
}`
    const [d] = of(app('server', { 'pages/home.qx': src }), 'QX-SEO-CLIENT-ONLY')
    expect(d.message).toContain('fills <h1>')
    expect(apply(src, d)).toContain(".then((r) => r.json()), { stream: 'critical' })")
    expect(of(app('server', { 'pages/home.qx': apply(src, d) }), 'QX-SEO-CLIENT-ONLY')).toEqual([])
    // island too; static waits for every load (nothing to report)
    expect(of(app('island', { 'pages/home.qx': src }), 'QX-SEO-CLIENT-ONLY').length).toBe(1)
    expect(of(app('static', { 'pages/home.qx': src }), 'QX-SEO-CLIENT-ONLY')).toEqual([])
  })
  it("the fix-it goes into an options object; stream: 'deferred' written out keeps it streamed, silently", () => {
    const src = `export default function Home() {
  let post = load(() => fetch('/api/post').then((r) => r.json()), { key: 'post' })
  return <h2>{post.data?.title}</h2>
}`
    const [d] = of(app('server', { 'pages/home.qx': src }), 'QX-SEO-CLIENT-ONLY')
    expect(apply(src, d)).toContain("{ stream: 'critical', key: 'post' }")
    expect(of(app('server', { 'pages/home.qx': src.replace("{ key: 'post' }", "{ key: 'post', stream: 'deferred' }") }), 'QX-SEO-CLIENT-ONLY')).toEqual([])
  })
  it('a deferred load shown in a <p>, or in a component other than the page: not reported', () => {
    const p = `export default function Home() {
  let post = load(() => fetch('/api/post').then((r) => r.json()))
  return <p>{post.data?.title}</p>
}`
    expect(of(app('server', { 'pages/home.qx': p }), 'QX-SEO-CLIENT-ONLY')).toEqual([])
    const child = app('server', {
      'pages/home.qx': `import Card from '../components/card.qx'\nexport default function Home() { return <Card /> }`,
      'components/card.qx': `export default function Card() {\n  let x = load(() => fetch('/api/x').then((r) => r.json()))\n  return <h3>{x.data?.title}</h3>\n}`,
    })
    expect(of(child, 'QX-SEO-CLIENT-ONLY')).toEqual([])
  })
  it('a list filled in mount(): its items are the browser’s only', () => {
    const src = `export default function Home() {
  let items = state([])
  mount(() => {
    fetch('/api/items').then((r) => r.json()).then((x) => items.push(...x))
  })
  return <ul>{for (const i of items)}<li key={i.id}>{i.name}</li>{/for}</ul>
}`
    const [d] = of(app('server', { 'pages/home.qx': src }), 'QX-SEO-CLIENT-ONLY')
    expect(d.message).toContain('`items` is filled in mount()')
    // (the remedy is the fix line, B6)
    expect(d.args?.remedy).toContain('load(…)')
    expect(d.fix).toBeUndefined()
  })
  it('a heading set in effect(), a flag set in idle() deciding an {if}', () => {
    const src = `export default function Home() {
  let title = state('')
  let ready = state(false)
  effect(() => { title = 'Today' })
  idle(() => (ready = true))
  return <section><h1>{title}</h1>{if (ready)}<p>Extras</p>{/if}</section>
}`
    const ds = of(app('server', { 'pages/home.qx': src }), 'QX-SEO-CLIENT-ONLY')
    expect(ds.map((d) => /`(\w+)`/.exec(d.message)![1]).sort()).toEqual(['ready', 'title'])
  })
  it('a number filled in mount and shown in a <p>, a value set by a handler, a client route: not reported', () => {
    const src = `export default function Home() {
  let w = state(0)
  let n = state(0)
  mount(() => { w = window.innerWidth })
  return <section><p>{w}</p><button on:click={() => n++}>{n}</button>{if (n > 2)}<b>many</b>{/if}</section>
}`
    expect(of(app('server', { 'pages/home.qx': src }), 'QX-SEO-CLIENT-ONLY')).toEqual([])
    expect(of(app('client', { 'pages/home.qx': USER_IF }), 'QX-SEO-CLIENT-ONLY')).toEqual([])
  })
  // the controlled-prop pattern (9c B1; qat/ui had 17): a state that starts from a prop and follows
  // it in watch() renders the prop's value on the server — not the browser's only
  const controlled = (init: string, write: string, src = 'props.open') => ({
    'pages/home.qx': `import Panel from '../components/panel.qx'\nexport default function Home() { return <Panel open={true} value="x" items={[1]} /> }`,
    'components/panel.qx': `export default function Panel(props) {\n  let shown = ${init}\n  watch(${src}, (v) => (shown = ${write}))\n  return <section>{if (shown)}<h2>Open</h2>{/if}</section>\n}`,
  })
  it.each([
    ['a flag', 'state(!!props.open)', '!!v', 'props.open'],
    ['a value with a default', "state(props.value ?? '')", "v ?? ''", 'props.value'],
    ['a list, shallow', 'shallow(props.items)', 'v', 'props.items'],
    ['spaces differ', 'state( !! props.open )', '!!v', 'props.open'],
  ])('controlled prop, %s: not reported', (_, init, write, src) => {
    expect(of(app('server', controlled(init, write, src)), 'QX-SEO-CLIENT-ONLY')).toEqual([])
  })
  it('a watch() that writes something else than the prop it starts from: still reported', () => {
    expect(of(app('server', controlled('state(!!props.open)', '!v')), 'QX-SEO-CLIENT-ONLY')).toHaveLength(1)
    expect(of(app('server', controlled('state(false)', '!!v')), 'QX-SEO-CLIENT-ONLY')).toHaveLength(1)
    expect(of(app('server', controlled('state(!!props.open)', '!!v', 'props.closed')), 'QX-SEO-CLIENT-ONLY')).toHaveLength(1)
  })
})
