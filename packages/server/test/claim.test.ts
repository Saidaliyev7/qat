// @vitest-environment happy-dom
// The claim corpus (DESIGN.md §5): for each shape the compiler emits, the browser keeps every node
// the server wrote — the same objects — and the result works. Plus: a client value that differs
// from the server's touches only its own nodes.
import { afterEach, describe, expect, it } from 'vitest'
import { build, nodes, resume, serverRender, tick } from './harness'

afterEach(() => {
  document.body.innerHTML = ''
  delete (globalThis as any).__client
})

/** render on the server, resume, and return the nodes the browser had to make (empty texts aside) */
async function roundTrip(files: Record<string, string>, settle = 40) {
  const f = build(files)
  const { html } = await serverRender(f.server)
  let before: Node[] = []
  const r = await resume(html, f.client, () => (before = nodes(document.getElementById('app')!)))
  await tick(settle)
  const after = nodes(r.root)
  const made = after.filter((n) => !before.includes(n) && !(n.nodeType === 3 && !n.textContent))
  const kept = before.filter((n) => r.root.contains(n)).length
  return { ...r, html, before, made, kept }
}

const PANEL = `export default function Panel({ children }) { return <div class="panel">{children}</div> }`
const CASES: [string, Record<string, string>, (root: HTMLElement) => void][] = [
  ['text and attributes', { 'a.qx': `export default function A() { let n = state(3); return <p title={'t' + n} class:on={n > 2}>{n} items, {n * 2} parts</p> }` }, (r) => expect([r.querySelector('p')!.textContent, r.querySelector('p')!.title, r.querySelector('p')!.className]).toEqual(['3 items, 6 parts', 't3', 'on'])],
  ['adjacent and empty texts', { 'a.qx': `export default function A() { let e = state(''); return <p>{'a'}{e}{'b'}</p> }` }, (r) => expect(r.querySelector('p')!.textContent).toBe('ab')],
  ['blocks: if, switch, nested', { 'a.qx': `export default function A() { let k = state('b'); let n = state(2); return <div>{switch (k)}{case 'a'}<i>a</i>{case 'b'}{if (n > 1)}<b>{n}</b>{else}<u>small</u>{/if}{default}none{/switch}</div> }` }, (r) => expect(r.textContent).toBe('2')],
  ['a keyed list of components', { 'a.qx': `import Row from './row.qx'\nexport default function A() { let rows = state([{ id: 1, t: 'x' }, { id: 2, t: 'y' }]); return <ul>{for (const r of rows)}<Row key={r.id} t={r.t} />{/for}</ul> }`, 'row.qx': `export default function Row({ t }) { return <li>row {t}</li> }` }, (r) => expect(r.textContent).toBe('row xrow y')],
  ['multi-node rows', { 'a.qx': `export default function A() { let xs = state(['p', 'q']); return <dl>{for (const x of xs)}<dt>{x}</dt><dd>of {x}</dd>{/for}</dl> }` }, (r) => expect(r.querySelectorAll('dt').length).toBe(2)],
  // (the docs site's agents page: multi-node rows after a static sibling, a keyed list after them)
  ['multi-node rows after a sibling, then another list', { 'a.qx': `export default function A() { let xs = state(['p', 'q']); let cs = state([{ id: 'a', n: 1 }, { id: 'b', n: 2 }]); return <table><thead><tr><th>Cat</th>{for (const x of xs)}<th>{x + ' q'}</th><th>{x + ' r'}</th>{/for}</tr></thead><tbody>{for (const c of cs)}<tr key={c.id}><th>{c.id}<span>{c.n} tasks</span></th>{for (const v of xs)}<td>{v}</td>{/for}</tr>{/for}</tbody></table> }` }, (r) => expect([r.querySelectorAll('thead th').length, r.querySelectorAll('tbody tr').length, r.querySelectorAll('tbody td').length]).toEqual([5, 2, 4])],
  ['several roots, svg and a table', { 'a.qx': `export default function A() { let r = state(4); return (<h2>chart</h2> <svg viewBox="0 0 10 10"><circle r={r} /></svg> <table><tbody><tr><td>{r}</td></tr></tbody></table>) }` }, (r) => expect(r.querySelector('circle')!.getAttribute('r')).toBe('4')],
  ['children through a component, blocks in them, a settled keyed load', { 'panel.qx': PANEL, 'a.qx': `import Panel from './panel.qx'\nexport default function A() { let l = load(() => new Promise((ok) => setTimeout(() => ok(['x', 'y']), 10)), { key: ['l'], stream: 'critical' }); return <Panel>{if (l.loading)}<p>wait</p>{else}<ul>{for (const x of l.data ?? [])}<li>{x}</li>{/for}</ul>{/if}<form><input /></form></Panel> }` }, (r) => expect(r.querySelectorAll('li').length).toBe(2)],
  // (Phase 14 B, from the admin's sidebar: a row that is a branch, in it an optional count and an empty nested list)
  // (its `narrow` written by a button: never written, the compiler folds the branch away and the
  // case tests no branch at all — how Phase 14 B's version passed while the sidebar re-made its rows, 14 C)
  ['rows that are a branch, an optional part and an empty list in it', { 'a.qx': `export default function A() { let narrow = state(false); let items = state([{ h: 'a' }, { h: 'b', n: 1 }, { h: 'c' }, { h: 'd' }, { h: 'e' }]); return <nav><button on:click={() => (narrow = !narrow)}>narrow</button>{for (const it of items)}{if (narrow)}<i>{it.h}</i>{else}<a href={it.h}><span>{it.h}</span>{if (it.n !== undefined)}<b>{it.n}</b>{/if}</a>{for (const s of it.subs ?? [])}<a class="sub">{s}</a>{/for}{/if}{/for}</nav> }` }, (r) => expect(r.querySelectorAll('a').length).toBe(5)],
  ['the sidebar: groups, a heading branch, an icon or a square, the row a branch', { 'a.qx': `const square = () => <span class="sq"></span>
export default function A() {
  let narrow = state(false)
  const groups = [{ items: [{ label: 'Dash', href: '#d' }, { label: 'Orders', href: '/o', current: true, count: 1 }, { label: 'Products', href: '#p' }, { label: 'Stock', href: '#s' }, { label: 'Reports', href: '#r' }] }, { label: 'Settings', items: [{ label: 'Team', href: '#t' }] }]
  return <nav><button on:click={() => (narrow = !narrow)}>narrow</button>{for (const g of groups)}<div class="g">{if (g.label && !narrow)}<span class="h">{g.label}</span>{/if}{for (const it of g.items)}{if (narrow)}<a class="i" href={it.href}>{it.icon ? <span>{it.icon}</span> : square()}</a>{else}<a class="i" href={it.href} aria-current={it.current ? 'page' : undefined}>{it.icon ? <span>{it.icon}</span> : square()}<span class="l">{it.label}</span>{if (it.count !== undefined)}<span class="c">{it.count}</span>{/if}</a>{for (const sub of it.items ?? [])}<a class="s" href={sub.href}>{sub.label}</a>{/for}{/if}{/for}</div>{/for}</nav>
}` }, (r) => expect(r.querySelectorAll('a.i').length).toBe(6)],
  // (the ui Sidebar's own shape: in a component of its own, its groups a prop, its \`narrow\` from one)
  ['rows that are a branch, in a component whose list is a prop', { 'side.qx': `export function Side(props) { let narrow = state(!!props.collapsed); return <nav>{for (const it of props.items)}{if (narrow)}<i>{it.h}</i>{else}<a href={it.h}>{it.h}</a>{/if}{/for}</nav> }`, 'a.qx': `import { Side } from './side.qx'\nexport default function A() { return <div><Side items={['a', 'b', 'c', 'd', 'e'].map((h) => ({ h }))} /></div> }` }, (r) => expect(r.querySelectorAll('a').length).toBe(5)],
  ['try/catch: the catch branch', { 'a.qx': `export default function A() { return <div>{try}<Bad />{catch (e, retry)}<p class="err">{e.message}</p><button on:click={retry}>again</button>{/try}</div> }\nfunction Bad() { throw new Error('no') }` }, (r) => expect(r.querySelector('.err')!.textContent).toBe('no')],
]

describe('claim: the browser keeps every server node', () => {
  it.each(CASES)('%s', async (_, files, check) => {
    // (a.qx, the entry, first)
    const t = await roundTrip({ 'a.qx': files['a.qx'], ...files })
    expect(t.made).toEqual([])
    expect(t.kept).toBeGreaterThan(0)
    check(t.root)
  })

  it('a branch given to a component as its children, the other one in the browser: the browser’s is shown (a cart kept in localStorage, empty on the server)', async () => {
    const f = build({
      'a.qx': `import Box from './box.qx'
export default function A() {
  let n = state(globalThis.__client ? 2 : 1)
  return <main><Box>{if (n > 1)}<u>full</u>{else}<s>empty</s>{/if}</Box><Box><b>e</b>{if (n > 1)}<u>full</u>{else}<s>empty</s>{/if}</Box><footer>static</footer></main>
}`,
      'box.qx': `export default function Box(props) { return <section>{props.children}</section> }`,
    })
    const { html } = await serverRender(f.server)
    expect(html).toContain('<s>empty</s>')
    const { root } = await resume(html, f.client, () => ((globalThis as any).__client = true))
    await tick(20)
    expect([...root.querySelectorAll('section')].map((s) => s.textContent)).toEqual(['full', 'efull'])
    expect(root.querySelector('s')).toBeNull()
  })

  it('a different client value touches only its own nodes (persist, a browser-only value)', async () => {
    const src = `export default function A() {
      let who = state(globalThis.__client ?? 'guest')
      return <main><h1>Shop</h1><p class="who">Hello {who}</p>{if (who === 'guest')}<a class="in">sign in</a>{else}<b class="out">sign out</b>{/if}<footer>static</footer></main>
    }`
    const f = build({ 'a.qx': src })
    const { html } = await serverRender(f.server)
    let before: Node[] = []
    const { root } = await resume(html, f.client, () => {
      before = nodes(document.getElementById('app')!)
      ;(globalThis as any).__client = 'Ada'
    })
    await tick(20)
    const after = nodes(root)
    expect(root.querySelector('.who')!.textContent).toBe('Hello Ada')
    // the text node changed its data in place; the branch made its own content; everything else is the server's
    const made = after.filter((n) => !before.includes(n))
    expect(made.map((n) => (n as Element).outerHTML ?? n.textContent)).toEqual(['<b class="out">sign out</b>', 'sign out'])
    for (const sel of ['main', 'h1', '.who', 'footer']) expect(before).toContain(root.querySelector(sel))
    expect(root.querySelector('.in')).toBeNull()
  })

  it("then: 'user' renders the public value on the server and replaces it in the browser, in its own nodes", async () => {
    const src = `export default function A() {
      let price = load(() => (globalThis.__client ? Promise.resolve('9.50 (yours)') : Promise.resolve('10.00')), { cache: 'static', then: 'user', stream: 'critical' })
      return <section><h2>Kettle</h2><p class="price">{price.data}</p></section>
    }`
    const f = build({ 'a.qx': src })
    const { html } = await serverRender(f.server)
    expect(html).toContain('10.00')
    let before: Node[] = []
    let text: Node | null = null
    const { root } = await resume(html, f.client, () => {
      before = nodes(document.getElementById('app')!)
      ;(globalThis as any).__client = true
    })
    text = root.querySelector('.price')!.firstChild!.nextSibling
    await tick(20)
    expect(root.querySelector('.price')!.textContent).toBe('9.50 (yours)')
    expect(nodes(root).filter((n) => !before.includes(n))).toEqual([])
    expect(root.querySelector('.price')!.firstChild!.nextSibling).toBe(text)
  })
})
