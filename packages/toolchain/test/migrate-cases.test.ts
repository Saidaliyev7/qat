// @vitest-environment happy-dom
// `qatjs migrate`, on React written the ways people write it (D343): each case converted, compiled
// and — where the conversion was silently wrong — run. A setter passed down, a setter below an
// early return, a fragment at the root, a functional update whose parameter is also a property.
import { describe, expect, it } from 'vitest'
import { compile } from '../../compiler/src/index'
import { app } from '../../compiler/test/harness'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { convert, migrateProject, residual } from '../src/migrate.js'
import { tsAliases } from '../src/migrate-paths.js'
import { parseJSONC } from '../src/jsonc.js'

/** (the harness links the files of a case by their single-quoted specifiers) */
const single = (code: string) => code.replace(/"(\.\/[^"]+)"/g, "'$1'")
/** a project of `files` migrated to .qx: its files as they are afterwards */
function project(files: Record<string, string>): Record<string, string> {
  const dir = mkdtempSync(join(tmpdir(), 'qat-migrate-cases-'))
  mkdirSync(join(dir, 'src'))
  writeFileSync(join(dir, 'package.json'), '{ "name": "m", "dependencies": { "react": "^19.0.0" } }')
  for (const [name, src] of Object.entries(files)) writeFileSync(join(dir, 'src', name), src)
  const r = migrateProject(dir, { to: 'qx' })
  return Object.fromEntries(r.files.map((f: any) => [f.out.split(/[\\/]/).pop(), readFileSync(join(dir, f.out), 'utf8')]))
}

const qx = (src: string): string => convert(src, { file: 'a.jsx', to: 'qx' }).code
const errors = (code: string) => compile(code, { filename: 'a.qx' }).diagnostics.filter((d) => d.severity === 'error').map((d) => d.code)

describe('qatjs migrate: cases', () => {
  it('a setter given to a child sets the state — also when the state is called `value`', async () => {
    const code = qx(`import { useState } from 'react'
function Child({ onPick }) { return <button onClick={() => onPick(3)}>pick</button> }
export default function Parent({ initial = 1 }) {
  const [value, setValue] = useState(initial)
  return <div><Child onPick={setValue} /><span>{value * 2}</span></div>
}`)
    expect(code).not.toContain('(value) => (value = value)')
    expect(errors(code)).toEqual([])
    const t = await app(code)
    expect(t.q('span').textContent).toBe('2')
    t.q('button').click()
    expect(t.q('span').textContent).toBe('6')
  })

  it('a setter below an early return is still a setter', async () => {
    const code = qx(`import { useState } from 'react'
export default function Box({ loading }) {
  const [open, setOpen] = useState(false)
  if (loading) return <p>Loading</p>
  return <div><button onClick={() => setOpen(!open)}>toggle</button><i>{String(open)}</i></div>
}`)
    expect(code).not.toContain('setOpen')
    expect(errors(code)).toEqual([])
    const t = await app(code)
    t.q('button').click()
    expect(t.q('i').textContent).toBe('true')
  })

  it('a fragment at the root is several roots, apart, in the parentheses a `return` needs', async () => {
    const code = qx(`export default function Two() {
  return <><input value="a" /><p>b</p></>
}`)
    expect(errors(code)).toEqual([])
    const t = await app(code)
    expect([t.all('input').length, t.q('p').textContent]).toEqual([1, 'b'])
  })

  it('a functional update whose parameter is also a property’s name keeps the property', async () => {
    const code = qx(`import { useState } from 'react'
export default function List() {
  const [items, setItems] = useState([{ x: 1 }, { x: 2 }, { x: 3 }])
  return <button onClick={() => setItems((x) => x.filter((i) => i.x !== 2))}>{items.map((i) => i.x).join(',')}</button>
}`)
    expect(code).not.toContain('i.items')
    expect(errors(code)).toEqual([])
    const t = await app(code)
    t.q('button').click()
    expect(t.q('button').textContent).toBe('1,3')
  })

  // D344: a whole-repository check found these, each converted "automatically" and wrong
  it('a hook that returns a tuple gives its state as the signal it is: useToggle works', async () => {
    const out = project({
      'useToggle.js': `import { useState, useCallback } from 'react'
export function useToggle(initial = false) {
  const [on, setOn] = useState(initial)
  const toggle = useCallback(() => setOn((v) => !v), [])
  return [on, toggle]
}`,
      'Box.jsx': `import { useToggle } from './useToggle'
export default function Box() {
  const [open, toggle] = useToggle(true)
  const [other] = useToggle()
  return <button aria-expanded={open} onClick={toggle}>{open ? 'open' : 'closed'}/{String(other)}</button>
}`,
    })
    const hook = out['useToggle.js']
    expect(hook).toContain('initial = () => false') // (the default is an accessor, as the argument is)
    expect(hook).toContain('signal(initial())')
    expect(hook).toContain('on.update((v) => !v)') // (`set` would store the function)
    expect(hook).toContain('return [on, toggle]') // (not `on()`: the value once)
    expect(errors(out['Box.qx'])).toEqual([])
    const t = await app({ 'main.qx': single(out['Box.qx']), 'useToggle.js': hook })
    expect(t.q('button').textContent).toBe('open/false')
    expect(t.q('button').getAttribute('aria-expanded')).toBe('true')
    t.q('button').click()
    expect(t.q('button').textContent).toBe('closed/false')
    expect(t.q('button').getAttribute('aria-expanded')).toBe('false')
  })

  it('a hook that returns an object written out: its states are read as signals', async () => {
    const out = project({
      'useCounter.js': `import { useState, useMemo } from 'react'
export function useCounter(step) {
  const [count, setCount] = useState(0)
  const double = useMemo(() => count * 2, [count])
  const inc = () => setCount(count + step)
  return { count, double, inc }
}`,
      'Box.jsx': `import { useCounter } from './useCounter'
export default function Box() {
  const { count, double: twice, inc } = useCounter(5)
  return <button onClick={inc}>{count}:{twice}</button>
}`,
    })
    expect(errors(out['Box.qx'])).toEqual([])
    const t = await app({ 'main.qx': single(out['Box.qx']), 'useCounter.js': out['useCounter.js'] })
    t.q('button').click()
    expect(t.q('button').textContent).toBe('5:10')
  })

  it('a value the body computes from state is a derived, not the first value for good', async () => {
    const code = qx(`import { useState, useEffect } from 'react'
export default function Todos() {
  const [todos, setTodos] = useState([{ done: false }, { done: true }])
  const left = todos.filter((t) => !t.done).length
  const label = \`\${left} left\`
  const onAll = () => setTodos(todos.map((t) => ({ ...t, done: true })))
  useEffect(() => { document.title = label })
  return <div><button onClick={onAll}>all</button><b>{left}</b><p dangerouslySetInnerHTML={{ __html: \`<i>\${label}</i>\` }} /></div>
}`)
    expect(code).toContain('let left = derived(')
    expect(code).toContain('const onAll') // (a function is not a value to derive)
    expect(errors(code)).toEqual([])
    const t = await app(code)
    expect([t.q('b').textContent, t.q('i').textContent, document.title]).toEqual(['1', '1 left', '1 left'])
    t.q('button').click()
    expect([t.q('b').textContent, t.q('i').textContent, document.title]).toEqual(['0', '0 left', '0 left'])
  })

  it('React.lazy is an import, and <Suspense> its children', () => {
    const r = convert(`import { lazy, Suspense } from 'react'
const Chart = lazy(() => import('./Chart'))
const Named = lazy(() => import('./charts').then((m) => ({ default: m.Pie })))
export default function Page() {
  return <main><Suspense fallback={<p>…</p>}><Chart /><Named /></Suspense></main>
}`, { file: 'a.jsx', to: 'qx' })
    expect(r.code).toMatch(/import Chart from ['"]\.\/Chart/)
    expect(r.code).toMatch(/import \{ Pie as Named \} from ['"]\.\/charts/)
    expect(r.code).not.toMatch(/lazy\(|Suspense/)
    expect(errors(r.code).filter((c) => c !== 'QX-IMPORT')).toEqual([])
  })

  it('React’s attribute names on an element become markup’s (D345)', async () => {
    const code = qx(`export default function Icon({ size = 24 }) {
  return <svg viewBox="0 0 24 24" width={size} strokeWidth={2} strokeLinecap="round" fillRule="evenodd" ariaLabel="icon"><use xlinkHref="#a" /></svg>
}`)
    expect(errors(code)).toEqual([])
    const t = await app(code)
    expect(t.html()).toBe('<svg viewBox="0 0 24 24" stroke-width="2" stroke-linecap="round" fill-rule="evenodd" aria-label="icon" width="24"><use xlink:href="#a"></use></svg>')
  })

  // D345: the second sample — hooks beside their component, a context behind a hook, an index key
  it('hooks written in the component’s file compile there, and usePrevious is the value before the change', async () => {
    const code = single(project({ 'Box.jsx': `import { useState, useRef, useEffect } from 'react'
function usePrevious(value) {
  const ref = useRef()
  useEffect(() => { ref.current = value })
  return ref.current
}
function useDouble(n) {
  const [d, setD] = useState(0)
  useEffect(() => { setD(n * 2) }, [n])
  return d
}
export default function Box() {
  const [n, setN] = useState(1)
  const before = usePrevious(n)
  const twice = useDouble(n)
  return <button onClick={() => setN(n + 1)}>{n}/{twice}/{before ?? 'none'}</button>
}` })['Box.qx'])
    expect(code).toContain('qWatch(value, (_now, before) => previous.set(before))')
    expect(errors(code)).toEqual([])
    const t = await app(code)
    expect(t.q('button').textContent).toBe('1/2/none')
    t.q('button').click()
    expect(t.q('button').textContent).toBe('2/4/1')
  })

  it('a hook that returns useContext: what was provided, read as it is', async () => {
    const out = project({
      'auth.jsx': `import { createContext, useContext, useState } from 'react'
const Auth = createContext(null)
export function AuthProvider({ children }) {
  const [user, setUser] = useState('ann')
  return <Auth.Provider value={{ user, rename: () => setUser('bob') }}>{children}</Auth.Provider>
}
export const useAuth = () => useContext(Auth)`,
      'Who.jsx': `import { AuthProvider, useAuth } from './auth'
function Name() {
  const { user, rename } = useAuth()
  return <button onClick={rename}>{user}</button>
}
export default function Who() {
  return <AuthProvider><Name /></AuthProvider>
}`,
    })
    expect(out['auth.qx']).toContain('qInject(Auth) ?? Auth.default')
    expect(out['Who.qx']).not.toMatch(/authState\(\)/)
    expect([errors(out['auth.qx']), errors(out['Who.qx'])]).toEqual([[], []])
    const t = await app({ 'main.qx': single(out['Who.qx']).replace('./auth.qx', './auth.qx'), 'auth.qx': out['auth.qx'] })
    t.q('button').click()
    expect(t.q('button').textContent).toBe('bob')
  })

  it('a key that is the index is no key (it named an `i` the key function does not have)', async () => {
    const code = convert(`export default function L({ items }) {
  return <ul>{items.map((t, i) => <li key={i} className={i % 2 ? 'odd' : 'even'}>{t}</li>)}</ul>
}`, { file: 'a.jsx', to: 'tsx' }).code
    expect(code).not.toMatch(/key=/)
    expect(code).toContain('{t}</li>') // (without a key the item is the value, not an accessor)
    expect(compile(code, { filename: 'a.tsx' }).diagnostics.filter((d) => d.severity === 'error')).toEqual([])
  })

  it('useImperativeHandle is expose(), useId an id, prop-types gone, defaultProps the pattern’s defaults; React’s Children is said', () => {
    const r = convert(`import { forwardRef, useImperativeHandle, useRef, useId, Children } from 'react'
import PropTypes from 'prop-types'
export const Input = forwardRef(function Input({ label }, ref) {
  const inner = useRef(null)
  const id = useId()
  useImperativeHandle(ref, () => ({ focus: () => inner.current.focus() }))
  return <label htmlFor={id}>{label}<input id={id} ref={inner} /></label>
})
Input.propTypes = { label: PropTypes.string }
Input.defaultProps = { label: 'x' }
export function Bar({ children }) { return <div>{Children.count(children)}</div> }`, { file: 'a.jsx', to: 'qx' })
    expect(r.code).toContain('expose({ focus: () => inner.focus() })')
    expect(r.code).not.toMatch(/useImperativeHandle|useId\(|forwardRef|PropTypes|prop-types/)
    // (D346: the default is the pattern's, through the forwardRef too)
    expect(r.code).toContain(`function Input({ label = 'x' }`)
    expect(r.todos.length).toBe(0)
    // (what is left is counted as left: Children has no conversion)
    expect(residual(r.code, '.qx').map((x: any) => x.kind)).toEqual(expect.arrayContaining([expect.stringContaining('Children')]))
  })

  // D346: a class component is the function component it stands for; defaultProps are the pattern's defaults
  it('a class component: state, methods, mount and unmount, props, a ref — converted and running', async () => {
    const code = qx(`import React, { Component } from 'react'
export default class Counter extends Component {
  static defaultProps = { step: 2 }
  state = { n: 0, label: 'count' }
  box = React.createRef()
  constructor(props) { super(props); this.reset = this.reset.bind(this) }
  componentDidMount() { document.title = this.props.title + ':' + this.box.current.tagName }
  componentWillUnmount() { document.title = 'gone' }
  inc = () => this.setState((s) => ({ n: s.n + this.props.step }))
  reset() { this.setState({ n: 0, label: 'reset' }) }
  render() {
    const { n, label } = this.state
    return <div ref={this.box}><button id="inc" onClick={this.inc}>{label}: {n}</button><button id="reset" onClick={this.reset}>reset</button></div>
  }
}`)
    expect(code).not.toMatch(/\bclass\b|this\.|setState|Component/)
    expect(code).toContain('step = 2')
    expect(errors(code)).toEqual([])
    const t = await app(code, { title: 'T' })
    expect(document.title).toBe('T:DIV')
    t.q('#inc').click()
    t.q('#inc').click()
    expect(t.q('#inc').textContent).toBe('count: 4')
    t.q('#reset').click()
    expect(t.q('#inc').textContent).toBe('reset: 0')
    t.dispose()
    expect(document.title).toBe('gone')
  })

  it('a class it cannot say exactly stays a class, and is said', () => {
    for (const body of ['componentDidUpdate() {} render() { return <p>{this.props.x}</p> }', 'render() { return <p onClick={() => this.setState({ a: 1 }, () => {})}>{this.context.x}</p> }', 'static contextType = Ctx; render() { return <p /> }']) {
      const r = convert(`import { Component } from 'react'\nexport class W extends Component { ${body} }`, { file: 'a.jsx', to: 'qx' })
      expect(r.code).toContain('class W extends Component')
      expect(residual(r.code, '.qx').map((x: any) => x.kind)).toContain('class component')
    }
  })

  it('X.defaultProps goes into the props pattern; where it cannot, it is said', async () => {
    const code = qx(`function Card({ title, size, children }) { return <section className={size}><h2>{title}</h2>{children}</section> }
Card.defaultProps = { size: 'md', title: 'Untitled' }
export default function A() { return <Card size="lg" /> }`)
    expect(code).toContain(`function Card({ title = 'Untitled', size = 'md', children })`)
    expect(code).not.toContain('defaultProps')
    expect(errors(code)).toEqual([])
    const t = await app(code)
    expect(t.html()).toBe('<section class="lg"><h2>Untitled</h2></section>')
    // (a rest element hides the prop a default is for: left, and said)
    const rest = convert(`function B({ a, ...rest }) { return <b {...rest}>{a}</b> }\nB.defaultProps = { title: 't' }\nexport default B`, { file: 'a.jsx', to: 'qx' })
    expect(rest.todos.join()).toContain('B.defaultProps')
  })
})

// D350: three public React apps migrated whole (bulletproof-react, jira_clone, a Tailwind dashboard
// template), each output file compiled. What they wrote that the cases above did not.
describe('React as three real apps write it (D350)', () => {
  const clean = (code: string) => compile(code, { filename: 'a.qx' }).diagnostics.filter((d) => d.severity === 'error').map((d) => `${d.code} ${d.line}`)
  it('forwardRef over several lines, and as an arrow that is its markup: the ref it hands on is what the component exposes', async () => {
    const r = convert(`import * as React from 'react'
const Button = React.forwardRef(
  (
    { className, children, ...props },
    ref,
  ) => {
    return (
      <button className={className} ref={ref} {...props}>
        {children}
      </button>
    );
  },
);
Button.displayName = 'Button';
export const Label = React.forwardRef(({ className, ...props }, ref) => (
  <label ref={ref} className={className} {...props} />
));
export { Button };`, { file: 'a.jsx', to: 'qx' })
    expect(r.todos).toEqual([])
    expect(clean(r.code)).toEqual([])
    expect(r.code.match(/mount\(\(\) => expose\(forwardedRef\)\)/g)).toHaveLength(2)
    // (run: the parent's ref is the element)
    const t = await app({ 'main.qx': `import { Label } from './a.qx'\nexport default function A() { let l; mount(() => (globalThis.__label = l)); return <Label ref={l} className="x" /> }`, 'a.qx': r.code })
    expect((globalThis as any).__label).toBe(t.q('label.x'))
    delete (globalThis as any).__label
  })
  it('a ref used for more than handing on keeps its note', () => {
    const r = convert(`import { forwardRef } from 'react'\nexport const A = forwardRef((props, ref) => { const focus = () => ref.current.focus(); return <input ref={ref} onFocus={focus} /> })`, { file: 'a.jsx', to: 'qx' })
    expect(r.todos.join()).toContain('forwardRef')
  })
  it('propTypes and defaultProps kept in a const beside the component: the types go, the defaults are the pattern’s', () => {
    const r = convert(`import React from 'react'
import PropTypes from 'prop-types'
const propTypes = { variant: PropTypes.oneOf(['a', 'b']), size: PropTypes.number, className: PropTypes.string }
const defaultProps = { variant: 'a', size: 18, className: undefined }
const Tag = ({ variant, size, ...rest }) => <i data-variant={variant} data-size={size} {...rest} />
Tag.propTypes = propTypes
Tag.defaultProps = defaultProps
export default Tag`, { file: 'a.jsx', to: 'qx' })
    expect(r.todos).toEqual([])
    expect(r.code).toContain("({ variant = 'a', size = 18, ...rest })")
    expect(r.code).not.toMatch(/PropTypes|propTypes|defaultProps/)
    expect(clean(r.code)).toEqual([])
    // (a default with no place in the pattern: none moves, and it is said)
    const kept = convert(`const defaultProps = { title: 't' }\nconst B = ({ a }) => <b>{a}</b>\nB.defaultProps = defaultProps\nexport default B`, { file: 'a.jsx', to: 'qx' })
    expect(kept.todos.join()).toContain('B.defaultProps')
  })
  it('a fragment around one expression is the expression; a comment among the roots is a comment; a note is one line', () => {
    const one = convert(`export const Gate = ({ ok, children, fallback }) => { return <>{ok ? children : fallback}</> }`, { file: 'a.jsx', to: 'qx' })
    expect(one.code).toContain('return (ok ? children : fallback)')
    expect(clean(one.code)).toEqual([])
    const roots = convert(`import React from 'react'\nexport function Card() {\n  return (\n    <React.Fragment>\n      {/* the head */}\n      <h2>a</h2>\n      {/* the body */}\n      <p>b</p>\n    </React.Fragment>\n  )\n}`, { file: 'a.jsx', to: 'qx' })
    expect(clean(roots.code)).toEqual([])
    expect(roots.code).toContain('/* the head */')
    const nav = convert(`import { NavLink } from 'react-router-dom'\nexport const Nav = () => (\n  <NavLink\n    to="/a"\n    className={({ isActive }) => (isActive ? 'on' : 'off')}\n  >\n    a\n  </NavLink>\n)`, { file: 'a.jsx', to: 'qx' })
    expect(nav.todos.length).toBeGreaterThan(0)
    expect(clean(nav.code)).toEqual([])
  })
  it('an object given to one of the app’s own hooks is `() => ({ … })`', () => {
    const files = project({
      'useSave.js': `import { useState } from 'react'\nexport function useSave(options) { const [busy, setBusy] = useState(false); return { busy, save: () => { setBusy(true); options.onDone() } } }`,
      'Form.jsx': `import { useSave } from './useSave'\nexport default function Form({ id }) {\n  const s = useSave({\n    id,\n    onDone: () => console.log(id),\n  })\n  return <button onClick={s.save}>save</button>\n}`,
    })
    expect(files['Form.qx']).toMatch(/useSave\(\(\) => \(\{/)
    expect(clean(files['Form.qx'])).toEqual([])
  })
})

describe('tsconfig.json is read as it is written (D351)', () => {
  const tsconfig = '{\n  "$schema": "https://json.schemastore.org/tsconfig", // the schema\n  "compilerOptions": {\n    /* where @app points */\n    "paths": { "@app/*": ["./src/app/*"], },\n    "jsx": "react-jsx",\n  },\n  "include": ["src/**/*", "types/**/*.d.ts"],\n}\n'
  it('a glob is not a comment: migrate writes the globs back as they were', () => {
    const dir = mkdtempSync(join(tmpdir(), 'qat-migrate-tsconfig-'))
    mkdirSync(join(dir, 'src'))
    writeFileSync(join(dir, 'package.json'), '{ "name": "m", "dependencies": { "react": "^19.0.0" } }')
    writeFileSync(join(dir, 'tsconfig.json'), tsconfig)
    writeFileSync(join(dir, 'src/App.tsx'), `export default function App() { return <p>a</p> }`)
    migrateProject(dir, { to: 'qx' })
    const cfg = JSON.parse(readFileSync(join(dir, 'tsconfig.json'), 'utf8'))
    expect(cfg.include).toEqual(['src/**/*', 'types/**/*.d.ts'])
    expect(cfg.$schema).toBe('https://json.schemastore.org/tsconfig')
    expect(cfg.compilerOptions.jsx).toBe('preserve')
    // (and its aliases are found past a glob)
    expect(tsAliases(dir).map((a: any) => a.key)).toEqual(['@app/'])
  })
  it('the reader: comments and trailing commas go, a string stays', () => {
    expect(parseJSONC('{ "a": "x // y", "b": "/* z */", "c": ",]", /* c */ "d": [1, 2, ], } // end')).toEqual({ a: 'x // y', b: '/* z */', c: ',]', d: [1, 2] })
    expect(parseJSONC('{ "q": "a \\" // b" }')).toEqual({ q: 'a " // b' })
  })
})

describe('a fragment that begins with an expression (D351: D350 left it, and the result did not compile)', () => {
  const clean = (code: string) => compile(code, { filename: 'a.qx' }).diagnostics.filter((d) => d.severity === 'error').map((d) => `${d.code} ${d.line}:${d.col}`)
  it('a layout: children, then its footer — the roots, the expression first', () => {
    const r = convert(`export function Layout({ children }) { return <>{children}<footer>f</footer></> }`, { file: 'a.jsx', to: 'qx' })
    expect(clean(r.code)).toEqual([])
    expect(r.code).toContain('return ({children}\n<footer>f</footer>)')
  })
  it('in parentheses already: not a second pair', () => {
    const r = convert(`export function Layout({ children, title }) {\n  return (\n    <>\n      {title}\n      <main>{children}</main>\n    </>\n  )\n}`, { file: 'a.jsx', to: 'qx' })
    expect(clean(r.code)).toEqual([])
    expect(r.code).not.toMatch(/\(\s*\(/)
    const arrow = convert(`export const Layout = ({ children }) => (\n  <>\n    {children}\n    <footer>f</footer>\n  </>\n)`, { file: 'a.jsx', to: 'qx' })
    expect(clean(arrow.code)).toEqual([])
  })
  it('run: the expression is shown, and shown again when it changes', async () => {
    const r = convert(`import { useState } from 'react'\nexport default function A() {\n  const [n, setN] = useState(1)\n  return (\n    <>\n      {n * 2}\n      <button onClick={() => setN(n + 1)}>more</button>\n    </>\n  )\n}`, { file: 'a.jsx', to: 'qx' })
    expect(clean(r.code)).toEqual([])
    document.body.replaceChildren()
    const t = await app(r.code)
    const text = () => document.body.textContent!.replace(/\s+/g, '')
    expect(text()).toBe('2more')
    t.q('button').click()
    expect(text()).toBe('4more')
  })
})

describe('a TypeScript enum in a file that becomes .qx (D351: D350 left it, and said nothing)', () => {
  const clean = (code: string) => compile(code, { filename: 'a.qx' }).diagnostics.filter((d) => d.severity === 'error').map((d) => `${d.code} ${d.line}:${d.col}`)
  const head = `import { useState } from 'react'\n`
  const comp = `\nexport function K({ k }: { k: Kind }) { const [n] = useState(0); return <p>{k === Kind.A ? 'a' : 'other'}{n}</p> }`
  it('values written or counted: the object it stands for, and its type', () => {
    const r = convert(head + `enum Kind { A, B = 5, C, D = -2, E }\nexport enum Color { Red = 'red', Blue = \`blue\` }` + comp, { file: 'a.tsx', to: 'qx' })
    expect(r.code).toContain('const Kind = { A: 0, B: 5, C: 6, D: -2, E: -1 } as const\ntype Kind = (typeof Kind)[keyof typeof Kind]')
    expect(r.code).toContain("export const Color = { Red: 'red', Blue: `blue` } as const\nexport type Color = (typeof Color)[keyof typeof Color]")
    expect(clean(r.code)).toEqual([])
    expect(r.todos).toEqual([])
  })
  it('read backwards, or computed: left as it is, and said', () => {
    const back = convert(head + `enum Kind { A, B }\nexport const nameOf = (k: Kind) => Kind[k]` + comp, { file: 'a.tsx', to: 'qx' })
    expect(back.code).toContain('enum Kind { A, B }')
    expect(back.todos.join()).toMatch(/enum Kind: .*read by index/)
    const computed = convert(head + `enum Kind { A = 1 << 0, B = 1 << 1 }` + comp, { file: 'a.tsx', to: 'qx' })
    expect(computed.todos.join()).toMatch(/enum Kind: .*computed/)
  })
  it('.tsx stays TypeScript: its enum is its own', () => {
    expect(convert(head + `enum Kind { A, B }` + comp, { file: 'a.tsx', to: 'tsx' }).code).toContain('enum Kind { A, B }')
  })
})

describe('NavLink: an <a>, which the router marks when it is the current page (D351)', () => {
  it('what only NavLink reads is not written into the page; a class that is a function is called', async () => {
    const r = convert(`import { NavLink } from 'react-router-dom'\nexport const Nav = () => <nav><NavLink to="/a" className={({ isActive }) => (isActive ? 'on' : 'off')}>a</NavLink><NavLink to="/b" end caseSensitive className="link">b</NavLink><NavLink to="/c" activeClassName="active" exact>c</NavLink></nav>`, { file: 'a.jsx', to: 'qx' })
    expect(r.code.replace(/^\/\/.*$/gm, '')).not.toMatch(/<a[^>]*\b(end|caseSensitive|activeClassName|exact)\b/)
    // (the one that only links is converted; the two that styled the active link say what to write)
    expect(r.todos.length).toBe(2)
    expect(r.todos.join()).toContain('a[aria-current="page"]')
    document.body.replaceChildren()
    await app(r.code.replace('export const Nav', 'const Nav') + '\nexport default Nav')
    expect([...document.querySelectorAll('a')].map((a) => a.outerHTML)).toEqual(['<a href="/a" class="off">a</a>', '<a href="/b" class="link">b</a>', '<a href="/c">c</a>'])
  })
  describe('what was converted and is no longer what it was is said (D358)', () => {
    const todos = (code: string) => (code.match(/TODO:qat[^\n]*/g) ?? []).join('\n')
    it('a state set while rendering — React’s "information from the previous render" — runs once in Qat: marked', () => {
      const out = project({ 'Trend.jsx': `import { useState } from 'react'\nexport default function Trend({ n }) {\n  const [prev, setPrev] = useState(n)\n  const [up, setUp] = useState(false)\n  if (n !== prev) {\n    setPrev(n)\n    setUp(n > prev)\n  }\n  return <p>{String(up)}</p>\n}\n` })
      expect(todos(out['Trend.qx'])).toContain('prev is set while the component is made')
      expect(todos(out['Trend.qx'])).toContain('up is set while the component is made')
    })
    it('a state given to a Provider is its value now in provide(): marked, with the way', () => {
      const out = project({ 'App.jsx': `import { createContext, useContext, useState } from 'react'\nconst Theme = createContext('light')\nfunction Leaf() {\n  const t = useContext(Theme)\n  return <p className={t}>{t}</p>\n}\nexport default function App() {\n  const [t, setT] = useState('dark')\n  return (\n    <Theme.Provider value={t}>\n      <button onClick={() => setT('light')}>x</button>\n      <Leaf />\n    </Theme.Provider>\n  )\n}\n` })
      expect(todos(out['App.qx'])).toContain('provide(…, t) gives the value t has now')
    })
    it('hooks after an early return give a file that does not compile: marked with the compiler’s word', () => {
      const out = project({ 'Late.jsx': `import { useState } from 'react'\nexport default function Late({ user }) {\n  if (!user) return null\n  const [n, setN] = useState(0)\n  return <p onClick={() => setN(n + 1)}>{n}</p>\n}\n` })
      expect(todos(out['Late.qx'])).toMatch(/in the function the component returns|does not compile \(QX-MACRO-PLACEMENT/)
    })
    it('a setter in a handler, an effect or a callback is as it was: no mark', () => {
      const out = project({ 'Fine.jsx': `import { useEffect, useState } from 'react'\nexport default function Fine({ id }) {\n  const [n, setN] = useState(0)\n  const [d, setD] = useState(null)\n  useEffect(() => {\n    setD(id)\n  }, [id])\n  const inc = () => setN(n + 1)\n  return <button onClick={inc}>{n}{d}</button>\n}\n` })
      expect(todos(out['Fine.qx'])).toBe('')
    })
  })
})
