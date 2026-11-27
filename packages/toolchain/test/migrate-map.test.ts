// `qatjs migrate --map` (9c B5): a React app's state flow and the proposals it leads to — Contexts
// provided together or sharing their consumers → one store(), a prop passed down through
// components that only pass it on → provide/inject, a local useReducer and a slice read by one
// component → component state — and --apply-map's safe ones, which migrate then converts.
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { parseSync } from 'oxc-parser'
import { describe, expect, it } from 'vitest'
import { applyMap, mapJSON, mapMarkdown, mapProject } from '../src/migrate-map.js'
import { migrateProject } from '../src/migrate.js'

const FILES: Record<string, string> = {
  'src/theme.tsx': `import React, { createContext, useContext, useState } from 'react'
export const ThemeState = createContext('light')
export const ThemeDispatch = createContext((t: string) => {})
export function ThemeProvider({ children }) {
  const [t, setT] = useState('light')
  return <ThemeState.Provider value={t}><ThemeDispatch.Provider value={setT}>{children}</ThemeDispatch.Provider></ThemeState.Provider>
}
export function useTheme() { return useContext(ThemeState) }
`,
  'src/pair.tsx': `import { createContext } from 'react'
export const AContext = createContext(0)
export const BContext = createContext(0)
`,
  'src/x.tsx': `import { useContext } from 'react'
import { AContext, BContext } from './pair'
export function X() { const a = useContext(AContext); const b = useContext(BContext); return <p>{a + b}</p> }
export function Y() { const a = useContext(AContext); const b = useContext(BContext); return <p>{a - b}</p> }
`,
  'src/cart.ts': `import { createSlice } from '@reduxjs/toolkit'
export const cart = createSlice({ name: 'cart', initialState: { n: 0 }, reducers: {} })
`,
  'src/badge.tsx': `import { useSelector } from 'react-redux'
import { useTheme } from './theme'
export function CartBadge() { const n = useSelector((s) => s.cart.n); const t = useTheme(); return <b className={t}>{n}</b> }
`,
  'src/counter.tsx': `import { useReducer } from 'react'
const reduce = (n, a) => (a === 'up' ? n + 1 : n)
export function Counter() { const [n, dispatch] = useReducer(reduce, 0); return <button onClick={() => dispatch('up')}>{n}</button> }
`,
  'src/app.tsx': `import React from 'react'
function Panel({ user }) { return <p>{user.name}</p> }
function Section({ user, title }) { return <section><h2>{title}</h2><Panel user={user} /></section> }
function Page({ user }) { return <main><Section user={user} title="Account" /></main> }
export default function App() {
  const user = { name: 'Ada' }
  return <Page user={user} />
}
`,
}

function app(name: string) {
  const dir = join(process.cwd(), 'packages/toolchain/test/.out', name)
  rmSync(dir, { recursive: true, force: true })
  for (const [f, t] of Object.entries(FILES)) {
    mkdirSync(dirname(join(dir, f)), { recursive: true })
    writeFileSync(join(dir, f), t)
  }
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name, private: true, dependencies: { react: '18.3.1' } }))
  return dir
}

describe('qatjs migrate --map', () => {
  it('the proposals: a store for the Contexts, provide/inject for the prop, state for the reducer and the slice', () => {
    const m = mapProject(app('map-app'))
    const titles = m.proposals.map((p) => `${p.safe ? 'safe ' : ''}${p.title}`)
    expect(titles).toContain('These 2 Contexts (ThemeState, ThemeDispatch) are provided together → one `store()`')
    expect(titles).toContain('These 2 Contexts (AContext, BContext) share their consumers → one `store()`')
    expect(titles).toContain('safe `user` crosses 3 levels (App → Page → Section → Panel) → `provide`/`inject`')
    expect(titles).toContain('safe `useReducer` in Counter is read only there → component `state` (the reducer stays a plain function)')
    expect(titles).toContain('The `cart` slice is read by CartBadge alone → component `state` (its actions may be dispatched elsewhere: review)')
    // (a Context read through a custom hook counts: CartBadge reads ThemeState through useTheme())
    expect([...m.comps.get('src/badge.tsx#CartBadge')!.consumes]).toEqual(['src/theme.tsx#ThemeState'])
  })
  it('Markdown with links and a Mermaid graph; JSON with schema 1', () => {
    const m = mapProject(app('map-app'))
    const md = mapMarkdown(m)
    expect(md).toContain('```mermaid\ngraph LR')
    expect(md).toContain('[src/app.tsx](src/app.tsx)')
    expect(md).toMatch(/src_app_tsx_App -- user --> src_app_tsx_Page/)
    expect(mapJSON(m).schema).toBe(1)
  })
  it('--apply-map: the prop becomes a Context the origin provides and the leaf reads; migrate then makes them provide/inject', () => {
    const dir = app('map-applied')
    const r = applyMap(mapProject(dir))
    expect(r.applied.sort()).toEqual(['inject:user@App', 'state:Counter.n'])
    expect(r.created).toEqual(['src/qat-map/UserContext.ts'])
    const text = readFileSync(join(dir, 'src/app.tsx'), 'utf8')
    expect(text).toContain('function Panel({  }) {\n  const user = React.useContext(UserContext)')
    expect(text).toContain('function Section({ title })')
    expect(text).toContain('<UserContext.Provider value={user}><Page /></UserContext.Provider>')
    // (applied, it is no longer proposed)
    expect(mapProject(dir).proposals.some((p) => p.kind === 'provide-inject')).toBe(false)
    const out = migrateProject(dir, { to: 'qx', write: false }).files.find((f: any) => f.file === 'src/app.tsx') as any
    expect(out.code).toContain('provide(UserContext')
    expect(out.code).toContain('inject(UserContext)')
  })
})

// Read line by line (D351): a proposal said safe must leave the app doing what it did.
describe('--apply-map keeps what the app did (D351)', () => {
  const fx = (name: string, files: Record<string, string>) => {
    const dir = join(process.cwd(), 'packages/toolchain/test/.out', name)
    rmSync(dir, { recursive: true, force: true })
    for (const [f, text] of Object.entries(files)) mkdirSync(dirname(join(dir, f)), { recursive: true }), writeFileSync(join(dir, f), text)
    return dir
  }
  const mid = `import { Leaf } from './leaf'\nexport function A({ user }) { return <B user={user} /> }\nexport function B({ user }) { return <Leaf user={user} /> }\n`
  const leaf = `export function Leaf({ user }) {\n  return <b>{user.name}</b>\n}\n`
  const parses = (dir: string, f: string) => parseSync(join(dir, f), readFileSync(join(dir, f), 'utf8'), { lang: 'jsx', sourceType: 'module' }).errors.map((e) => e.message)

  it('a leaf that is its markup gets a body for the read', () => {
    const dir = fx('map-arrow', { 'src/App.jsx': `import { A } from './mid'\nexport function App() { const u = { name: 'x' }; return <A user={u} /> }\n`, 'src/mid.jsx': mid, 'src/leaf.jsx': `export const Leaf = ({ user }) => <b>{user.name}</b>\nexport const other = 1\n` })
    applyMap(mapProject(dir))
    expect(parses(dir, 'src/leaf.jsx')).toEqual([])
    expect(readFileSync(join(dir, 'src/leaf.jsx'), 'utf8')).toContain(`export const Leaf = ({  }) => {\n  const user = useContext(UserContext)\n  return <b>{user.name}</b>\n}\nexport const other = 1`)
  })

  it('an origin that renders the child twice provides at both', () => {
    const dir = fx('map-twice', { 'src/App.jsx': `import { A } from './mid'\nexport function App() { const u = { name: 'x' }; const v = { name: 'y' }; return <div><A user={u} /><A user={v} /></div> }\n`, 'src/mid.jsx': mid, 'src/leaf.jsx': leaf })
    applyMap(mapProject(dir))
    expect(readFileSync(join(dir, 'src/App.jsx'), 'utf8')).toContain('<div><UserContext.Provider value={u}><A /></UserContext.Provider><UserContext.Provider value={v}><A /></UserContext.Provider></div>')
  })

  it('a default along the way is not safe: a Context has none', () => {
    const files = { 'src/App.jsx': `import { A } from './mid'\nexport function App({ me }) { const u = me.user; return <A user={u} /> }\n`, 'src/leaf.jsx': leaf }
    const at = (name: string, m: string, l = leaf) => mapProject(fx(name, { ...files, 'src/mid.jsx': m, 'src/leaf.jsx': l })).proposals.find((p) => p.kind === 'provide-inject')
    expect(at('map-default-mid', mid.replace('A({ user })', `A({ user = { name: 'guest' } })`))).toMatchObject({ safe: false })
    expect(at('map-default-leaf', mid, leaf.replace('{ user }', `{ user = { name: 'nobody' } }`))).toMatchObject({ safe: false })
    expect(at('map-default-none', mid)).toMatchObject({ safe: true })
  })

  it('a keyed element: the key goes to what is now the list’s item', () => {
    const dir = fx('map-key', { 'src/App.jsx': `import { A } from './mid'\nexport function App({ list }) { return list.map((u) => <A key={u.id} user={u} />) }\n`, 'src/mid.jsx': mid, 'src/leaf.jsx': leaf })
    applyMap(mapProject(dir))
    expect(readFileSync(join(dir, 'src/App.jsx'), 'utf8')).toContain('list.map((u) => <UserContext.Provider key={u.id} value={u}><A /></UserContext.Provider>)')
  })

  it('React as a namespace: useContext is read from it, not from nowhere', () => {
    const dir = fx('map-namespace', { 'src/App.jsx': `import { A } from './mid'\nexport function App() { const u = { name: 'x' }; return <A user={u} /> }\n`, 'src/mid.jsx': mid, 'src/leaf.jsx': `import * as React from 'react'\nexport function Leaf({ user }) {\n  const t = React.useContext(Theme)\n  return <b>{user.name}</b>\n}\n` })
    applyMap(mapProject(dir))
    expect(readFileSync(join(dir, 'src/leaf.jsx'), 'utf8')).toContain('const user = React.useContext(UserContext)')
    // (and a file that only says the word — in a comment — imports it)
    const dir2 = fx('map-word', { 'src/App.jsx': `import { A } from './mid'\nexport function App() { const u = { name: 'x' }; return <A user={u} /> }\n`, 'src/mid.jsx': mid, 'src/leaf.jsx': `// no useContext here\n` + leaf })
    applyMap(mapProject(dir2))
    expect(readFileSync(join(dir2, 'src/leaf.jsx'), 'utf8')).toContain(`import { useContext } from 'react'`)
  })
})
