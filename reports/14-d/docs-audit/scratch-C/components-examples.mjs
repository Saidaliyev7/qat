// docs/components.md examples: slots, compound Tabs (bind:value), a11y diagnostics, qat-ignore
import { qx, tick, lib, compile } from './harness.mjs'
const { render, signal } = await lib('qat')
const m = await qx({
  'card.qx': `export default function Card({ children, slots }) {
  return (
    <article class="card">
      <header>{slots?.header}</header>
      {children}
      <footer>{slots?.footer}</footer>
    </article>
  )
}`,
  'usage.qx': `import Card from './card.qx'
export default function Usage() {
  return (
    <Card>
      <h2 slot="header">Title</h2>
      <p>Body</p>
      <small slot="footer">Footer</small>
    </Card>
  )
}`,
  'tabs.qx': `const TabsContext = Symbol('tabs')
export default function Tabs({ value, children }) {
  let emit = emits<{ 'update:value': string }>()
  let own = state<string | undefined>(undefined)
  let tabs = shallow<string[]>([])
  let selected = derived(value ?? own ?? tabs[0])
  provide(TabsContext, {
    selected: () => selected,
    select: (id: string) => ((own = id), emit('update:value', id)),
    register: (id: string) => ((tabs = [...tabs, id]), () => (tabs = tabs.filter((t) => t !== id))),
  })
  return <div class="tabs">{children}</div>
}
function Tab({ id, children }) {
  const ctx = inject(TabsContext)
  mount(() => ctx.register(id))
  return <button role="tab" aria-selected={String(ctx.selected() === id)} on:click={() => ctx.select(id)}>{children}</button>
}
function Panel({ id, children }) {
  const ctx = inject(TabsContext)
  return <div role="tabpanel" hidden={ctx.selected() !== id}>{children}</div>
}
Tabs.Tab = Tab
Tabs.Panel = Panel`,
  'product.qx': `import Tabs from './tabs.qx'
export let seen
export default function Product() {
  let tab = state('about')
  seen = () => tab
  return (
    <Tabs bind:value={tab}>
      <Tabs.Tab id="about">About</Tabs.Tab>
      <Tabs.Tab id="reviews">Reviews</Tabs.Tab>
      <Tabs.Panel id="about">A</Tabs.Panel>
      <Tabs.Panel id="reviews">R</Tabs.Panel>
    </Tabs>
  )
}`,
})
const el = document.createElement('div')
document.body.append(el)
render(() => m['usage.qx'].default({}), el)
console.log('slots:', el.innerHTML)
const p = document.createElement('div')
document.body.append(p)
render(() => m['product.qx'].default({}), p)
const panels = () => [...p.querySelectorAll('[role=tabpanel]')].map((x) => x.textContent + (x.hidden ? ':hidden' : ':shown')).join(' ')
console.log('tabs initial:', panels(), 'tab=', m['product.qx'].seen())
p.querySelectorAll('[role=tab]')[1].click()
await tick()
console.log('tabs after click:', panels(), 'parent tab=', m['product.qx'].seen())

const diag = (name, src) => console.log(name, compile(src, { filename: 'x.qx' }).diagnostics.map((d) => `${d.code}(${d.severity}) fix=${JSON.stringify(d.fix ?? null)}`))
diag('search (doc says clean):', `export default function Search({ results }) {
  let q = state('')
  return (
    <form role="search">
      <label for="q">Search</label>
      <input id="q" type="search" bind:value={q} />
      <button aria-label="Clear" on:click={() => (q = '')}>×</button>
      <ul>
        {for (const r of results)}
          <li key={r.id}><a href={r.url}>{r.title}</a></li>
        {/for}
      </ul>
    </form>
  )
}`)
diag('card ignore:', `export default function Card({ open }) {
  return (
    <section>
      {/* qat-ignore QX-A11Y-CLICK — the whole card is a big target; its heading link is the keyboard path */}
      <div class="card" on:click={open}>
        <h2><a href="/item">Item</a></h2>
      </div>
    </section>
  )
}`)
diag('card no ignore:', `export default function Card({ open }) {
  return <section><div class="card" on:click={open}><h2><a href="/item">Item</a></h2></div></section>
}`)
diag('a11y set:', `export default function A() {
  return <main><img src="a.png" /><button></button><a href="/x"></a><span on:click={() => 1}>x</span><input /><select></select><textarea /><div tabindex="2">t</div><input type="hidden" /></main>
}`)
diag('script ignore:', `export function f(){ return 1 }
export default function A() {
  // qat-ignore a11y-alt
  const x = <img src="a.png" />
  return x
}`)
diag('ignore two codes:', `export default function A() {
  return <main>{/* qat-ignore QX-A11Y-ALT QX-A11Y-TABINDEX */}<img src="a.png" tabindex="3" /></main>
}`)
