// @vitest-environment happy-dom
// Executes compiled .qx: the whole-pipeline check that macros, JSX and blocks behave.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { app } from './harness'

afterEach(() => {
  document.body.innerHTML = ''
})

describe('run: basics', () => {
  it('renders static markup', async () => {
    const t = await app(`export default function A() { return <p class="x">hi <b>there</b></p> }`)
    expect(t.html()).toBe('<p class="x">hi <b>there</b></p>')
  })
  it('an attribute named as a member of Object is an attribute (D367: `constructor` was read as React’s name, and compiling threw)', async () => {
    const t = await app(`export default function A() { return <div constructor="card" toString="x" /> }`)
    expect(t.html()).toBe('<div constructor="card" tostring="x"></div>')
  })
  it('state, events and text', async () => {
    const t = await app(`export default function C() {
      let n = state(0)
      return <button on:click={() => n++}>clicked {n} times</button>
    }`)
    expect(t.text()).toBe('clicked 0 times')
    t.q('button').click()
    t.q('button').click()
    expect(t.text()).toBe('clicked 2 times')
  })
  it('derived and class: directives', async () => {
    const t = await app(`export default function C() {
      let n = state(1)
      let big = derived(n > 2)
      return <p class:big={big} on:click={() => (n += 2)}>{n}</p>
    }`)
    expect(t.q('p').className).toBe('')
    t.q('p').click()
    expect(t.q('p').className).toBe('big')
    expect(t.text()).toBe('3')
  })
  it('props, destructuring and defaults stay reactive', async () => {
    const t = await app({
      'main.qx': `import Card from './card.qx'
        export default function A() {
          let name = state('Ada')
          return <div><Card name={name} /><button on:click={() => (name = 'Grace')}>x</button></div>
        }`,
      'card.qx': `export default function Card({ name, greeting = 'Hello' }) { return <h1>{greeting}, {name}!</h1> }`,
    })
    expect(t.q('h1').textContent).toBe('Hello, Ada!')
    t.q('button').click()
    expect(t.q('h1').textContent).toBe('Hello, Grace!')
  })
  it('multiple root elements', async () => {
    const t = await app(`export default function A() {
      return (
        <h1>a</h1>
        <p>b</p>
      )
    }`)
    expect(t.html()).toBe('<h1>a</h1><p>b</p>')
  })
  it('scoped style is registered and elements carry the scope attribute', async () => {
    const t = await app(`export default function A() { return <p class="t">x</p> }
<style>.t { color: red }</style>`)
    const p = t.host.querySelector('p')!
    const attr = [...p.attributes].find((a) => a.name.startsWith('q-'))!.name
    const sheet = document.adoptedStyleSheets.at(-1)!
    expect([...sheet.cssRules].map((r) => r.cssText).join()).toContain(`.t[${attr}]`)
  })
})

describe('run: blocks', () => {
  it('if / else if / else', async () => {
    const t = await app(`export default function A() {
      let n = state(0)
      return <div on:click={() => n++}>{if (n === 0)}zero{else if (n === 1)}<b>one</b>{else}many{/if}</div>
    }`)
    expect(t.html()).toBe('<div>zero</div>')
    t.q('div').click()
    expect(t.html()).toBe('<div><b>one</b></div>')
    t.q('div').click()
    expect(t.html()).toBe('<div>many</div>')
  })
  it('for over deep state, keyed, with entries()', async () => {
    const t = await app(`export default function A() {
      let todos = state([{ id: 1, text: 'milk' }, { id: 2, text: 'eggs' }])
      return (
        <ul on:click={() => todos.push({ id: 3, text: 'tea' })}>
          {for (const [i, todo] of entries(todos))}
            <li key={todo.id}>{i + 1}. {todo.text}</li>
          {/for}
        </ul>
      )
    }`)
    expect(t.all('li').map((l) => l.textContent)).toEqual(['1. milk', '2. eggs'])
    t.q('ul').click()
    expect(t.all('li').map((l) => l.textContent)).toEqual(['1. milk', '2. eggs', '3. tea'])
  })
  it('switch / case / default', async () => {
    const t = await app(`export default function A() {
      let k = state('a')
      return <p on:click={() => (k = k === 'a' ? 'b' : 'z')}>{switch (k)}{case 'a'}A{case 'b'}B{default}?{/switch}</p>
    }`)
    expect(t.text()).toBe('A')
    t.q('p').click()
    expect(t.text()).toBe('B')
    t.q('p').click()
    expect(t.text()).toBe('?')
  })
  it('try / catch (err, retry)', async () => {
    const t = await app(`function Boom() { throw new Error('nope') }
      export default function A() {
        return <div>{try}<Boom />{catch (err, retry)}<p>failed: {err.message}</p>{/try}</div>
      }`)
    expect(t.text()).toBe('failed: nope')
  })
  it('nested blocks', async () => {
    const t = await app(`export default function A() {
      let rows = state([{ n: 1, on: true }, { n: 2, on: false }])
      return <ul>{for (const r of rows)}<li>{if (r.on)}<b>{r.n}</b>{else}{r.n}{/if}</li>{/for}</ul>
    }`)
    expect(t.html()).toBe('<ul><li><b>1</b></li><li>2</li></ul>')
  })
})

describe('run: bindings', () => {
  it('bind:value on text and number inputs', async () => {
    const t = await app(`export default function A() {
      let name = state('a')
      let age = state(1)
      return <form><input bind:value={name} /><input type="number" bind:value={age} /><p>{name}-{age + 1}</p></form>
    }`)
    const [a, b] = t.all('input') as HTMLInputElement[]
    expect(a.value).toBe('a')
    a.value = 'zed'
    a.dispatchEvent(new Event('input', { bubbles: true }))
    b.value = '41'
    b.dispatchEvent(new Event('input', { bubbles: true }))
    expect(t.q('p').textContent).toBe('zed-42')
  })
  it('bind:value and on:input on one element: both run (one delegated slot per event)', async () => {
    const t = await app(`export default function A() {
      let c = state('')
      let ok = state(false)
      let n = state(0)
      return <form><input bind:value={c} on:input={() => n++} /><input type="checkbox" bind:checked={ok} on:change|stop={() => n++} /><p>{c}/{ok ? 'y' : 'n'}/{n}</p></form>
    }`)
    const [a, b] = t.all('input') as HTMLInputElement[]
    a.value = 'hi'
    a.dispatchEvent(new Event('input', { bubbles: true }))
    expect(t.q('p').textContent).toBe('hi/n/1')
    b.checked = true
    b.dispatchEvent(new Event('change', { bubbles: true }))
    expect(t.q('p').textContent).toBe('hi/y/2')
  })
  it('bind:checked and bind:group', async () => {
    const t = await app(`export default function A() {
      let ok = state(false)
      let pick = state('x')
      let tags = state(['a'])
      return <form>
        <input type="checkbox" bind:checked={ok} />
        <input type="radio" value="x" bind:group={pick} /><input type="radio" value="y" bind:group={pick} />
        <input type="checkbox" value="a" bind:group={tags} /><input type="checkbox" value="b" bind:group={tags} />
        <p>{ok ? 'yes' : 'no'} {pick} {tags.join(',')}</p>
      </form>
    }`)
    const inputs = t.all('input') as HTMLInputElement[]
    const change = (el: HTMLInputElement, checked: boolean) => {
      el.checked = checked
      el.dispatchEvent(new Event('change', { bubbles: true }))
    }
    expect(inputs[1].checked).toBe(true)
    change(inputs[0], true)
    change(inputs[2], true)
    change(inputs[4], true)
    expect(t.q('p').textContent).toBe('yes y a,b')
    change(inputs[3], false)
    expect(t.q('p').textContent).toBe('yes y b')
  })
  it('ref, mount and modifiers', async () => {
    const t = await app(`export default function A() {
      let el
      let seen = state('')
      mount(() => (seen = el.tagName))
      return <form ref={el} on:submit|prevent={() => (seen = 'sent')}><button>go</button>{seen}</form>
    }`)
    expect(t.text()).toBe('goFORM')
    const e = new Event('submit', { bubbles: true, cancelable: true })
    t.q('form').dispatchEvent(e)
    expect(e.defaultPrevented).toBe(true)
    expect(t.text()).toBe('gosent')
  })
})

describe('run: component protocol', () => {
  it('emits / on: / bind: on components', async () => {
    const t = await app({
      'main.qx': `import Toggle from './toggle.qx'
        export default function A() {
          let on = state(false)
          let log = state('')
          return <div><Toggle bind:value={on} on:flip={(v) => (log = log + (v ? '+' : '-'))} /><p>{on ? 'on' : 'off'} {log}</p></div>
        }`,
      'toggle.qx': `export default function Toggle({ value }) {
          let emit = emits<{ 'update:value': boolean; flip: boolean }>()
          return <button on:click={() => { const next = !value; emit('update:value', next); emit('flip', next) }}>t</button>
        }`,
    })
    expect(t.q('p').textContent).toBe('off ')
    t.q('button').click()
    expect(t.q('p').textContent).toBe('on +')
    t.q('button').click()
    expect(t.q('p').textContent).toBe('off +-')
  })
  it('children, slots and render props', async () => {
    const t = await app({
      'main.qx': `import Card from './card.qx'
        import List from './list.qx'
        export default function A() {
          return <div>
            <Card><h2 slot="title">T</h2><p>body</p></Card>
            <List items={[1, 2]}>{(x) => <i>{x * 10}</i>}</List>
          </div>
        }`,
      'card.qx': `export default function Card({ children, slots }) { return <section><header>{slots.title}</header>{children}</section> }`,
      'list.qx': `export default function List({ items, children }) { return <ul>{for (const x of items)}<li>{children(x)}</li>{/for}</ul> }`,
    })
    expect(t.html()).toBe('<div><section><header><h2>T</h2></header><p>body</p></section><ul><li><i>10</i></li><li><i>20</i></li></ul></div>')
  })
  it('expose and ref on components', async () => {
    const t = await app({
      'main.qx': `import Counter from './counter.qx'
        export default function A() {
          let c
          return <div><Counter ref={c} /><button on:click={() => c.inc()}>+</button></div>
        }`,
      'counter.qx': `export default function Counter() {
          let n = state(0)
          expose({ inc: () => n++ })
          return <b>{n}</b>
        }`,
    })
    t.q('button').click()
    t.q('button').click()
    expect(t.q('b').textContent).toBe('2')
  })
  it('spread and ...rest props', async () => {
    const t = await app({
      'main.qx': `import Btn from './btn.qx'
        export default function A() {
          let label = state('a')
          const extra = { title: 'tip' }
          return <div><Btn {...extra} label={label} kind="x" /><i on:click={() => (label = 'b')}>i</i></div>
        }`,
      'btn.qx': `export default function Btn({ label, ...rest }) { return <button title={rest.title}>{label} {Object.keys(rest).sort().join()}</button> }`,
    })
    expect(t.q('button').textContent).toBe('a kind,title')
    expect(t.q('button').title).toBe('tip')
    t.q('i').click()
    expect(t.q('button').textContent).toBe('b kind,title')
  })
  it('provide / inject', async () => {
    const t = await app({
      'main.qx': `import Child from './child.qx'
        export const Theme = Symbol('theme')
        export default function A() { provide(Theme, 'dark'); return <div><Child /></div> }`,
      'child.qx': `import { Theme } from './main.qx'
        export default function Child() { const theme = inject(Theme); return <p>{theme}</p> }`,
    })
    expect(t.text()).toBe('dark')
  })
})

describe('run: effects and lifecycle macros', () => {
  it('effect, watch, unmount', async () => {
    const log: string[] = []
    ;(globalThis as any).__log = log
    const t = await app(`export default function A() {
      let n = state(0)
      effect(() => { __log.push('effect ' + n) })
      watch(n, (now, before) => __log.push('watch ' + before + '>' + now))
      unmount(() => __log.push('bye'))
      return <button on:click={() => n++}>+</button>
    }`)
    t.q('button').click()
    t.dispose()
    // the watch is linked during setup, the effect after mount: on a change the watch runs first
    expect(log).toEqual(['effect 0', 'watch 0>1', 'effect 1', 'bye'])
  })
  it('load with the stub', async () => {
    let resolve!: (v: unknown) => void
    ;(globalThis as any).__user = new Promise((r) => (resolve = r))
    const t = await app(`export default function A() {
      let user = load(() => __user)
      return <p>{if (user.loading)}…{else}{user.data.name}{/if}</p>
    }`)
    expect(t.text()).toBe('…')
    resolve({ name: 'Ada' })
    await vi.waitFor(() => expect(t.text()).toBe('Ada'))
  })
})

describe('run: load() with the real @qatjs/load refetches when a signal its function reads changes', () => {
  const g = globalThis as any
  /** a fake API: each call is recorded with its AbortSignal and resolved by hand */
  const api = () => {
    const calls: { arg: unknown; signal: AbortSignal; resolve: (v: unknown) => void }[] = []
    g.__api = (arg: unknown, signal: AbortSignal) => new Promise((resolve) => calls.push({ arg, signal, resolve }))
    return calls
  }
  const settle = () => new Promise((r) => setTimeout(r, 10))
  // (changes come from code, not clicks: two runtime copies in one document would both delegate a click)
  it('load(() => api.user(id)): a change of the prop id refetches exactly once and aborts the previous request', async () => {
    const calls = api()
    const t = await app(
      {
        'main.qx': `import User from './user.qx'
          export default function A() { let id = state(1); globalThis.__next = () => id++; return <div><User id={id} /></div> }`,
        'user.qx': `export default function User({ id }) {
          let user = load(({ signal }) => __api(id, signal))
          return <p>{if (user.loading)}…{else}{user.data}{/if}</p>
        }`,
      },
      {},
      undefined,
      'packages',
    )
    expect(calls.map((c) => c.arg)).toEqual([1])
    g.__next()
    await settle()
    expect(calls.map((c) => c.arg)).toEqual([1, 2]) // exactly one refetch
    expect(calls.map((c) => c.signal.aborted)).toEqual([true, false]) // the superseded request is aborted
    calls[0].resolve('user 1') // a late answer to the aborted request is ignored
    calls[1].resolve('user 2')
    await vi.waitFor(() => expect(t.text()).toBe('user 2'))
    t.dispose()
  })
  it('const page = query(…): the signal is read as its value, and a write refetches once', async () => {
    const calls = api()
    const { signal } = await import('@qatjs/core')
    const page = signal(1)
    g.__query = () => page
    const t = await app(
      `export default function Products() {
        const page = __query('page', 1)
        let r = load(({ signal }) => __api(\`/api/products?page=\${page}\`, signal))
        return <p>{r.data}</p>
      }`,
      {},
      undefined,
      'packages',
    )
    expect(calls.map((c) => c.arg)).toEqual(['/api/products?page=1'])
    page.set(2)
    await settle()
    expect(calls.map((c) => c.arg)).toEqual(['/api/products?page=1', '/api/products?page=2'])
    expect(calls.map((c) => c.signal.aborted)).toEqual([true, false])
    calls[1].resolve('two')
    await vi.waitFor(() => expect(t.text()).toBe('two'))
    t.dispose()
  })
  it('an imported signal: a write refetches once; unmount aborts the request in flight', async () => {
    const calls = api()
    const t = await app(
      {
        'main.qx': `import { id } from './store.js'
          export default function A() {
            let r = load(({ signal }) => __api(id, signal))
            globalThis.__next = () => id.set(id() + 1)
            return <p>{r.data}</p>
          }`,
        'store.js': `import { signal } from '@qatjs/core'\nexport const id = signal(1)\n`,
      },
      {},
      undefined,
      'packages',
    )
    g.__next()
    await settle()
    expect(calls.map((c) => [c.arg, c.signal.aborted])).toEqual([
      [1, true],
      [2, false],
    ])
    t.dispose()
    expect(calls[1].signal.aborted).toBe(true)
  })
  it("docs/load.md, key: ['reviews', id]: a change of the prop re-keys, and an equal key elsewhere shares the request (D161)", async () => {
    const calls = api()
    const t = await app(
      {
        'main.qx': `import ReviewCount from './review-count.qx'
          export default function A() { let id = state(1); globalThis.__next = () => id++; return <div><ReviewCount id={id} /><ReviewCount id={id} /></div> }`,
        'review-count.qx': `export default function ReviewCount({ id }) {
          let reviews = load(({ signal }) => __api('/api/products/' + id + '/reviews', signal), { key: ['reviews-doc', id] })
          return <span>{reviews.data?.length ?? 0} reviews </span>
        }`,
      },
      {},
      undefined,
      'packages',
    )
    expect(calls.map((c) => c.arg)).toEqual(['/api/products/1/reviews']) // two components, one request
    calls[0].resolve(['a'])
    await vi.waitFor(() => expect(t.text()).toBe('1 reviews 1 reviews '))
    g.__next()
    await settle()
    expect(calls.map((c) => c.arg)).toEqual(['/api/products/1/reviews', '/api/products/2/reviews']) // one refetch for both
    expect(t.text()).toBe('0 reviews 0 reviews ') // the new key's entry, not product 1's reviews
    calls[1].resolve(['a', 'b'])
    await vi.waitFor(() => expect(t.text()).toBe('2 reviews 2 reviews '))
    t.dispose()
  })
})
