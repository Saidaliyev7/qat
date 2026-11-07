// @vitest-environment happy-dom
// Compound components: <Tabs.Tab> is a component on both surfaces; parts share state through
// provide/inject and register while mounted (mount's cleanup unregisters).
import { afterEach, describe, expect, it } from 'vitest'
import { app, qx } from '../harness'

afterEach(() => (document.body.innerHTML = ''))

const QX = `const Ctx = Symbol('list')
function Item({ id }: { id: string }) {
  const c = inject<{ add(id: string): () => void; ids(): string[] }>(Ctx)
  mount(() => c.add(id))
  return <li>{id}</li>
}
export default function List() {
  let ids = shallow<string[]>([])
  let show = state(true)
  provide(Ctx, { add: (id: string) => ((ids = [...ids, id]), () => (ids = ids.filter((x) => x !== id))), ids: () => ids })
  return <div><ul><List.Item id="a" />{if (show)}<List.Item id="b" />{/if}</ul><p on:click={() => (show = !show)}>{ids.join(',')}</p></div>
}
List.Item = Item`

describe('compound components', () => {
  it('.qx: a member expression tag is a component', () => {
    expect(qx(QX).code).toContain("component(List.Item, { id: 'a' })")
  })
  it('.qx: parts register while mounted, and unregister through mount cleanup', async () => {
    const t = await app(QX)
    expect(t.q('p').textContent).toBe('a,b')
    t.q('p').click()
    expect(t.q('p').textContent).toBe('a')
    t.q('p').click()
    expect(t.q('p').textContent).toBe('a,b')
  })
  it('.tsx: the same, with the explicit API', async () => {
    const t = await app({
      'main.tsx': `import { shallow, state, inject, provide, mount, If } from '@qatjs/core'
const Ctx = Symbol('list')
function Item({ id }: { id: string }) {
  const c = inject<{ add(id: string): () => void }>(Ctx)
  mount(() => c.add(id))
  return <li>{id}</li>
}
export default function List() {
  const ids = shallow<string[]>([])
  const show = state(true)
  provide(Ctx, { add: (id: string) => (ids.set([...ids(), id]), () => ids.set(ids().filter((x) => x !== id))) })
  return <div><ul><List.Item id="a" /><If when={show()}><List.Item id="b" /></If></ul><p on:click={() => show.set(!show())}>{ids().join(',')}</p></div>
}
List.Item = Item`,
    })
    expect(t.q('p').textContent).toBe('a,b')
    t.q('p').click()
    expect(t.q('p').textContent).toBe('a')
  })
})
