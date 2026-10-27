// Unformatted .qx inputs for the idempotence and same-program checks (each must compile without errors).
export const INPUTS: Record<string, string> = {
  'if-basic': `export default function Badge({ count }: { count: number }) {
  return <span class="badge">{if (count > 99)}99+{else}{count}{/if}</span>
}`,
  'if-chain': `export default function Status({ code }: { code: number }) {
  return <div class="status">{if (code >= 500)}<strong class="error">Server error</strong>{else if (code >= 400)}<strong class="warn">Request error</strong>{else if (code >= 300)}<em>Redirect</em>{else}<span>OK</span>{/if}</div>
}`,
  'if-plural': `export default function Cart({ items }: { items: string[] }) {
  return <p>You have {items.length} item{if (items.length !== 1)}s{/if} in your cart.</p>
}`,
  'if-text-branches': `export default function Greeting({ hour }: { hour: number }) {
  return <h1>{if (hour < 12)}Good morning{else if (hour < 18)}Good afternoon{else}Good evening{/if}, friend</h1>
}`,
  'for-basic': `export default function List({ names }: { names: string[] }) {
  return <ul>{for (const name of names)}<li>{name}</li>{/for}</ul>
}`,
  'for-keyed': `type Todo = { id: number; title: string; done: boolean }
export default function Todos({ todos }: { todos: Todo[] }) {
  return <ul class="todos">{for (const todo of todos)}<li key={todo.id} class:done={todo.done}>{todo.title}</li>{/for}</ul>
}`,
  'for-entries': `export default function Ranking({ players }: { players: { name: string; score: number }[] }) {
  return <ol>{for (const [i, p] of entries(players))}<li key={p.name}><span class="rank">#{i + 1}</span> {p.name}: {p.score}</li>{/for}</ol>
}`,
  'for-destructure': `export default function Pairs({ map }: { map: Map<string, number> }) {
  return <dl>{for (const [key, value] of map)}<dt>{key}</dt><dd>{value}</dd>{/for}</dl>
}`,
  'switch-basic': `export default function Icon({ kind }: { kind: 'ok' | 'warn' | 'error' }) {
  return <i class="icon">{switch (kind)}{case 'ok'}✓{case 'warn'}!{default}✗{/switch}</i>
}`,
  'switch-elements': `type Shape = { kind: 'circle'; r: number } | { kind: 'rect'; w: number; h: number }
export default function Area({ shape }: { shape: Shape }) {
  return <p>{switch (shape.kind)}{case 'circle'}<span class="circle">Circle with radius {shape.r}</span>{case 'rect'}<span class="rect">Rectangle {shape.w} × {shape.h}</span>{/switch}</p>
}`,
  'switch-default-only': `export default function Fallback({ mode }: { mode: string }) {
  return <section>{switch (mode)}{default}<p>Nothing selected</p>{/switch}</section>
}`,
  'try-basic': `import Chart from './chart.qx'
export default function Panel() {
  return <div class="panel">{try}<Chart />{catch (err)}<p class="error">Chart failed: {err.message}</p>{/try}</div>
}`,
  'try-retry': `import Feed from './feed.qx'
export default function Safe() {
  return <main>{try}<Feed />{catch (err, retry)}<p>{err.message}</p><button on:click={retry}>Try again</button>{/try}</main>
}`,
  'try-no-binding': `import Widget from './widget.qx'
export default function Guarded() {
  return <aside>{try}<Widget />{catch}<p>Unavailable</p>{/try}</aside>
}`,
  'nested-blocks': `type Group = { name: string; items: { id: number; kind: 'a' | 'b'; label: string }[] }
export default function Groups({ groups }: { groups: Group[] }) {
  return <div class="groups">{for (const g of groups)}<section key={g.name}><h2>{g.name}</h2>{if (g.items.length)}<ul>{for (const item of g.items)}<li key={item.id}>{switch (item.kind)}{case 'a'}<b>{item.label}</b>{case 'b'}<i>{item.label}</i>{/switch}</li>{/for}</ul>{else}<p class="empty">No items</p>{/if}</section>{/for}</div>
}`,
  'nested-if-in-try': `import Profile from './profile.qx'
export default function Account({ user }: { user?: { name: string } }) {
  return <div>{try}{if (user)}<Profile name={user.name} />{else}<a href="/login">Sign in</a>{/if}{catch (err)}{if (err.status === 401)}<p>Session expired</p>{else}<p>{err.message}</p>{/if}{/try}</div>
}`,
  'root-block': `import Profile from './profile.qx'
import Login from './login.qx'
export default function Gate({ user }: { user?: string }) {
  return ({if (user)}<Profile name={user} />{else}<Login />{/if})
}`,
  'root-for': `export default function Cells({ values }: { values: number[] }) {
  return ({for (const v of values)}<td>{v}</td>{/for})
}`,
  'multiple-roots': `export default function Header({ title, subtitle }: { title: string; subtitle: string }) {
  return <h1 class="title">{title}</h1> <p class="subtitle">{subtitle}</p>
}`,
  'multiple-roots-blocks': `export default function Page({ items }: { items: string[] }) {
  return (<h1>Items</h1>
    {if (items.length === 0)}<p>Nothing here yet.</p>{/if}
    <ul>{for (const item of items)}<li>{item}</li>{/for}</ul>)
}`,
  'render-prop-roots': `import Table from './table.qx'
type Row = { name: string; email: string }
export default function People({ rows }: { rows: Row[] }) {
  return <Table rows={rows}>{(row: Row) => (<td>{row.name}</td> <td>{row.email}</td>)}</Table>
}`,
  'slot-roots': `import Card from './card.qx'
export default function Usage() {
  return <Card header={(<h2>Title</h2> <small>Subtitle</small>)}><p>Body</p></Card>
}`,
  'events-modifiers': `export default function Form() {
  let sent = state(0)
  const submit = () => sent++
  return <form on:submit|prevent={submit} on:keydown|stop={(e) => e.key === 'Escape' && (sent = 0)}><button on:click|once={() => console.log('first click')}>Send</button><div on:scroll|passive={() => {}} on:click|self|capture={() => {}}>Sent {sent} times</div></form>
}`,
  'events-layer': `export default function Pad(props) {
  let y = on:scroll|throttle:100(window, () => window.scrollY)
  let q = state('')
  return <div on:*={props} on:swipe:left={() => (q = 'left')} on:swipe:right|once={() => (q = 'right')} on:long|long:800={() => (q = 'long')}><input aria-label="q" on:input|debounce:300={(e, el, v) => (q = v)} on:keydown|key:Ctrl+K={() => (q = '')} />{y} {q}</div>
}`,
  'bind-all': `export default function Settings() {
  let name = state('')
  let agree = state(false)
  let color = state('red')
  let tags = state<string[]>([])
  let files = state<FileList | null>(null)
  return <fieldset><input bind:value={name} placeholder="Name" /><input type="checkbox" bind:checked={agree} /><label><input type="radio" value="red" bind:group={color} /> Red</label><label><input type="radio" value="blue" bind:group={color} /> Blue</label><input type="checkbox" value="new" bind:group={tags} /><input type="file" bind:files={files} /></fieldset>
}`,
  'class-style-directives': `export default function Pill({ active, color, size }: { active: boolean; color: string; size: number }) {
  return <span class="pill" class:active={active} class:is-large={size > 2} style:color={color} style:font-size={size + 'rem'} style={{ padding: '2px 6px' }}>pill</span>
}`,
  'ref-and-mount': `export default function AutoFocus() {
  let input: HTMLInputElement | undefined
  mount(() => input?.focus())
  return <input ref={input} type="search" />
}`,
  'transitions': `export default function Toast({ message }: { message: string }) {
  let open = state(true)
  return <div>{if (open)}<p class="toast" transition:fade on:click={() => (open = false)}>{message}</p>{/if}<aside transition:slide={{ duration: 300 }}>details</aside></div>
}`,
  'long-attributes': `export default function Field({ id, label, value, error }: { id: string; label: string; value: string; error?: string }) {
  return <div class="field"><label for={id} class="field-label">{label}</label><input id={id} name={id} type="text" class="field-input" value={value} aria-invalid={error ? 'true' : 'false'} aria-describedby={id + '-error'} autocomplete="off" spellcheck={false} /></div>
}`,
  'text-between-elements': `export default function Legal() {
  return <p>By continuing you agree to our <a href="/terms">terms</a> and <a href="/privacy">privacy policy</a>. Questions? <strong>Write to us</strong> any time, we answer within <em>two</em> working days.</p>
}`,
  'comments': `// A component with comments in every place a comment can go.
/** The label shown when there is nothing to show. */
const EMPTY = 'Nothing'

export default function Commented({ items }: { items: string[] }) {
  // the count is derived, never stored
  let count = derived(items.length) // trailing comment
  /* a block comment */
  return <div>{/* a JSX comment */}{if (count)}{/* inside a block */}<ul>{for (const item of items)}<li>{item}</li>{/for}</ul>{else}{EMPTY}{/if}</div>
}`,
  'ts-interface-props': `export interface ButtonProps {
  /** visual style */
  variant?: 'primary' | 'secondary'
  disabled?: boolean
  label: string
}

export default function Button({ variant = 'primary', disabled = false, label }: ButtonProps) {
  let emit = emits<{ press: MouseEvent }>()
  return <button class={'btn btn-' + variant} disabled={disabled} on:click={(e) => emit('press', e)}>{label}</button>
}`,
  'ts-generics': `type Option<T> = { value: T; label: string }
export default function Select<T extends string | number>({ options, value }: { options: Option<T>[]; value?: T }) {
  let emit = emits<{ 'update:value': T }>()
  return <select on:change={(e) => emit('update:value', options[(e.currentTarget as HTMLSelectElement).selectedIndex].value)}>{for (const o of options)}<option key={o.value} selected={o.value === value}>{o.label}</option>{/for}</select>
}`,
  'ts-const-and-types': `const Level = { Low: 0, Mid: 1, High: 2 } as const; type Level = (typeof Level)[keyof typeof Level]
type Props = { level: Level; title?: string }
export default function Meter({ level, title = 'Level' }: Props) {
  const labels: Record<Level, string> = { [Level.Low]: 'low', [Level.Mid]: 'mid', [Level.High]: 'high' }
  return <meter title={title} min={0} max={2} value={level}>{labels[level]}</meter>
}`,
  'state-derived-watch': `export default function Search() {
  let query = state('')
  let results = state<string[]>([])
  let trimmed = derived(query.trim().toLowerCase())
  watch(trimmed, (now, before) => { if (now !== before) results = [] })
  effect(() => { document.title = trimmed ? 'Search: ' + trimmed : 'Search' })
  return <section><input type="search" bind:value={query} /><p>{results.length} results for “{trimmed}”</p></section>
}`,
  'load-states': `import { api } from './api.js'
export default function Users() {
  let users = load(() => api.users(), { key: ['users'] })
  return <div>{if (users.loading)}<p class="spinner">Loading…</p>{else if (users.error)}<p class="error">{users.error.message}</p>{else}<ul>{for (const u of users.data ?? [])}<li key={u.id}>{u.name}</li>{/for}</ul>{/if}<button on:click={() => users.reload()}>Reload</button></div>
}`,
  'provide-inject': `const Theme = Symbol('theme')
export default function ThemeRoot({ children }: { children?: () => unknown }) {
  let dark = state(false)
  provide(Theme, { dark: () => dark, toggle: () => (dark = !dark) })
  return <div class="theme" class:dark={dark}>{children}</div>
}
export function ThemeToggle() {
  const theme = inject<{ dark(): boolean; toggle(): void }>(Theme)
  return <button on:click={theme.toggle}>{if (theme.dark())}Light mode{else}Dark mode{/if}</button>
}`,
  'several-components': `export function Title({ text }: { text: string }) { return <h2 class="title">{text}</h2> }
export function Subtitle({ text }: { text: string }) { return <h3 class="subtitle">{text}</h3> }
export default function Heading({ title, subtitle }: { title: string; subtitle?: string }) {
  return <header><Title text={title} />{if (subtitle)}<Subtitle text={subtitle} />{/if}</header>
}`,
  'custom-elements': `export default function Embed({ src }: { src: string }) {
  return <qat-frame src={src} loading="lazy"><qat-spinner slot="loading" size="small" /></qat-frame>
}`,
  'svg': `export default function Logo({ size = 24 }: { size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"><circle cx="12" cy="12" r="10" /><path d="M8 12l3 3 5-6" /></svg>
}`,
  'style-plain': `export default function Card({ title }: { title: string }) {
  return <article class="card"><h2 class="card-title">{title}</h2></article>
}

<style>
.card{border:1px solid #ddd;border-radius:8px;padding:1rem}
.card-title{margin:0;font-size:1.25rem}
.card:hover .card-title{color:var(--accent)}
</style>`,
  'style-scss': `export default function Nav({ links }: { links: { href: string; text: string }[] }) {
  return <nav class="nav">{for (const l of links)}<a key={l.href} href={l.href}>{l.text}</a>{/for}</nav>
}

<style lang="scss">
$gap: 0.5rem;
.nav { display: flex; gap: $gap;
  a { color: inherit; &:hover { text-decoration: underline } }
}
</style>`,
  'style-global': `export default function Layout({ children }: { children?: () => unknown }) {
  return <div class="layout">{children}</div>
}

<style>
:global(html, body) { margin: 0; height: 100% }
.layout :global(.prose) p { line-height: 1.6 }
.layout { min-height: 100vh }
</style>`,
  'style-media-keyframes': `export default function Spinner() {
  return <div class="spinner" role="status" aria-label="Loading" />
}

<style>
@keyframes spin { from { transform: rotate(0deg) } to { transform: rotate(360deg) } }
.spinner { width: 1rem; height: 1rem; animation: spin 1s linear infinite }
@media (prefers-reduced-motion: reduce) { .spinner { animation: none } }
</style>`,
  'style-scope-native': `export default function Quote({ text }: { text: string }) {
  return <blockquote class="quote">{text}</blockquote>
}

<style scope="native">
.quote { font-style: italic; border-left: 3px solid currentColor; padding-left: 1rem }
</style>`,
  'style-nesting': `export default function Menu() {
  return <ul class="menu"><li class="item">One</li><li class="item">Two</li></ul>
}

<style>
.menu { list-style: none; & .item { padding: 4px; &:hover { background: #eee } } }
</style>`,
  'portal-dynamic': `export default function Modal({ open, as = 'h2' }: { open: boolean; as?: string }) {
  return <div>{if (open)}<Portal to={document.body}><div class="modal"><Dynamic tag={as}>Dialog</Dynamic></div></Portal>{/if}</div>
}`,
  'children-slots': `import Card from './card.qx'
export default function Slots() {
  return <Card><h2 slot="header">Title</h2><p>Body text goes here.</p><small slot="footer">Footer</small></Card>
}`,
  'expose-ref': `import Editor from './editor.qx'
export default function Host() {
  let editor: { focus(): void } | undefined
  return <div><Editor ref={editor} /><button on:click={() => editor?.focus()}>Focus editor</button></div>
}`,
  'counter-js': `export default function Counter({ start = 0 }) {
  let count = state(start)
  let double = derived(count * 2)
  mount(() => console.log('in the document'))
  return <button on:click={() => count++}>{count} × 2 = {double}</button>
}`,
  'empty-blocks': `export default function Placeholder({ ready, mode }: { ready: boolean; mode: string }) {
  return <div>{if (ready)}{/if}{switch (mode)}{/switch}</div>
}`,
  'long-head': `type Item = { name: string; visible: boolean; tags: string[] }
export default function Filtered({ items, query }: { items: Item[]; query: string }) {
  return <ul>{for (const item of items.filter((i) => i.visible && i.name.toLowerCase().includes(query.toLowerCase())))}<li>{item.name}</li>{/for}</ul>
}`,
  'conditional-attr-children': `export default function Link({ href, external }: { href: string; external?: boolean }) {
  return <a href={href} target={external ? '_blank' : undefined} rel={external ? 'noopener noreferrer' : undefined}>{if (external)}<span class="sr-only">(opens in a new tab)</span>{/if}Visit</a>
}`,
  // badly indented, spaces inside tags, heads written loosely
  'messy-indentation': `export default function Messy({ list, on }: { list: number[]; on: boolean }) {
        return <div>
    {  if (on&&list.length>0)  }
  <ul>
        {for (const n of list)}   <li>{n*2}</li>
            {/for}
  </ul>
      {   else   }
              <p>off</p>
    {/if}
      </div>
}`,
  'messy-switch': `export default function Messy2({ k }: { k: 'a' | 'b' | 'c' }) {
  return <p>
  {switch (k)}

      {case 'a'}   <b>A</b>
   {case 'b'}
 <i>B</i>
        {default}    other
  {/switch}
  </p>
}`,
  'meaningful-spaces': `export default function Spaces({ a, b }: { a: boolean; b: string }) {
  return <p>{if (a)} yes {else} no {/if} and {switch (b)}{case 'x'} x {default} y {/switch}!</p>
}`,
  'single-line-roots': `export default function Inline() { return <dt>Term</dt> <dd>Definition</dd> }`,
  'roots-in-array': `export default function Arr() {
  const parts = [(<b>one</b> <i>two</i>), <u>three</u>]
  return <p>{parts}</p>
}`,
  'roots-in-call': `import { wrap } from './wrap.js'
export default function Call() {
  return <div>{wrap((<b>one</b> <i>two</i>))}</div>
}`,
  'roots-ternary': `export default function Ternary({ wide }: { wide: boolean }) {
  return wide ? (<aside>side</aside> <main>main</main>) : <main>main</main>
}`,
  'roots-template-literal': "export default function Pre({ code }: { code: string }) {\n  return (<pre>{`line one\n    line two, indented on purpose`}</pre> <p>{code}</p>)\n}",
  'dollar-names': `const $q = 1
const $q0_ = 2
export default function Dollars() {
  return <p on:click|prevent={() => $q + $q0_}>{if ($q)}x{/if}</p>
}`,
  'blocks-in-attribute-jsx': `import Card from './card.qx'
export default function Fancy({ items }: { items: string[] }) {
  return <Card header={<h2>{if (items.length)}{items.length} items{else}Empty{/if}</h2>}>{for (const i of items)}<p>{i}</p>{/for}</Card>
}`,
  'style-in-middle': `export function A() { return <p class="a">a</p> }

<style>
.a{color:red}
</style>

export function B() { return <p class="a">b</p> }
`,
  // with semi: false the statement before <style> must still end before it
  'style-after-jsx-const': `export default function Icon() { return <span class="i">{icon}</span> }
export const icon = <svg class="i" />;
<style>.i{width:1em}</style>
`,
  'style-empty': `export default function Bare() { return <p>bare</p> }
<style></style>
`,
}
