// @vitest-environment happy-dom
// Resume, never hydrate (DESIGN.md §5): the browser claims the server's nodes — the same objects
// after resume — and they work: events, bindings, blocks, lists.
import { afterEach, describe, expect, it } from 'vitest'
import { build, nodes, resume, serverRender, tick } from './harness'

afterEach(() => {
  document.body.innerHTML = ''
})

const COUNTER = `
import Item from './item.qx'
export default function App() {
  let n = state(2)
  let items = state(['a', 'b'])
  let label = derived(n > 2 ? 'many' : 'few')
  return (
    <main class="app">
      <h1>Count {n}</h1>
      <p class:hot={n > 3}>{label} and {'static'}</p>
      {if (n > 1)}<b>big</b>{else}<i>small</i>{/if}
      <ul>{for (const x of items)}<Item name={x} />{/for}</ul>
      <button on:click={() => (n++, items.push('c' + n))}>add</button>
    </main>
  )
}
`
const ITEM = `export default function Item({ name }) { return <li>item {name}</li> }`

describe('resume', () => {
  it('claims every server node: the same objects after resume, and they work', async () => {
    const files = build({ 'app.qx': COUNTER, 'item.qx': ITEM })
    const { html, status } = await serverRender(files.server)
    expect(status).toBe(200)
    expect(html).toContain('<h1>Count <!--[--><!--,-->2<!--]--><!----></h1>')
    // what the server wrote, before any script
    const { root } = await resume(html, files.client, () => {
      ;(globalThis as any).before = nodes(document.getElementById('app')!)
    })
    const before: Node[] = (globalThis as any).before
    const after = nodes(root)
    // only the protocol's own markers (`,`) are gone; every other node is the server's
    const kept = before.filter((n) => !(n.nodeType === 8 && (n as Comment).data === ','))
    expect(after.length).toBe(kept.length)
    after.forEach((n, i) => expect(n).toBe(kept[i]))
    expect(root.querySelector('h1')!.textContent).toBe('Count 2')
    // interactive: the click handler, the text binding, the branch, the list
    const h1Text = root.querySelector('h1')!.childNodes[1].nextSibling
    root.querySelector('button')!.click()
    expect(root.querySelector('h1')!.textContent).toBe('Count 3')
    expect(root.querySelector('h1')!.childNodes[1].nextSibling).toBe(h1Text)
    expect(root.querySelector('p')!.textContent).toBe('many and static')
    expect([...root.querySelectorAll('li')].map((l) => l.textContent)).toEqual(['item a', 'item b', 'item c3'])
    expect(root.querySelector('li')).toBe(kept.find((n) => (n as Element).localName === 'li'))
    root.querySelector('button')!.click()
    expect(root.querySelector('p')!.className).toBe('hot')
    await tick()
  })
  it('a branch of an element, a space and a component: each server node claimed, none made again (the string is made after the component)', async () => {
    const files = build({
      'app.qx': `import Badge from './badge.qx'
export default function App() {
  let was = state(10)
  return <p on:click={() => was++}>{String(was)}{if (was)}<span class="was">{String(was)}</span> <Badge>{\`-\${was}\`}</Badge>{/if}</p>
}`,
      'badge.qx': `export default function Badge(props) { return <b class="badge">{props.children}</b> }`,
    })
    const { html } = await serverRender(files.server)
    const { root } = await resume(html, files.client, () => {
      ;(globalThis as any).before = nodes(document.getElementById('app')!)
    })
    const kept = ((globalThis as any).before as Node[]).filter((n) => !(n.nodeType === 8 && (n as Comment).data === ','))
    const after = nodes(root)
    expect(after.length).toBe(kept.length)
    after.forEach((n, i) => expect(n).toBe(kept[i]))
    expect(root.querySelectorAll('.badge').length).toBe(1)
    expect(root.textContent).toBe('1010 -10')
    // (they work: the three places follow the state — by how much is this file's, each resume
    // before it left its own click listener on the document)
    root.querySelector('p')!.click()
    const now = /^(\d+)\1 -\1$/.exec(root.textContent ?? '')?.[1]
    expect(Number(now)).toBeGreaterThan(10)
  })
})
