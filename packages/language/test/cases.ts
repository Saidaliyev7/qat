/**
 * The Phase 2b corpus (fix prompt B2/B3). `@@` marks where the one intentional type error must be
 * reported (the place TypeScript conventionally reports it: an assignment target, an attribute
 * name, a component tag for a missing prop, a property name, a bad call argument).
 */
const imports = `import Card from './lib/card.qx'
import Toggle from './lib/toggle.qx'
import Editor from './lib/editor.qx'
import Table from './lib/table.qx'
import Plain from './lib/plain.qx'
import Tabs from './lib/tabs.qx'
import { count, name, doubled } from './lib/store'
import type { Row, Shape, User } from './lib/types'
import type { Expose } from '@qatjs/core/jsx-runtime'
`
/** the two loads by another name (declared in lib/load-like.d.ts) */
const loadLike = `import { query } from '@qatjs/tanstack-query'\nimport { pages } from '@qatjs/load/pages'\n`
/** a component around `body` (statements) returning `jsx` */
const c = (body: string, jsx = '<p/>') => `${imports}export default function Case() {\n${body}\nreturn (${jsx})\n}\n`

export const ERRORS: Record<string, string> = {
  // ---- state, derived, shallow
  'state: assign a string to a number': c(`let n = state(0)\n@@n = 'a'`),
  'state: compound assign wrong type': c(`let s = state('x')\n@@s = 1`),
  'state: object field wrong type': c(`let u = state({ name: 'a', age: 1 })\n@@u.age = 'old'`),
  'state: missing property on object state': c(`let u = state({ name: 'a' })\nconsole.log(u.@@nam)`),
  'state: array of numbers gets a string': c(`let xs = state([1, 2])\nxs.push(@@'3')`),
  'state: annotated union rejects other values': c(`let mode = state<'a' | 'b'>('a')\n@@mode = 'c'`),
  'state: null state used without a check': c(`let user = state<User | null>(null)\nconsole.log(@@user.name)`),
  'derived: wrong type used': c(`let n = state(1)\nlet d = derived(n * 2)\nconst s: string = @@d`, '<p/>').replace('const s: string = @@d', 'const @@s: string = d'),
  'derived: calling a number': c(`let d = derived(1 + 1)\n@@d()`),
  // ---- query(), pages(): a load by another name (11b, D298)
  'query: loading is a boolean, not a function (no length)': `${loadLike}` + c(`const q = query(() => [1], { key: 'k' })\nconsole.log(q.loading.@@length)`),
  'pages: loading is a boolean': `${loadLike}` + c(`const p = pages<number, number>(['p'], async () => ({ items: [1] }))\nconst @@s: string = p.loading`),
  'shallow: assign wrong type': c(`let xs = shallow([1])\nxs = [@@'a']`),
  'state: increment a string': c(`let s = state('a')\n@@s++`),

  // ---- load
  'load: data possibly undefined': c(`let r = load(() => Promise.resolve({ name: 'a' }))\nconsole.log(@@r.data.name)`),
  'load: unknown field on data': c(`let r = load(() => Promise.resolve({ name: 'a' }))\nconsole.log(r.data?.@@nme)`),
  'load: loading is boolean': c(`let r = load(() => Promise.resolve(1))\nconst @@x: string = r.loading`),
  'load: mutate with wrong type': c(`let r = load(() => Promise.resolve(1))\nr.mutate(() => @@'x')`),

  // ---- effect, watch, macros
  'watch: callback parameter type': c(`let n = state(0)\nwatch(@@n, (now: string) => now)`),
  'watch: before has the source type': c(`let n = state(0)\nwatch(n, (now, before) => before.@@toUpperCase())`),
  'untrack: returns the callback type': c(`let n = state(0)\nconst @@s: string = untrack(() => n)`),
  'ref(): the signal is typed': c(`let n = state(0)\nconst sig = ref(n)\nsig.set(@@'x')`),
  'inject with a typed fallback': c(`const t = inject('k', 1)\nconst @@s: string = t`),
  'raw keeps the type': c(`let o = state({ a: 1 })\nconst @@x: string = raw(o).a`),

  // ---- intrinsic elements: attributes, events, directives
  'element: boolean property given a string': c('', `<button @@disabled="yes">x</button>`).replace('@@disabled="yes"', '@@disabled={"yes"}'),
  'element: enumerated attribute rejects other keywords': c('', `<textarea aria-label="x" @@spellcheck="no" />`),
  'element: number property given a string': c('', `<input @@maxLength={"10"} />`),
  'element: value given an object': c('', `<input @@value={{}} />`),
  'on: handler receives the right event type': c('', `<input @@on:keydown={(e: MouseEvent) => e.clientX} />`),
  'on: handler must be a function': c('', `<button @@on:click={'go'}>x</button>`),
  'on: event object has no such member': c('', `<button on:click={(e) => e.@@keyCode}>x</button>`),
  'on: currentTarget is the element': c('', `<input on:input={(e) => e.currentTarget.@@checkedd} />`),
  // (the element is assigned to the variable, D375: a <div> is no HTMLInputElement. The other way
  // round — an <input> into an HTMLDivElement — is assignable to TypeScript itself: every member of one is the other's)
  'ref: element type must match': c(`let el: HTMLInputElement | undefined`, `<div ref={@@el} />`),
  'style: value must be a string or number': c('', `<p @@style:color={{}}>x</p>`),
  'style object: values are strings or numbers': c('', `<p style={{ @@color: true }}>x</p>`),
  'attribute: unknown name (typo)': c('', `<p @@clas="x">x</p>`),
  'class: must be a string': c('', `<p @@class={1}>x</p>`),
  'bind:checked must be boolean': c(`let s = state('x')`, `<input type="checkbox" @@bind:checked={s} />`),

  // ---- components: props
  'component: prop of the wrong type': c(`let n = state(1)`, `<Card @@title={n} />`),
  'component: missing a required prop': c('', `<@@Card count={1} />`),
  'component: unknown prop': c('', `<Card title="t" @@subtitle="s" />`),
  'component: optional prop of the wrong type': c('', `<Card title="t" @@count="1" />`),
  'component: render prop parameter is typed': c('', `<Table rows={[]}>{(row) => row.@@nme}</Table>`),
  'component: render prop rows type': c('', `<Table rows={[@@1]}>{(row) => row.name}</Table>`),
  'component: spread of the wrong type': c(`const extra = { title: 1 }`, `<Card {...extra} @@/>`).replace('<Card {...extra} @@/>', '<@@Card {...extra} />'),

  // ---- components: events, bind:, expose/ref (A2, A3, A7)
  'on: undeclared event on a component': c('', `<Plain @@on:close={() => 1} />`),
  'on: event payload type': c('', `<Toggle value={true} @@on:change={(v: string) => v} />`),
  'bind: value type must match update:value': c(`let s = state('x')`, `<Toggle @@bind:value={s} />`),
  'bind: component has no update:x event': c(`let s = state('x')`, `<Card title="t" @@bind:title={s} />`),
  'expose: unknown method on the handle': c(`let ed: Expose<typeof Editor> | undefined\nconst go = () => ed?.@@blur()`, `<Editor ref={ed} />`),
  'expose: handle method return type': c(`let ed: Expose<typeof Editor> | undefined\nconst go = () => { const @@n: number = ed!.getValue() }`, `<Editor ref={ed} />`),
  'ref: component without expose takes no ref': c(`let p`, `<Plain @@ref={p} />`),

  'compound: a part checks its own props': c('', `<Tabs><Tabs.Tab @@label={1} /></Tabs>`),
  // ---- emit (inside a component)
  'emit: undeclared event name': `export default function E() {\nlet emit = emits<{ save: number }>()\nemit(@@'sav', 1)\nreturn <p/>\n}\n`,
  'emit: payload type': `export default function E() {\nlet emit = emits<{ save: number }>()\nemit('save', @@'one')\nreturn <p/>\n}\n`,
  'emit: tuple payload arity': `export default function E() {\nlet emit = emits<{ pick: [id: string, multi: boolean] }>()\nemit('pick', 'a', true, @@1)\nreturn <p/>\n}\n`,

  // ---- blocks: narrowing (B3)
  'if: outside the block the value is still nullable': c(`let u = state<User | null>(null)`, `<p>{if (u)}{u.name}{/if}{@@u.name}</p>`),
  'switch: a case only sees its member': c(`let s = state<Shape>({ kind: 'circle', r: 1 })`, `<p>{switch (s.kind)}{case 'circle'}{s.@@side}{/switch}</p>`),
  'for: the item type is the element type': c(`let rows = state<Row[]>([])`, `<ul>{for (const r of rows)}<li>{r.@@title}</li>{/for}</ul>`),
  'for: entries gives a number index': c(`let rows = state<Row[]>([])`, `<ul>{for (const [i, r] of entries(rows))}<li>{i.@@toUpperCase()}</li>{/for}</ul>`),
  'else branch: narrowed to the other case': c(`let u = state<User | null>(null)`, `<p>{if (u)}ok{else}{@@u.name}{/if}</p>`),
  'optional field still optional inside if': c(`let u = state<User>({ name: 'a' })`, `<p>{if (u.name)}{@@u.email.length}{/if}</p>`),

  // ---- imported signals (B1: u())
  'u(): an imported signal is read as its value': c('', `<p>{@@count.toUpperCase()}</p>`).replace('{@@count.toUpperCase()}', '{count.@@toUpperCase()}'),
  'u(): an imported signal in a block head is read as its value': c('', `<p>{if (count.@@toUpperCase())}x{/if}</p>`),
  'u(): an imported computed is read as its value': c(`const @@s: string = doubled`, '<p/>').replace(`const @@s: string = doubled`, `const f = () => { const @@s: string = doubled }`),

  // ---- built-ins
  'Portal: to must be a selector or node': c('', `<Portal @@to={5}>x</Portal>`),
  // ---- a signal not called in a block's test (it is always true): said where it is written
  'block: a signal held in an object, not called, is the test': c(`const box = make({ on: ref(count) })\nfunction make<T>(x: T) { return x }`, `<p>{if (@@box.on)}x{/if}</p>`),
}

/** must report nothing (narrowing, destructured props with defaults, spread, bind: on components, …) */
export const PASSES: Record<string, string> = {
  'query and pages: fields read as a load’s, items and next as written': `${loadLike}` + c(`const q = query(() => [1, 2], { key: 'k' })\nconst list = pages<number, number>(['p'], async () => ({ items: [1] }))\nlet n = derived(q.data?.length)\nconst more: boolean = list.hasNext()`, '<p>{q.loading ? "…" : n}{list.loading ? "…" : list.items.length}<button on:click={() => list.next()}>more</button></p>'),
  'state: number arithmetic': c(`let n = state(0)\nn += 2\nn++`, `<p>{n * 2}</p>`),
  'state: object fields': c(`let u = state({ name: 'a', age: 1 })\nu.age++\nu.name = 'b'`, `<p>{u.name}</p>`),
  'state: arrays': c(`let xs = state([1])\nxs.push(2)\nxs = [...xs, 3]`, `<p>{xs.length}</p>`),
  'state(null) annotated': c(`let u = state<User | null>(null)\nu = { name: 'x' }`, `<p>{u?.name}</p>`),
  'state() without initializer': c(`let v = state<number>()\nv = 1`, `<p>{v ?? 0}</p>`),
  'derived from state': c(`let n = state(2)\nlet sq = derived(n * n)\nconst x: number = sq`, `<p>{sq}</p>`),
  'load: narrowed by if': c(`let r = load(() => Promise.resolve({ name: 'a' }))`, `<p>{if (r.data)}{r.data.name}{else if (r.loading)}…{/if}</p>`),
  'load: error and reload': c(`let r = load(() => Promise.resolve(1))`, `<button on:click={() => r.reload()}>{if (r.error)}failed{/if}</button>`),
  'if narrows T | null (B3)': c(`let u = state<User | null>(null)`, `<p>{if (u)}{u.name}{/if}</p>`),
  'if / else if narrows': c(`let u = state<User | null>(null)`, `<p>{if (u && u.email)}{u.email.length}{else if (u)}{u.name}{/if}</p>`),
  'switch narrows a discriminated union (B3)': c(`let s = state<Shape>({ kind: 'circle', r: 1 })`, `<p>{switch (s.kind)}{case 'circle'}{s.r}{case 'square'}{s.side}{/switch}</p>`),
  'a block as the result narrows (an early return)': c(`let u = state<User | null>(null)`, `{if (u)}<p>{u.name}</p>{else}<p>none</p>{/if}`),
  'a function as the result (reactive content)': c(`let n = state(1)`, `() => (n > 1 ? <p>{n}</p> : <b>small</b>)`),
  'for over T[] gives T (B3)': c(`let rows = state<Row[]>([])`, `<ul>{for (const r of rows)}<li key={r.id}>{r.name}</li>{/for}</ul>`),
  'for with entries and destructuring': c(`let rows = state<Row[]>([])`, `<ul>{for (const [i, { id, name }] of entries(rows))}<li key={id}>{i + 1}. {name}</li>{/for}</ul>`),
  'nested blocks keep narrowing': c(`let rows = state<(Row | null)[]>([])`, `<ul>{for (const r of rows)}{if (r)}<li>{r.name}</li>{/if}{/for}</ul>`),
  'try / catch with err and retry': c('', `<div>{try}<Card title="t" />{catch (err, retry)}<button on:click={retry}>{err.message}</button>{/try}</div>`),
  'destructured props with defaults': `export default function P({ title = 'x', count = 0 }: { title?: string; count?: number }) {\nconst t: string = title\nconst n: number = count\nconsole.log(t.length + n)\nreturn <p>{title}{count}</p>\n}\n`,
  'destructured props without types (JS style)': `export default function P({ a, b = 1 }) {\nreturn <p>{a}{b}</p>\n}\n`,
  'rest props': `export default function P({ id, ...rest }: { id: string; title: string; size: number }) {\nconst s: number = rest.size\nreturn <p id={id}>{rest.title}{s}</p>\n}\n`,
  'spread onto a component': c(`const extra = { title: 'x', count: 1 }`, `<Card {...extra} />`),
  'bind: on a component (A3)': c(`let on = state(false)`, `<Toggle bind:value={on} label="x" />`),
  'on: declared event with tuple payload': c(`let log = state('')`, `<Toggle value={true} on:change={(v, src) => (log = String(v) + src)} />`),
  'ref and expose: typed handle': c(`let ed: Expose<typeof Editor> | undefined\nconst read = () => ed?.getValue().toUpperCase()`, `<Editor ref={ed} initial="x" />`),
  'ref without a type': c(`let ed`, `<Editor ref={ed} />`),
  'children: lazy getter accepts JSX': c('', `<Card title="t"><b>bold</b> text</Card>`),
  'render prop typed from the component': c('', `<Table rows={[{ id: 1, name: 'a' }]}>{(row) => <td>{row.name.toUpperCase()}</td>}</Table>`),
  'slots: slot attribute': c('', `<Card title="t"><h3 slot="header">h</h3></Card>`),
  'events on elements are typed': c(`let x = state(0)`, `<div on:click={(e) => (x = e.clientX)} on:keydown={(e) => e.key} />`),
  'modifiers are stripped for typing': c('', `<form on:submit|prevent|once={(e) => e.preventDefault()} />`),
  'bind: on elements': c(`let s = state('')\nlet ok = state(false)\nlet f = state<FileList | null>(null)`, `<form><input bind:value={s} aria-label="s" /><input type="checkbox" bind:checked={ok} aria-label="ok" /><input type="file" bind:files={f} aria-label="f" /></form>`),
  'class: and style: directives': c(`let on = state(true)`, `<p class="a" class:on={on} style:color={on ? 'red' : 'blue'} style={{ margin: 0 }}>x</p>`),
  'ref on an element': c(`let el: HTMLInputElement | undefined\nmount(() => el?.focus())`, `<input ref={el} aria-label="x" />`),
  'u(): imported signal used as a value': c('', `<p>{count + 1} {name.toUpperCase()} {doubled.toFixed(1)}</p>`),
  'u(): imported signals in block heads (if, else if, for, switch, case)': c('', `<p>{if (count > 0)}a{else if (name === 'qat')}b{/if}{for (const ch of name.split(''))}{ch}{/for}{switch (doubled.toFixed(0))}{case String(count)}c{/switch}</p>`),
  'enumerated attributes take their keywords': c('', `<textarea aria-label="x" spellcheck="false" draggable="true" translate="no" />`),
  'emit inside a component': `export default function E() {\nlet emit = emits<{ save: number; pick: [id: string, multi: boolean] }>()\nreturn <button on:click={() => { emit('save', 1); emit('pick', 'a', false); emit('save', 2, { bubbles: true }) }}>save</button>\n}\n`,
  'expose inside a component': `export default function X() {\nlet n = state(0)\nexpose({ inc: () => n++, get value() { return n } })\nreturn <p>{n}</p>\n}\n`,
  'multiple roots': `export default function M() {\nreturn (\n<h1>a</h1>\n<p>b</p>\n)\n}\n`,
  'compound: Tabs.Tab': c('', `<Tabs><Tabs.Tab label="a" /><Tabs.Tab label="b" /></Tabs>`),
  'Portal and Dynamic': c(`let tag = state('h2')`, `<div><Portal to="body"><p>x</p></Portal><Dynamic tag={tag}>t</Dynamic><Dynamic component={Card} title="t" /></div>`),
  'custom elements accept any attribute': c('', `<my-widget config={{ a: 1 }} mode="x" on:change={() => 1} />`),
  'svg elements': c('', `<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" on:click={(e) => e.clientX} /></svg>`),
  'watch / effect / mount / unmount / idle': c(`let n = state(0)\neffect(() => { void n })\nwatch(n, (now, before) => now - before)\nmount(() => () => {})\nunmount(() => {})\nidle(() => {})`),
  'style block and scoped classes': `export default function S() {\nreturn <p class="x">x</p>\n}\n<style>\n.x { color: red; &:hover { color: blue } }\n</style>\n`,
}
