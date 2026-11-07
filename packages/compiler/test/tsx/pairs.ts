/**
 * The `.qx` / `.tsx` parity corpus (additions prompt §3.3): each pair is the same component written
 * on both surfaces. Compiled, the two must be byte-identical after formatting; the `.tsx` halves
 * must pass `tsc --noEmit` with no Qat tooling.
 *
 * Shared modules the pairs import (`./lib/…`) exist as `.tsx` files for the type check; the `.qx`
 * halves import the same specifiers, so the compiled import lines match.
 */
export const LIB: Record<string, string> = {
  'lib/child.tsx': `import { emits, type Events } from '@qatjs/core'
export default function Child(props: { label: string; value?: number } & Events<{ pick: number; 'update:value': number }>) {
  const emit = emits<{ pick: number; 'update:value': number }>()
  return <button on:click={() => { emit('pick', 1); emit('update:value', (props.value ?? 0) + 1) }}>{props.label}</button>
}
`,
  'lib/editor.tsx': `import { state, expose, type Ref } from '@qatjs/core'
export interface EditorHandle { focus(): void; text(): string }
export default function Editor(props: { initial?: string; ref?: Ref<EditorHandle> }) {
  const text = state(props.initial ?? '')
  let el: HTMLTextAreaElement | undefined
  expose({ focus: () => el?.focus(), text: () => text() })
  return <textarea ref={el} bind:value={text} />
}
`,
  'lib/list.tsx': `import type { QatNode } from '@qatjs/core'
export default function List<T>(props: { items: T[]; children: (item: T) => QatNode }) {
  return <ul>{props.items.map((x) => <li>{props.children(x)}</li>)}</ul>
}
`,
  'lib/api.ts': `export interface User { id: number; name: string; admin?: boolean }
export const fetchUser = async (id: number): Promise<User> => ({ id, name: 'u' + id })
export const Theme = Symbol('theme')
`,
  'lib/card.css': `.card { padding: 4px }\n.card h2 { margin: 0 }\n`,
  'lib/store.ts': `import { signal } from '@qatjs/core'
export const count = signal(0)
`,
}

/** name → [qx, tsx] */
export const PAIRS: Record<string, [string, string]> = {
  // ---------------------------------------------------------------- state
  'state: a counter': [
    `export default function C() {
  let n = state(0)
  return <button on:click={() => n++}>{n}</button>
}`,
    `import { state } from '@qatjs/core'
export default function C() {
  const n = state(0)
  return <button on:click={() => n.set(n() + 1)}>{n()}</button>
}`,
  ],
  'state: compound assignment': [
    `export default function C() {
  let n = state(1)
  return <button on:click={() => (n += 2)}>{n}</button>
}`,
    `import { state } from '@qatjs/core'
export default function C() {
  const n = state(1)
  return <button on:click={() => n.set(n() + (2))}>{n()}</button>
}`,
  ],
  'state: deep object field write': [
    `export default function C() {
  let user = state({ name: 'a', age: 1 })
  return <p on:click={() => (user.age = 2)}>{user.name} {user.age}</p>
}`,
    `import { state } from '@qatjs/core'
export default function C() {
  const user = state({ name: 'a', age: 1 })
  return <p on:click={() => (user().age = 2)}>{user().name} {user().age}</p>
}`,
  ],
  'state: replace a deep value': [
    `export default function C() {
  let list = state([1, 2])
  return <p on:click={() => (list = [3])}>{list.length}</p>
}`,
    `import { state } from '@qatjs/core'
export default function C() {
  const list = state([1, 2])
  return <p on:click={() => list.set([3])}>{list().length}</p>
}`,
  ],
  'state: array push': [
    `export default function C() {
  let tags = state<string[]>([])
  return <p on:click={() => tags.push('x')}>{tags.join(',')}</p>
}`,
    `import { state } from '@qatjs/core'
export default function C() {
  const tags = state<string[]>([])
  return <p on:click={() => tags().push('x')}>{tags().join(',')}</p>
}`,
  ],
  'state: primitive type argument is plain (D36)': [
    `export default function C() {
  let picked = state<number | null>(null)
  return <p on:click={() => (picked = 1)}>{picked ?? 'none'}</p>
}`,
    `import { state } from '@qatjs/core'
export default function C() {
  const picked = state<number | null>(null)
  return <p on:click={() => picked.set(1)}>{picked() ?? 'none'}</p>
}`,
  ],
  'state: deep-capable state(null)': [
    `import type { User } from './lib/api'
export default function C() {
  let user = state<User | null>(null)
  return <p on:click={() => (user = { id: 1, name: 'x' })}>{user?.name}</p>
}`,
    `import { state } from '@qatjs/core'
import type { User } from './lib/api'
export default function C() {
  const user = state<User | null>(null)
  return <p on:click={() => user.set({ id: 1, name: 'x' })}>{user()?.name}</p>
}`,
  ],
  'state: Map imports collections': [
    `export default function C() {
  let seen = state(new Map<string, number>())
  return <p on:click={() => seen.set('a', 1)}>{seen.size}</p>
}`,
    `import { state } from '@qatjs/core'
export default function C() {
  const seen = state(new Map<string, number>())
  return <p on:click={() => seen().set('a', 1)}>{seen().size}</p>
}`,
  ],
  'shallow: a list replaced, never proxied': [
    `export default function C() {
  let rows = shallow<number[]>([])
  return <p on:click={() => (rows = [...rows, rows.length])}>{rows.length}</p>
}`,
    `import { shallow } from '@qatjs/core'
export default function C() {
  const rows = shallow<number[]>([])
  return <p on:click={() => rows.set([...rows(), rows().length])}>{rows().length}</p>
}`,
  ],
  // ---------------------------------------------------------------- derived, effect, watch
  'derived: from state': [
    `export default function C() {
  let price = state(2)
  let qty = state(3)
  let total = derived(price * qty)
  return <p>{total}</p>
}`,
    `import { state, derived } from '@qatjs/core'
export default function C() {
  const price = state(2)
  const qty = state(3)
  const total = derived(() => price() * qty())
  return <p>{total()}</p>
}`,
  ],
  'derived: a collection chain in delta mode (10b B6)': [
    `import { sortBy, sum } from '@qatjs/core/collections'
export default function C() {
  let rows = state([{ id: 1, price: 2, open: true }])
  let total = derived(rows.filter((r) => r.open).map((r) => r.price).reduce(sum, 0), { incremental: true })
  let order = derived(sortBy(rows, (r) => -r.price), { incremental: true })
  return <p on:click={() => rows.push({ id: 2, price: 3, open: false })}>{total} {order.length}</p>
}`,
    `import { state, derived } from '@qatjs/core'
import { sortBy, sum } from '@qatjs/core/collections'
export default function C() {
  const rows = state([{ id: 1, price: 2, open: true }])
  const total = derived(() => rows().filter((r) => r.open).map((r) => r.price).reduce(sum, 0), { incremental: true })
  const order = derived(() => sortBy(rows(), (r) => -r.price), { incremental: true })
  return <p on:click={() => rows().push({ id: 2, price: 3, open: false })}>{total()} {order().length}</p>
}`,
  ],
  'derived: of a prop': [
    `export default function C({ n }: { n: number }) {
  let double = derived(n * 2)
  return <p>{double}</p>
}`,
    `import { derived } from '@qatjs/core'
export default function C({ n }: { n: number }) {
  const double = derived(() => n * 2)
  return <p>{double()}</p>
}`,
  ],
  'effect: logs on change': [
    `export default function C() {
  let n = state(0)
  effect(() => console.log(n))
  return <p>{n}</p>
}`,
    `import { state, effect } from '@qatjs/core'
export default function C() {
  const n = state(0)
  effect(() => console.log(n()))
  return <p>{n()}</p>
}`,
  ],
  'watch: now and before': [
    `export default function C() {
  let n = state(0)
  watch(n, (now, before) => console.log(now, before))
  return <p>{n}</p>
}`,
    `import { state, watch } from '@qatjs/core'
export default function C() {
  const n = state(0)
  watch(() => n(), (now, before) => console.log(now, before))
  return <p>{n()}</p>
}`,
  ],
  'batch and untrack': [
    `export default function C() {
  let a = state(0)
  let b = state(0)
  const both = () => batch(() => { a = 1; b = untrack(() => a) })
  return <p on:click={both}>{a}{b}</p>
}`,
    `import { state, batch, untrack } from '@qatjs/core'
export default function C() {
  const a = state(0)
  const b = state(0)
  const both = () => batch(() => { a.set(1); b.set(untrack(() => a())) })
  return <p on:click={both}>{a()}{b()}</p>
}`,
  ],
  // ---------------------------------------------------------------- lifecycle, context
  'mount and unmount': [
    `export default function C() {
  let el: HTMLInputElement | undefined
  mount(() => el?.focus())
  unmount(() => console.log('bye'))
  return <input ref={el} />
}`,
    `import { mount, unmount } from '@qatjs/core'
export default function C() {
  let el: HTMLInputElement | undefined
  mount(() => el?.focus())
  unmount(() => console.log('bye'))
  return <input ref={el} />
}`,
  ],
  'idle': [
    `export default function C() {
  idle(() => console.log('idle'))
  return <p>x</p>
}`,
    `import { idle } from '@qatjs/core'
export default function C() {
  idle(() => console.log('idle'))
  return <p>x</p>
}`,
  ],
  'provide and inject': [
    `import { signal, type Signal } from '@qatjs/core'
import { Theme } from './lib/api'
export default function C() {
  provide(Theme, signal('dark'))
  const theme = inject<Signal<string>>(Theme)
  return <p>{theme()}</p>
}`,
    `import { provide, inject, signal, type Signal } from '@qatjs/core'
import { Theme } from './lib/api'
export default function C() {
  provide(Theme, signal('dark'))
  const theme = inject<Signal<string>>(Theme)
  return <p>{theme()}</p>
}`,
  ],
  'raw: hand data out': [
    `export default function C() {
  let user = state({ name: 'a' })
  return <p on:click={() => console.log(raw(user))}>{user.name}</p>
}`,
    `import { state, raw } from '@qatjs/core'
export default function C() {
  const user = state({ name: 'a' })
  return <p on:click={() => console.log(raw(user()))}>{user().name}</p>
}`,
  ],
  // ---------------------------------------------------------------- props
  'props: destructured with a default': [
    `export default function C({ title, count = 0 }: { title: string; count?: number }) {
  return <h2>{title} ({count})</h2>
}`,
    `export default function C({ title, count = 0 }: { title: string; count?: number }) {
  return <h2>{title} ({count})</h2>
}`,
  ],
  'props: rest spread onto a component': [
    `import Child from './lib/child'
export default function C({ label, ...rest }: { label: string; value?: number }) {
  return <div><Child label={label} {...rest} /></div>
}`,
    `import Child from './lib/child'
export default function C({ label, ...rest }: { label: string; value?: number }) {
  return <div><Child label={label} {...rest} /></div>
}`,
  ],
  'props: children inserted': [
    `export default function C({ children }: { children?: () => unknown }) {
  return <section>{children}</section>
}`,
    `import type { QatNode } from '@qatjs/core'
export default function C({ children }: { children?: () => QatNode }) {
  return <section>{children}</section>
}`,
  ],
  'props: named slots': [
    `import Child from './lib/child'
export default function C() {
  return <div><Child label="a" /><p slot="footer">f</p></div>
}`,
    `import Child from './lib/child'
export default function C() {
  return <div><Child label="a" /><p slot="footer">f</p></div>
}`,
  ],
  'props: a render prop': [
    `import List from './lib/list'
export default function C() {
  return <div><List items={[1, 2]}>{(x) => <b>{x}</b>}</List></div>
}`,
    `import List from './lib/list'
export default function C() {
  return <div><List items={[1, 2]}>{(x) => <b>{x}</b>}</List></div>
}`,
  ],
  // ---------------------------------------------------------------- component protocol
  'emits: declared events': [
    `export default function C({ value }: { value: number }) {
  let emit = emits<{ change: number }>()
  return <button on:click={() => emit('change', value + 1)}>{value}</button>
}`,
    `import { emits } from '@qatjs/core'
export default function C({ value }: { value: number }) {
  const emit = emits<{ change: number }>()
  return <button on:click={() => emit('change', value + 1)}>{value}</button>
}`,
  ],
  'on: a component event': [
    `import Child from './lib/child'
export default function C() {
  let picked = state(0)
  return <div><Child label="x" on:pick={(v) => (picked = v)} />{picked}</div>
}`,
    `import { state } from '@qatjs/core'
import Child from './lib/child'
export default function C() {
  const picked = state(0)
  return <div><Child label="x" on:pick={(v) => picked.set(v)} />{picked()}</div>
}`,
  ],
  'bind: on a component': [
    `import Child from './lib/child'
export default function C() {
  let n = state(0)
  return <div><Child label="x" bind:value={n} />{n}</div>
}`,
    `import { state } from '@qatjs/core'
import Child from './lib/child'
export default function C() {
  const n = state(0)
  return <div><Child label="x" bind:value={n} />{n()}</div>
}`,
  ],
  'expose and a component ref': [
    `import Editor from './lib/editor'
import type { EditorHandle } from './lib/editor'
export default function C() {
  let ed: EditorHandle | undefined
  const focus = () => ed?.focus()
  return <div><Editor ref={ed} /><button on:click={focus}>f</button></div>
}`,
    `import Editor from './lib/editor'
import type { EditorHandle } from './lib/editor'
export default function C() {
  let ed: EditorHandle | undefined
  const focus = () => ed?.focus()
  return <div><Editor ref={ed} /><button on:click={focus}>f</button></div>
}`,
  ],
  'expose inside a component': [
    `export default function C() {
  let n = state(0)
  expose({ reset: () => (n = 0) })
  return <p>{n}</p>
}`,
    `import { state, expose } from '@qatjs/core'
export default function C() {
  const n = state(0)
  expose({ reset: () => n.set(0) })
  return <p>{n()}</p>
}`,
  ],
  // ---------------------------------------------------------------- blocks ↔ control flow
  'if': [
    `export default function C() {
  let on = state(true)
  return <div>{if (on)}<p>on</p>{/if}</div>
}`,
    `import { state, If } from '@qatjs/core'
export default function C() {
  const on = state(true)
  return <div><If when={on()}><p>on</p></If></div>
}`,
  ],
  'if / else': [
    `export default function C() {
  let on = state(true)
  return <div>{if (on)}<p>on</p>{else}<p>off</p>{/if}</div>
}`,
    `import { state, If } from '@qatjs/core'
export default function C() {
  const on = state(true)
  return <div><If when={on()} fallback={<p>off</p>}><p>on</p></If></div>
}`,
  ],
  'if / else if / else': [
    `export default function C() {
  let n = state(0)
  return <div>{if (n > 10)}<p>big</p>{else if (n > 0)}<p>some</p>{else}<p>none</p>{/if}</div>
}`,
    `import { state, If } from '@qatjs/core'
export default function C() {
  const n = state(0)
  return <div><If when={n() > 10} fallback={<If when={n() > 0} fallback={<p>none</p>}><p>some</p></If>}><p>big</p></If></div>
}`,
  ],
  'for: unkeyed, plain items': [
    `export default function C() {
  let names = state(['a', 'b'])
  return <ul>{for (const name of names)}<li>{name}</li>{/for}</ul>
}`,
    `import { state, For } from '@qatjs/core'
export default function C() {
  const names = state(['a', 'b'])
  return <ul><For each={names()}>{(name) => <li>{name}</li>}</For></ul>
}`,
  ],
  'for: keyed, the item is an accessor': [
    `export default function C() {
  let rows = state([{ id: 1, label: 'a' }])
  return <ul>{for (const row of rows)}<li key={row.id}>{row.label}</li>{/for}</ul>
}`,
    `import { state, For } from '@qatjs/core'
export default function C() {
  const rows = state([{ id: 1, label: 'a' }])
  return <ul><For each={rows()} key={(row) => row.id}>{(row) => <li>{row().label}</li>}</For></ul>
}`,
  ],
  'for: with the index': [
    `export default function C() {
  let names = state(['a', 'b'])
  return <ul>{for (const [i, name] of entries(names))}<li>{i}: {name}</li>{/for}</ul>
}`,
    `import { state, For } from '@qatjs/core'
export default function C() {
  const names = state(['a', 'b'])
  return <ul><For each={names()}>{(name, i) => <li>{i()}: {name}</li>}</For></ul>
}`,
  ],
  'for: destructured unkeyed items': [
    `export default function C({ rows }: { rows: { id: number; label: string }[] }) {
  return <ul>{for (const { id, label } of rows)}<li id={'r' + id}>{label}</li>{/for}</ul>
}`,
    `import { For } from '@qatjs/core'
export default function C({ rows }: { rows: { id: number; label: string }[] }) {
  return <ul><For each={rows}>{({ id, label }) => <li id={'r' + id}>{label}</li>}</For></ul>
}`,
  ],
  'switch / case / default': [
    `export default function C() {
  let mode = state<'a' | 'b' | 'c'>('a')
  return <div>{switch (mode)}{case 'a'}<p>A</p>{case 'b'}<p>B</p>{default}<p>other</p>{/switch}</div>
}`,
    `import { state, Switch, Case, Default } from '@qatjs/core'
export default function C() {
  const mode = state<'a' | 'b' | 'c'>('a')
  return <div><Switch on={mode()}><Case value={'a'}><p>A</p></Case><Case value={'b'}><p>B</p></Case><Default><p>other</p></Default></Switch></div>
}`,
  ],
  'try / catch with retry': [
    `import Child from './lib/child'
export default function C() {
  return <div>{try}<Child label="x" />{catch (err, retry)}<p on:click={retry}>{String(err)}</p>{/try}</div>
}`,
    `import { Try } from '@qatjs/core'
import Child from './lib/child'
export default function C() {
  return <div><Try fallback={(err, retry) => <p on:click={retry}>{String(err())}</p>}><Child label="x" /></Try></div>
}`,
  ],
  'nested blocks': [
    `export default function C() {
  let groups = state([{ name: 'g', items: [1, 2] }])
  return <div>{for (const g of groups)}<section>{if (g.items.length)}<ul>{for (const n of g.items)}<li>{n}</li>{/for}</ul>{else}<p>empty</p>{/if}</section>{/for}</div>
}`,
    `import { state, For, If } from '@qatjs/core'
export default function C() {
  const groups = state([{ name: 'g', items: [1, 2] }])
  return <div><For each={groups()}>{(g) => <section><If when={g.items.length} fallback={<p>empty</p>}><ul><For each={g.items}>{(n) => <li>{n}</li>}</For></ul></If></section>}</For></div>
}`,
  ],
  // ---------------------------------------------------------------- attributes and directives
  'class: and style: directives': [
    `export default function C() {
  let on = state(true)
  let size = state(12)
  return <p class="t" class:on={on} style:font-size={size + 'px'}>x</p>
}`,
    `import { state } from '@qatjs/core'
export default function C() {
  const on = state(true)
  const size = state(12)
  return <p class="t" class:on={on()} style:font-size={size() + 'px'}>x</p>
}`,
  ],
  'style object': [
    `export default function C() {
  let c = state('red')
  return <p style={{ color: c, margin: 0 }}>x</p>
}`,
    `import { state } from '@qatjs/core'
export default function C() {
  const c = state('red')
  return <p style={{ color: c(), margin: 0 }}>x</p>
}`,
  ],
  'on: modifiers': [
    `export default function C() {
  let n = state(0)
  return <form on:submit|prevent={() => n++}><button on:click|stop|once={() => n++}>go</button></form>
}`,
    `import { state, withModifiers } from '@qatjs/core'
export default function C() {
  const n = state(0)
  return <form on:submit={withModifiers(() => n.set(n() + 1), ['prevent'])}><button on:click={withModifiers(() => n.set(n() + 1), ['stop', 'once'])}>go</button></form>
}`,
  ],
  'bind: value and checked': [
    `export default function C() {
  let name = state('')
  let ok = state(false)
  return <form><input bind:value={name} /><input type="checkbox" bind:checked={ok} />{name}</form>
}`,
    `import { state } from '@qatjs/core'
export default function C() {
  const name = state('')
  const ok = state(false)
  return <form><input bind:value={name} /><input type="checkbox" bind:checked={ok} />{name()}</form>
}`,
  ],
  'bind: a deep field': [
    `export default function C() {
  let form = state({ email: '' })
  return <input bind:value={form.email} />
}`,
    `import { state } from '@qatjs/core'
export default function C() {
  const form = state({ email: '' })
  return <input bind:value={form().email} />
}`,
  ],
  'transition: fade': [
    `export default function C() {
  let open = state(false)
  return <div><button on:click={() => (open = !open)}>toggle</button>{if (open)}<p transition:fade>hi</p>{/if}</div>
}`,
    `import { state, If } from '@qatjs/core'
export default function C() {
  const open = state(false)
  return <div><button on:click={() => open.set(!open())}>toggle</button><If when={open()}><p transition:fade>hi</p></If></div>
}`,
  ],
  'Portal and Dynamic': [
    `export default function C() {
  let tag = state('h2')
  return <div><Portal to="body"><p>x</p></Portal><Dynamic tag={tag}>t</Dynamic></div>
}`,
    `import { state, Portal, Dynamic } from '@qatjs/core'
export default function C() {
  const tag = state('h2')
  return <div><Portal to="body"><p>x</p></Portal><Dynamic tag={tag()}>t</Dynamic></div>
}`,
  ],
  'define: a custom element': [
    `export default function Badge({ text }: { text: string }) {
  return <b>{text}</b>
}
define('x-badge', Badge)`,
    `import { define } from '@qatjs/core'
export default function Badge({ text }: { text: string }) {
  return <b>{text}</b>
}
define('x-badge', Badge)`,
  ],
  'several roots': [
    `export default function C() {
  return <h1>a</h1> <p>b</p>
}`,
    `export default function C() {
  return [<h1>a</h1>, <p>b</p>]
}`,
  ],
  'scoped styles': [
    `export default function Card({ title }: { title: string }) {
  return <section class="card"><h2>{title}</h2></section>
}
<style>.card { padding: 4px }
.card h2 { margin: 0 }
</style>`,
    `import './lib/card.css' with { scope: 'component' }
export default function Card({ title }: { title: string }) {
  return <section class="card"><h2>{title}</h2></section>
}`,
  ],
  'compound components (Tabs.Tab)': [
    `const Ctx = Symbol('tabs')
function Tab({ id }: { id: string }) {
  const sel = inject<() => string>(Ctx)
  return <button class:on={sel() === id}>{id}</button>
}
export default function Tabs({ value }: { value: string }) {
  provide(Ctx, () => value)
  return <div><Tabs.Tab id="a" /><Tabs.Tab id="b" /></div>
}
Tabs.Tab = Tab`,
    `import { inject, provide } from '@qatjs/core'
const Ctx = Symbol('tabs')
function Tab({ id }: { id: string }) {
  const sel = inject<() => string>(Ctx)
  return <button class:on={sel() === id}>{id}</button>
}
export default function Tabs({ value }: { value: string }) {
  provide(Ctx, () => value)
  return <div><Tabs.Tab id="a" /><Tabs.Tab id="b" /></div>
}
Tabs.Tab = Tab`,
  ],
  'compile-time constants (D35)': [
    `const SIZE = 3
export default function C() {
  return <p data-size={SIZE} title={'n' + SIZE}>{SIZE * 2}</p>
}`,
    `const SIZE = 3
export default function C() {
  return <p data-size={SIZE} title={'n' + SIZE}>{SIZE * 2}</p>
}`,
  ],
  'imported signals': [
    `import { count } from './lib/store'
export default function C() {
  return <p>{count() + 1}</p>
}`,
    `import { count } from './lib/store'
export default function C() {
  return <p>{count() + 1}</p>
}`,
  ],
}
