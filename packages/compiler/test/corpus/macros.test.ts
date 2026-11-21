// @vitest-environment happy-dom
// Corpus: every macro × { basic, closure, destructuring, nested, error } (main spec §4.7).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { app, codes, load, qx } from '../harness'

const g = globalThis as any
afterEach(() => {
  document.body.innerHTML = ''
})

describe('state', () => {
  it('basic: reads, writes, compound and update operators', async () => {
    const t = await app(`export default function A() {
      let n = state(1)
      return <p on:click={() => { n += 2; n *= 10; n-- }}>{n}</p>
    }`)
    t.q('p').click()
    expect(t.text()).toBe('29')
  })
  it('an assignment used as a value is the state after the write: a chain, a condition, an argument, compound and logical', async () => {
    g.__seen = []
    const t = await app(`export default function A() {
      let a = state(1)
      let b = state(2)
      let o = state({ n: 1 })
      let c = state(null)
      const run = () => {
        a = b = 7
        __seen.push(a, b)
        if ((a = a - 1) > 0) __seen.push('positive')
        __seen.push((a += 2), (c ??= 5), (c ||= 9), (c &&= 3))
        o.n = b = 4
        __seen.push(o.n, b)
        for (a = 0; a < 2; a++) {}
        __seen.push(a, (void (a = 9), a))
        // (statements: an operand's value is used where its expression's is)
        a > 0 && (b = 1)
        a > 0 ? (b = b + 1) : (b = 0)
        __seen.push(b, a > 100 || (b = 6), a > 0 ? (b = 8) : 0)
        // (and what a function hands back)
        const give = () => (b = 11)
        const back = () => { return (b = 12) }
        __seen.push(give(), back())
      }
      return <button on:click={run}>{a}/{b}/{o.n}/{c}</button>
    }`)
    t.q('button').click()
    expect(g.__seen).toEqual([7, 7, 'positive', 8, 5, 5, 3, 4, 4, 2, 9, 2, 6, 8, 11, 12])
    expect(t.text()).toBe('9/12/4/3')
  })
  it('an effect that uses the value of what it assigns does not come to depend on it', async () => {
    g.__runs = 0
    const t = await app(`export default function A() {
      let src = state(1)
      let copy = state([])
      effect(() => { __runs++; const kept = (copy = [src]); void kept })
      return <button on:click={() => src++}>{copy.length}</button>
    }`)
    expect(g.__runs).toBe(1)
    t.q('button').click()
    expect(g.__runs).toBe(2)
  })
  it('bind: to a plain variable that holds a signal writes the signal; one that holds a value is assigned', async () => {
    g.__made = null
    g.__plain = null
    const t = await app(`import { signal } from '@qatjs/core'
    export default function A() {
      let q = signal('a')
      let plain = 'x'
      __made = q
      __plain = () => plain
      return <p><input id="q" bind:value={q} /><input id="plain" bind:value={plain} /><b>{q}</b></p>
    }`)
    const type = (id: string, v: string) => {
      const el = t.q('#' + id) as HTMLInputElement
      el.value = v
      el.dispatchEvent(new Event('input', { bubbles: true }))
    }
    expect((t.q('#q') as HTMLInputElement).value).toBe('a')
    type('q', 'hello')
    expect([g.__made(), t.q('b').textContent]).toEqual(['hello', 'hello'])
    g.__made.set('back')
    expect((t.q('#q') as HTMLInputElement).value).toBe('back')
    type('plain', 'y')
    expect(g.__plain()).toBe('y')
  })
  it('derived of an object literal is that object: one property or several, typed or not (it was a block: no value, or no program)', async () => {
    g.__seen = []
    const t = await app(`export default function A() {
      let a = state(1)
      let one = derived({ n: a })
      let two = derived<{ n: number; twice: number }>({ n: a, twice: a * 2 })
      watch({ n: a }, (now) => __seen.push(now.n))
      return <p on:click={() => a++}>{one.n}/{two.n}/{two.twice}</p>
    }`)
    expect(t.text()).toBe('1/1/2')
    t.q('p').click()
    expect(t.text()).toBe('2/2/4')
    expect(g.__seen).toEqual([2])
  })
  it('closure: a captured state is read live when the closure runs', async () => {
    g.__read = null
    const t = await app(`export default function A() {
      let n = state(0)
      __read = () => n
      return <p on:click={() => n++}>{n}</p>
    }`)
    t.q('p').click()
    t.q('p').click()
    expect(g.__read()).toBe(2)
  })
  it('destructuring: state initialized from a destructured prop is a copy', async () => {
    const t = await app(`export default function A({ start = 5 }) {
      let n = state(start)
      return <p on:click={() => n++}>{n}/{start}</p>
    }`, { start: 1 })
    t.q('p').click()
    expect(t.text()).toBe('2/1')
  })
  it('nested: deep state edited in place inside blocks', async () => {
    const t = await app(`export default function A() {
      let todos = state([{ t: 'a', done: false }])
      return <ul>{for (const x of todos)}<li on:click={() => (x.done = !x.done)}>{if (x.done)}✓{/if}{x.t}</li>{/for}</ul>
    }`)
    t.q('li').click()
    expect(t.text()).toBe('✓a')
  })
  it('error: state in a nested function, destructured state', () => {
    expect(codes(`export default function A() { const f = () => { let x = state(0) }; return <p/> }`)).toContain('QX-MACRO-PLACEMENT')
    expect(codes(`export default function A() { let [a] = state([1]); return <p/> }`)).toContain('QX-MACRO-DECL')
    expect(codes(`foo(state(1))`)).toContain('QX-MACRO-DECL')
  })
})

describe('state(null) is deep-capable (D13 revised)', () => {
  it('assigning an object to state(null), then mutating a field, updates the UI', async () => {
    const t = await app(`export default function A() {
      let user = state(null)
      return <div>
        <button on:click={() => (user = { name: 'Ada', tags: [] })}>load</button>
        <i on:click={() => { user.name = 'Grace'; user.tags.push('x') }}>edit</i>
        <p>{user ? user.name + ' ' + user.tags.length : 'none'}</p>
      </div>
    }`)
    expect(t.q('p').textContent).toBe('none')
    t.q('button').click()
    expect(t.q('p').textContent).toBe('Ada 0')
    t.q('i').click()
    expect(t.q('p').textContent).toBe('Grace 1')
  })
  it('state() and state(undefined) behave the same', async () => {
    const t = await app(`export default function A() {
      let a = state()
      let b = state(undefined)
      return <p on:click={() => { if (!a) { a = { n: 1 }; b = { n: 1 } } else { a.n++; b.n++ } }}>{a?.n}-{b?.n}</p>
    }`)
    t.q('p').click()
    t.q('p').click()
    expect(t.q('p').textContent).toBe('2-2')
  })
  it('a Map assigned to state(null) is deep and imports @qatjs/core/deep/collections', async () => {
    const src = `export default function A() {
      let m = state(null)
      return <p on:click={() => (m ? m.set('k', (m.get('k') ?? 0) + 1) : (m = new Map()))}>{m ? m.get('k') ?? 0 : '-'}</p>
    }`
    expect(qx(src).code).toContain("import '@qatjs/core/deep/collections'")
    const t = await app(src)
    t.q('p').click()
    t.q('p').click()
    expect(t.text()).toBe('1')
  })
  it('compiles to a plain signal with deep() on writes', () => {
    const out = qx(`export default function A() { let u = state(null); return <p on:click={() => (u = { a: 1 })}>{u?.a}</p> }`).code
    expect(out).toContain('const u = signal(null)')
    expect(out).toContain('u.set(deep({ a: 1 }))')
    expect(out).toContain("import { deep } from '@qatjs/core/deep'")
  })
  it('a primitive-only type argument is a plain signal: state<number | null>(null)', () => {
    for (const t of ['number | null', "'a' | 'b' | undefined", 'string', '(boolean | null)'])
      expect(qx(`export default function A() { let v = state<${t}>(null); return <p on:click={() => (v = null)}>{String(v)}</p> }`).code).not.toContain('deep')
    const obj = qx(`type U = { a: number }\nexport default function A() { let u = state<U | null>(null); return <p on:click={() => (u = { a: 1 })}>{u?.a}</p> }`).code
    expect(obj).toContain('u.set(deep({ a: 1 }))')
  })
  it('primitive initializers stay plain; shallow() opts out', () => {
    expect(qx(`export default function A() { let n = state(0); return <p on:click={() => (n = 1)}>{n}</p> }`).code).not.toContain('deep')
    expect(qx(`export default function A() { let u = shallow(null); return <p on:click={() => (u = { a: 1 })}>{u?.a}</p> }`).code).not.toContain('deep')
  })
})

describe('derived', () => {
  it('basic: recomputes from state', async () => {
    const t = await app(`export default function A() {
      let n = state(2)
      let sq = derived(n * n)
      return <p on:click={() => n++}>{sq}</p>
    }`)
    t.q('p').click()
    expect(t.text()).toBe('9')
  })
  it('closure: a derived read in a handler is current', async () => {
    g.__seen = []
    const t = await app(`export default function A() {
      let n = state(1)
      let twice = derived(n * 2)
      return <p on:click={() => { n++; __seen.push(twice) }}>x</p>
    }`)
    t.q('p').click()
    expect(g.__seen).toEqual([4])
  })
  it('destructuring: derived from destructured props follows them', async () => {
    const t = await app({
      'main.qx': `import B from './b.qx'
        export default function A() { let w = state(2); return <div on:click={() => (w = 3)}><B w={w} h={4} /></div> }`,
      'b.qx': `export default function B({ w, h }) { let area = derived(w * h); return <p>{area}</p> }`,
    })
    t.q('div').click()
    expect(t.text()).toBe('12')
  })
  it('nested: derived of derived used in a block', async () => {
    const t = await app(`export default function A() {
      let n = state(1)
      let d1 = derived(n + 1)
      let d2 = derived(d1 * 10)
      return <p on:click={() => n++}>{if (d2 > 25)}big {d2}{else}small{/if}</p>
    }`)
    expect(t.text()).toBe('small')
    t.q('p').click()
    expect(t.text()).toBe('big 30')
  })
  it('error: assigning to a derived, side effects in a derived', () => {
    expect(codes(`export default function A() { let n = state(1); let d = derived(n); d = 2; return <p/> }`)).toContain('QX-DERIVED-ASSIGN')
    expect(codes(`export default function A() { let n = state(1); let d = derived(n++); return <p/> }`)).toContain('QX-DERIVED-IMPURE')
    expect(codes(`export default function A() { let d = derived(fetch('/x')); return <p/> }`)).toContain('QX-DERIVED-IMPURE')
    expect(codes(`export default function A() { let d = derived(console.log(1)); return <p/> }`)).toContain('QX-DERIVED-IMPURE')
  })
  it('a write to what the derived itself declares is no side effect (a local, an object made there); to anything else it is (B2: Angular computed bodies)', () => {
    const ok = (body: string) => expect(codes(`export default function A() { let list = state([3, 1]); let d = derived((() => { ${body} })()); return <p>{d}</p> }`)).not.toContain('QX-DERIVED-IMPURE')
    const bad = (body: string) => expect(codes(`export default function A() { let list = state([3, 1]); let o = { n: 0 }; let d = derived((() => { ${body} })()); return <p>{d}</p> }`)).toContain('QX-DERIVED-IMPURE')
    ok('let data = list; if (data.length) data = data.filter((x) => x > 1); return data')
    ok('const s = { n: 0 }; for (const x of list) s.n += x; return s.n')
    ok('let i = 0; i++; return i')
    ok('const p = Object.assign({}, { page: 1 }); p.page += 1; return p.page')
    bad('o.n = 1; return o.n')
    bad('const a = o; a.n = 2; return a.n') // (an alias of an object from outside)
    bad('list = []; return 1')
  })
})

describe('load', () => {
  it('basic: loading then data', async () => {
    let resolve!: (v: unknown) => void
    g.__p = new Promise((r) => (resolve = r))
    const t = await app(`export default function A() {
      let r = load(() => __p)
      return <p>{if (r.loading)}…{else}{r.data}{/if}</p>
    }`)
    expect(t.text()).toBe('…')
    resolve('done')
    await vi.waitFor(() => expect(t.text()).toBe('done'))
  })
  it('closure: reload() from a handler', async () => {
    g.__calls = 0
    const t = await app(`export default function A() {
      let r = load(() => Promise.resolve(++__calls))
      return <button on:click={() => r.reload()}>{r.data}</button>
    }`)
    await vi.waitFor(() => expect(t.text()).toBe('1'))
    t.q('button').click()
    await vi.waitFor(() => expect(t.text()).toBe('2'))
  })
  it('destructuring: load uses a destructured prop', async () => {
    const t = await app(`export default function A({ id }) {
      let user = load(() => Promise.resolve({ name: 'user ' + id }))
      return <p>{user.data?.name}</p>
    }`, { id: 7 })
    await vi.waitFor(() => expect(t.text()).toBe('user 7'))
  })
  it('nested: error field in a block', async () => {
    const t = await app(`export default function A() {
      let r = load(() => Promise.reject(new Error('x')))
      return <p>{if (r.error)}failed: {r.error.message}{/if}</p>
    }`)
    await vi.waitFor(() => expect(t.text()).toBe('failed: x'))
  })
  it('error: load must initialize a variable; compiles to createLoad from @qatjs/load', () => {
    expect(codes(`export default function A() { load(() => 1); return <p/> }`)).toContain('QX-MACRO-DECL')
    expect(qx(`export default function A() { let r = load(() => 1); return <p>{r.data}</p> }`).code).toContain("import { createLoad } from '@qatjs/load'")
  })
})

describe('a load by another name: query() and pages() read as load does (11b, D298)', () => {
  const out = (src: string, filename?: string) => qx(src, filename ? { filename } : {}).code
  it('basic: query()’s loading, data, error are read as calls — in markup, setup and handlers', () => {
    const code = out(`import { query } from '@qatjs/tanstack-query'
export default function A() {
  const q = query(() => fetch('/x'), { key: ['x'] })
  const n = () => q.data?.length
  return <p title={q.error ? 'e' : ''} on:click={() => console.log(q.data)}>{q.loading ? '…' : n()}</p>
}`)
    expect(code).toContain('q.data()?.length')
    expect(code).toContain('q.error() ?')
    expect(code).toContain('console.log(q.data())')
    expect(code).toContain('q.loading() ?')
    // (the call is the import's, as written: no createLoad)
    expect(code).toContain("query(() => fetch('/x'), { key: ['x'] })")
    expect(code).not.toContain('createLoad')
  })
  it('pages(): loading, data, error as calls; items (a deep store), next() and hasNext() as written', () => {
    const code = out(`import { pages } from '@qatjs/load/pages'
export default function A() {
  let list = pages(['o'], (c) => fetch('/o?c=' + c))
  return <ul on:click={() => list.next()}>{list.loading ? '…' : list.items.length}{list.hasNext() ? '+' : ''}</ul>
}`)
    expect(code).toContain('list.loading() ?')
    expect(code).toContain('list.items.length')
    expect(code).toContain('list.next()')
    expect(code).toContain('list.hasNext()')
  })
  it('closure and already called: `q.data()` stays one call (a load’s too)', () => {
    expect(out(`import { query } from '@qatjs/tanstack-query'
export default function A() { const q = query(() => 1, { key: 'k' }); return <p>{q.data()}</p> }`)).not.toContain('q.data()()')
    expect(out(`export default function A() { let r = load(() => 1); return <p>{r.data()}</p> }`)).not.toContain('r.data()()')
  })
  it('nested: a query in a block and a list reads as calls', () => {
    const code = out(`import { query } from '@qatjs/tanstack-query'
export default function A() {
  const q = query(() => [1], { key: 'k' })
  return <div>{if (q.loading)}<i>…</i>{else}{for (const x of q.data ?? [])}<b>{x}</b>{/for}{/if}</div>
}`)
    expect(code).toContain('q.loading()')
    expect(code).toContain('q.data() ?? []')
  })
  it('not another module’s query, and not in .tsx (explicit calls there)', () => {
    expect(out(`import { query } from './my-query'
export default function A() { const q = query(); return <p>{q.data}</p> }`)).not.toContain('q.data()')
    expect(out(`export default function A() { const query = (x: any) => x; const q = query({ data: 1 }); return <p>{q.data}</p> }`)).not.toContain('q.data()')
    expect(out(`import { query } from '@qatjs/tanstack-query'
export default function A() { const q = query(() => 1, { key: 'k' }); return <p>{q.data()}</p> }`, 'a.tsx')).toMatch(/q\.data\(\)(?!\()/)
  })
})

describe('an imported store field in an object or array given to a call at setup is its value (Phase 12 A, D307)', () => {
  const out = (src: string) => qx(src).code
  it('basic: { initial: { email: draft.email } } passes the value; a direct argument at setup as written; a closure beside the JSX reads the value, as one inside it does (D329)', () => {
    const code = out(`import { draft } from './d.js'
export default function A() {
  const f = form({ email: { type: 'email' } }, { initial: { email: draft.email, tags: [draft.zip] } })
  go(draft.email)
  const later = () => draft.email
  return <p>{f.values.email}</p>
}`)
    expect(code).toContain('initial: { email: u(draft).email, tags: [u(draft).zip] }')
    expect(code).toContain('go(draft.email)')
    expect(code).toContain('const later = () => u(draft).email')
  })
  it('a write through an imported store goes to its value wherever it is written: in a handler beside the JSX as in it (D328)', () => {
    const code = out(`import { cart } from './d.js'
export default function A() {
  const open = () => { cart.open = true; cart.n++; cart.a.b += 1 }
  const read = () => cart.open
  return <p on:click={() => (cart.open = false)}>{cart.open}</p>
}`)
    expect(code).toContain('const open = () => { u(cart).open = true; u(cart).n++; u(cart).a.b += 1 }')
    expect(code).toContain('const read = () => u(cart).open')
    expect(code).toContain('u(cart).open = false')
    // (and through a constant a call gave: a store injected; an object made in place is written as it is)
    const injected = out(`export default function A() {
  const { cart } = useStores()
  const plain = { n: 0 }
  const open = () => { cart.open = true; plain.n = 1 }
  return <p on:click={open}>x</p>
}`)
    expect(injected).toContain('const open = () => { u(cart).open = true; plain.n = 1 }')
    // (D329) a read there is the value too; a signal's own methods and a plain `let` stay as written
    const reads = out(`import { count } from './c.js'
export default function A() {
  const { cart } = useStores()
  const q = query('q', '')
  let timer = 0
  const go = () => { use(cart.lines, q, count, timer); q.set('x'); count.set(1); use(ref(q)); timer = 1 }
  return <p on:click={go}>x</p>
}`)
    expect(reads).toContain("const go = () => { use(u(cart).lines, u(q), u(count), timer); q.set('x'); count.set(1); use(q); timer = 1 }")
  })
  it('runs: what the call receives is the value, not the signal', async () => {
    const m = await load({
      'main.qx': `import { draft } from './d.js'
import { kinds } from './k.js'
export default function A() {
  const got = kinds({ initial: { email: draft.email }, tags: [draft.email] })
  return <p>{got}</p>
}`,
      // (a store as @qatjs/store makes one: a function of its view, marked SIG, its fields signals)
      'd.js': "import { SIG, signal } from '@qatjs/core'\nexport const draft = Object.assign(() => ({ email: 'ann@x.az' }), { email: signal('ann@x.az'), [SIG]: true })\n",
      'k.js': 'export const kinds = (o) => `${typeof o.initial.email} ${typeof o.tags[0]}`\n',
    })
    const host = document.createElement('div')
    document.body.append(host)
    const { render, component } = await import('../../../qat/src/index')
    render(() => component(m.default, {}), host)
    expect(host.textContent).toBe('string string')
  })
})

describe('load: signals in the function read as values (B1, as in derived/effect)', () => {
  const STORE = `import { signal } from '@qatjs/core'\nexport const page = signal(3)\n`
  it('local state reads as x()', async () => {
    const src = `export default function A() {
      let n = state(2)
      let r = load(() => Promise.resolve('n=' + n))
      return <p>{r.data}</p>
    }`
    expect(qx(src).code).toContain(`createLoad(() => Promise.resolve('n=' + n()))`)
    const t = await app(src)
    await vi.waitFor(() => expect(t.text()).toBe('n=2'))
  })
  it('an imported signal reads through u()', async () => {
    const main = `import { page } from './store.js'
      export default function A() {
        let r = load(() => Promise.resolve(\`/api/products?page=\${page}\`))
        return <p>{r.data}</p>
      }`
    expect(qx(main).code).toContain('createLoad(() => Promise.resolve(`/api/products?page=${u(page)}`))')
    const t = await app({ 'main.qx': main, 'store.js': STORE })
    await vi.waitFor(() => expect(t.text()).toBe('/api/products?page=3'))
  })
  it('a local const holding a signal (const page = query(…)) reads through u()', async () => {
    const { signal } = await import('../../../qat/src/index')
    g.__query = () => signal(4)
    const src = `export default function A() {
      const page = __query('page', 1)
      let r = load(() => Promise.resolve('page ' + page))
      return <p>{r.data}</p>
    }`
    expect(qx(src).code).toContain(`Promise.resolve('page ' + u(page))`)
    const t = await app(src)
    await vi.waitFor(() => expect(t.text()).toBe('page 4'))
  })
  it('destructured props read through the props object, with defaults', async () => {
    const src = `export default function A({ id, opts: { size = 10 } }) {
      let r = load(() => Promise.resolve(id + '/' + size))
      return <p>{r.data}</p>
    }`
    expect(qx(src).code).toContain(`Promise.resolve(props.id + '/' + (props.opts.size !== undefined ? props.opts.size : 10))`)
    const t = await app(src, { id: 7, opts: {} })
    await vi.waitFor(() => expect(t.text()).toBe('7/10'))
  })
  it('nested arrows inside the function: outer signals unwrap, their own parameters stay plain', async () => {
    const main = `import { page } from './store.js'
      export default function A() {
        let n = state(10)
        let r = load(async ({ signal }) => {
          const xs = await Promise.resolve([1, 2])
          return xs.map((x) => x * page + n).join(',') + (signal.aborted ? '!' : '')
        })
        return <p>{r.data}</p>
      }`
    const out = qx(main).code
    expect(out).toContain('xs.map((x) => x * u(page) + n()).join(\',\') + (signal.aborted')
    expect(out).not.toMatch(/u\((x|xs|signal)\)/)
    const t = await app({ 'main.qx': main, 'store.js': STORE })
    await vi.waitFor(() => expect(t.text()).toBe('13,16'))
  })
})

describe('load: the key is reactive, in an array and as a function (D161)', () => {
  const STORE = `import { signal } from '@qatjs/core'\nexport const page = signal(1)\n`
  const settle = () => new Promise((r) => setTimeout(r, 10))
  /** requests stay open until the test resolves them; the loader reads nothing reactive, so a refetch comes from the key */
  const api = () => {
    const calls: { signal: AbortSignal; resolve: (v: unknown) => void }[] = []
    g.__api = (signal: AbortSignal) => new Promise((resolve) => calls.push({ signal, resolve }))
    return calls
  }
  const LOADER = '({ signal }) => __api(signal)'
  // [case, the key's last entry as written, as compiled, files (from the key option), the change]
  const CASES: [string, string, string, (key: string) => Record<string, string>][] = [
    ['local state', 'n', 'n()', (key) => ({ 'main.qx': `export default function A() { let n = state(1); globalThis.__next = () => n++; let r = load(${LOADER}, { key: ${key} }); return <p>{r.data}</p> }` })],
    [
      'an imported signal',
      'page',
      'u(page)',
      (key) => ({
        'main.qx': `import { page } from './store.js'\nexport default function A() { globalThis.__next = () => page.set(page() + 1); let r = load(${LOADER}, { key: ${key} }); return <p>{r.data}</p> }`,
        'store.js': STORE,
      }),
    ],
    [
      'a destructured prop',
      'id',
      'props.id',
      (key) => ({
        'main.qx': `import User from './user.qx'\nexport default function A() { let id = state(1); globalThis.__next = () => id++; return <div><User id={id} /></div> }`,
        'user.qx': `export default function User({ id }) { let r = load(${LOADER}, { key: ${key} }); return <p>{r.data}</p> }`,
      }),
    ],
    [
      'a nested arrow (its parameter stays plain)',
      '[1, 2].map((x) => x * n)',
      '[1, 2].map((x) => x * n())',
      (key) => ({ 'main.qx': `export default function A() { let n = state(1); globalThis.__next = () => n++; let r = load(${LOADER}, { key: ${key} }); return <p>{r.data}</p> }` }),
    ],
  ]
  for (const [form, write] of [
    ['array key', (e: string, tag: string) => `['${tag}', ${e}]`],
    ['function key', (e: string, tag: string) => `() => ['${tag}', ${e}]`],
  ] as const)
    for (const [what, written, compiled, files] of CASES)
      it(`${form}, ${what}: compiles to a getter, and a change refetches once into the new key`, async () => {
        const tag = `${form}-${what}`
        const set = files(write(written, tag))
        const entry = Object.keys(set).find((f) => set[f].includes('load('))!
        const out = qx(set[entry], { filename: entry }).code
        // both forms compile to the same getter, read in the load's effect
        expect(out).toContain(`{ key: () => ['${tag}', ${compiled}] }`)
        expect(out).not.toContain('() => () =>')
        expect(out).not.toMatch(/u\(x\)/)
        const calls = api()
        const t = await app(set, {}, undefined, 'packages')
        expect(calls.length).toBe(1)
        g.__next()
        await settle()
        expect(calls.length).toBe(2) // exactly one refetch
        expect(calls.map((c) => c.signal.aborted)).toEqual([true, false]) // the superseded request is aborted
        calls[1].resolve('new')
        await vi.waitFor(() => expect(t.text()).toBe('new'))
        t.dispose()
      })
  it('a literal key stays as written; a function key is not wrapped again; shorthand { key } becomes a getter', () => {
    expect(qx(`export default function A() { let r = load(() => 1, { key: 'stats', stale: 5 }); return <p>{r.data}</p> }`).code).toContain(`createLoad(() => 1, { key: 'stats', stale: 5 })`)
    expect(qx(`export default function A() { let n = state(1); let r = load(() => 1, { key: () => ['a', n] }); return <p>{r.data}</p> }`).code).toContain(`createLoad(() => 1, { key: () => ['a', n()] })`)
    expect(qx(`export default function A({ id }) { let key = derived(['user', id]); let r = load(() => 1, { key }); return <p>{r.data}</p> }`).code).toContain(`createLoad(() => 1, { key: () => key() })`)
    expect(qx(`export default function A({ id }) { let r = load(() => 1, { key: { id } }); return <p>{r.data}</p> }`).code).toContain(`createLoad(() => 1, { key: () => ({ id: props.id }) })`)
  })
})

describe('arrow-wrapped sources are never silent (D162)', () => {
  const fixOf = (src: string) => qx(src).diagnostics.find((d) => d.code === 'QX-ARROW-SOURCE')?.fix?.edits[0].text
  it('watch(() => x, fn) is QX-ARROW-SOURCE, with the expression as the fix-it', () => {
    const src = `export default function A() { let x = state(1); watch(() => x, (v) => v); return <p/> }`
    expect(codes(src)).toEqual(['QX-ARROW-SOURCE'])
    expect(fixOf(src)).toBe('x')
    expect(fixOf(`export default function A() { let x = state(1); watch(() => { return x * 2 }, (v) => v); return <p/> }`)).toBe('x * 2')
    expect(fixOf(`export default function A() { let x = state(1); watch(function () { return x }, (v) => v, { debounce: 5 }); return <p/> }`)).toBe('x')
    expect(fixOf(`export default function A() { let x = state(1); watch(() => { const y = x; return y }, (v) => v); return <p/> }`)).toBe('(() => { const y = x; return y })()')
  })
  it('the fix-it compiles to the same as watch(x, fn), and that fires', async () => {
    g.__log = []
    const src = `export default function A() { let x = state(1); watch(x * 2, (now, before) => __log.push(before + '>' + now)); return <p on:click={() => x++}>x</p> }`
    expect(qx(src).code).toContain('watch(() => x() * 2, (now, before) =>')
    const t = await app(src)
    t.q('p').click()
    expect(g.__log).toEqual(['2>4'])
  })
  it('derived(() => a + b) is QX-ARROW-SOURCE: it would hold the function', () => {
    const src = `export default function A() { let a = state(1); let d = derived(() => a + 1); return <p>{d}</p> }`
    expect(codes(src)).toEqual(['QX-ARROW-SOURCE'])
    expect(fixOf(src)).toBe('a + 1')
  })
  it('effect: its argument is the function itself, compiled as written (never wrapped again)', () => {
    const out = qx(`export default function A() { let n = state(0); effect(() => { document.title = String(n) }); effect(() => () => n); return <p/> }`).code
    expect(out).toContain('effect(() => { document.title = String(n()) })')
    // (an effect returning a function returns its cleanup: legitimate, untouched)
    expect(out).toContain('effect(() => () => n())')
  })
  it('load: the loader is the function itself, compiled as written; the key function is not wrapped again', () => {
    const out = qx(`export default function A() { let n = state(0); let r = load(() => Promise.resolve(n), { key: () => ['n', n] }); return <p>{r.data}</p> }`).code
    expect(out).toContain(`createLoad(() => Promise.resolve(n()), { key: () => ['n', n()] })`)
    expect(out).not.toContain('() => () =>')
  })
  it('lazy (with on:) is not built (D143): QX-NOT-AVAILABLE, never compiled', () => {
    expect(codes(`export default function A() { const C = lazy(() => import('./c.qx'), { on: 'visible' }); return <p/> }`)).toContain('QX-NOT-AVAILABLE')
  })
  it('.tsx keeps its getters: watch(() => x(), fn) and derived(() => …) are the .tsx forms', () => {
    const r = qx(`import { state, watch, derived } from '@qatjs/core'\nexport default function C() { const n = state(0); const d = derived(() => n() * 2); watch(() => n(), (v) => v); return <p>{d()}</p> }`, { filename: 'case.tsx' })
    expect(r.errors).toEqual([])
    expect(r.code).toContain('watch(() => n(), (v) => v)')
  })
})

describe('watch: an imported signal as the source reads through u() (B1)', () => {
  it('basic: watch(page, …) fires on a change of the imported signal', async () => {
    g.__log = []
    const t = await app({
      'main.qx': `import { page } from './store.js'
        export default function A() { watch(page, (now, before) => __log.push(before + '>' + now)); return <p on:click={() => page.set(5)}>x</p> }`,
      'store.js': `import { signal } from '@qatjs/core'\nexport const page = signal(3)\n`,
    })
    t.q('p').click()
    expect(g.__log).toEqual(['3>5'])
  })
})

describe('effect', () => {
  it('basic: runs after mount and on change', async () => {
    g.__log = []
    const t = await app(`export default function A() {
      let n = state(0)
      effect(() => { __log.push(n) })
      return <p on:click={() => n++}>x</p>
    }`)
    t.q('p').click()
    expect(g.__log).toEqual([0, 1])
  })
  it('closure: the returned cleanup runs before the next run', async () => {
    g.__log = []
    const t = await app(`export default function A() {
      let n = state(0)
      effect(() => { const v = n; __log.push('run ' + v); return () => __log.push('clean ' + v) })
      return <p on:click={() => n++}>x</p>
    }`)
    t.q('p').click()
    t.dispose()
    expect(g.__log).toEqual(['run 0', 'clean 0', 'run 1', 'clean 1'])
  })
  it('destructuring: an effect reading a destructured prop tracks it', async () => {
    g.__log = []
    const t = await app({
      'main.qx': `import B from './b.qx'
        export default function A() { let v = state('a'); return <div on:click={() => (v = 'b')}><B v={v} /></div> }`,
      'b.qx': `export default function B({ v }) { effect(() => { __log.push(v) }); return <i/> }`,
    })
    t.q('div').click()
    expect(g.__log).toEqual(['a', 'b'])
  })
  it('nested: effects in child components run after their mount', async () => {
    g.__log = []
    await app({
      'main.qx': `import B from './b.qx'
        export default function A() { mount(() => __log.push('A mount')); return <div><B /></div> }`,
      'b.qx': `export default function B() { effect(() => { __log.push('B effect') }); mount(() => __log.push('B mount')); return <i/> }`,
    })
    expect(g.__log).toEqual(['B mount', 'A mount', 'B effect'])
  })
  it('error: effect inside an event handler, wrong arity', () => {
    expect(codes(`export default function A() { return <p on:click={() => effect(() => {})}/> }`)).toContain('QX-MACRO-PLACEMENT')
    expect(codes(`export default function A() { effect(); return <p/> }`)).toContain('QX-MACRO-ARGS')
  })
})

describe('watch', () => {
  it('basic: not initially; (now, before)', async () => {
    g.__log = []
    const t = await app(`export default function A() {
      let n = state(1)
      watch(n, (now, before) => __log.push(before + '>' + now))
      return <p on:click={() => n++}>x</p>
    }`)
    expect(g.__log).toEqual([])
    t.q('p').click()
    expect(g.__log).toEqual(['1>2'])
  })
  it('closure: the callback reads other state live but does not track it', async () => {
    g.__log = []
    const t = await app(`export default function A() {
      let n = state(0)
      let other = state('x')
      watch(n, () => __log.push(other))
      return <p on:click={() => { other = 'y'; n++ }} on:dblclick={() => (other = 'z')}>x</p>
    }`)
    t.q('p').click()
    t.q('p').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    expect(g.__log).toEqual(['y'])
  })
  it('destructuring: watching an expression over destructured props', async () => {
    g.__log = []
    const t = await app({
      'main.qx': `import B from './b.qx'
        export default function A() { let n = state(1); return <div on:click={() => (n = 5)}><B n={n} /></div> }`,
      'b.qx': `export default function B({ n }) { watch(n > 3, (big) => __log.push(big)); return <i/> }`,
    })
    t.q('div').click()
    expect(g.__log).toEqual([true])
  })
  it('nested: watch over a deep path', async () => {
    g.__log = []
    const t = await app(`export default function A() {
      let form = state({ user: { name: 'a' } })
      watch(form.user.name, (now) => __log.push(now))
      return <p on:click={() => (form.user.name = 'b')}>x</p>
    }`)
    t.q('p').click()
    expect(g.__log).toEqual(['b'])
  })
  it('error: wrong arity; inside a nested function', () => {
    expect(codes(`export default function A() { let n = state(0); watch(n); return <p/> }`)).toContain('QX-MACRO-ARGS')
    expect(codes(`export default function A() { const f = () => watch(1, () => {}); return <p/> }`)).toContain('QX-MACRO-PLACEMENT')
  })
})

describe('mount', () => {
  it('basic: runs once, after insertion, with refs set', async () => {
    g.__log = []
    await app(`export default function A() {
      let el
      mount(() => __log.push(el.isConnected))
      return <p ref={el}>x</p>
    }`)
    expect(g.__log).toEqual([true])
  })
  it('closure: a returned function is the cleanup', async () => {
    g.__log = []
    const t = await app(`export default function A() {
      mount(() => { const id = 'timer'; return () => __log.push('cleared ' + id) })
      return <p>x</p>
    }`)
    t.dispose()
    expect(g.__log).toEqual(['cleared timer'])
  })
  it('destructuring: mount sees initial prop values', async () => {
    g.__log = []
    await app(`export default function A({ title = 'T' }) { mount(() => __log.push(title)); return <p/> }`, {})
    expect(g.__log).toEqual(['T'])
  })
  it('nested: children mount before the parent', async () => {
    g.__log = []
    await app({
      'main.qx': `import B from './b.qx'
        export default function A() { mount(() => __log.push('A')); return <div><B n={1} /><B n={2} /></div> }`,
      'b.qx': `export default function B({ n }) { mount(() => __log.push('B' + n)); return <i/> }`,
    })
    expect(g.__log).toEqual(['B1', 'B2', 'A'])
  })
  it('error: mount outside a component; wrong arity', () => {
    expect(codes(`mount(() => {})`)).toContain('QX-MACRO-PLACEMENT')
    expect(codes(`export default function A() { mount(); return <p/> }`)).toContain('QX-MACRO-ARGS')
  })
})

describe('unmount', () => {
  it('basic: runs on disposal', async () => {
    g.__log = []
    const t = await app(`export default function A() { unmount(() => __log.push('bye')); return <p/> }`)
    t.dispose()
    expect(g.__log).toEqual(['bye'])
  })
  it('closure: sees the latest state', async () => {
    g.__log = []
    const t = await app(`export default function A() {
      let n = state(0)
      unmount(() => __log.push(n))
      return <p on:click={() => n++}>x</p>
    }`)
    t.q('p').click()
    t.dispose()
    expect(g.__log).toEqual([1])
  })
  it('destructuring: reads a destructured prop', async () => {
    g.__log = []
    const t = await app(`export default function A({ id }) { unmount(() => __log.push(id)); return <p/> }`, { id: 'x1' })
    t.dispose()
    expect(g.__log).toEqual(['x1'])
  })
  it('nested: a branch switching away unmounts its component', async () => {
    g.__log = []
    const t = await app({
      'main.qx': `import B from './b.qx'
        export default function A() { let on = state(true); return <div on:click={() => (on = false)}>{if (on)}<B />{/if}</div> }`,
      'b.qx': `export default function B() { unmount(() => __log.push('B gone')); return <i/> }`,
    })
    t.q('div').click()
    expect(g.__log).toEqual(['B gone'])
  })
  it('error: unmount outside a component', () => {
    expect(codes(`unmount(() => {})`)).toContain('QX-MACRO-PLACEMENT')
  })
})

describe('idle', () => {
  const ric = () => {
    g.requestIdleCallback = (f: () => void) => (g.__idle = f)
  }
  it('basic: schedules after mount', async () => {
    ric()
    g.__log = []
    await app(`export default function A() { idle(() => __log.push('idle')); return <p/> }`)
    expect(g.__log).toEqual([])
    g.__idle()
    expect(g.__log).toEqual(['idle'])
  })
  it('closure: reads state live when it finally runs', async () => {
    ric()
    g.__log = []
    const t = await app(`export default function A() { let n = state(0); idle(() => __log.push(n)); return <p on:click={() => n++}/> }`)
    t.q('p').click()
    g.__idle()
    expect(g.__log).toEqual([1])
  })
  it('destructuring: with a destructured prop', async () => {
    ric()
    g.__log = []
    await app(`export default function A({ k }) { idle(() => __log.push(k)); return <p/> }`, { k: 'v' })
    g.__idle()
    expect(g.__log).toEqual(['v'])
  })
  it('without requestIdleCallback (Safari): a timeout, no error', async () => {
    delete g.requestIdleCallback
    g.__log = []
    await app(`export default function A() { idle(() => __log.push('later')); return <p/> }`)
    expect(g.__log).toEqual([])
    await new Promise((r) => setTimeout(r, 5))
    expect(g.__log).toEqual(['later'])
  })
  it('nested: compiles to onMount(() => requestIdleCallback(fn)), a timeout where there is none (Safari)', () => {
    expect(qx(`export default function A() { idle(() => 1); return <p/> }`).code).toContain('onMount(() => (globalThis.requestIdleCallback ?? setTimeout)(() => 1))')
  })
  it('error: idle outside a component', () => {
    expect(codes(`idle(() => {})`)).toContain('QX-MACRO-PLACEMENT')
  })
})

describe('ref()', () => {
  it('basic: passes the signal itself', async () => {
    g.__take = (s: any) => (g.__sig = s)
    const t = await app(`export default function A() { let n = state(1); __take(ref(n)); return <p on:click={() => n++}>{n}</p> }`)
    t.q('p').click()
    expect(g.__sig()).toBe(2)
  })
  it('closure: a function that keeps the signal reads it later', async () => {
    g.__later = (s: any) => () => s()
    const t = await app(`export default function A() { let n = state(1); const read = __later(ref(n)); return <p on:click={() => { n = 9; globalThis.__got = read() }}>x</p> }`)
    t.q('p').click()
    expect(g.__got).toBe(9)
  })
  it('destructuring: ref() of a prop is an error (props are not signals)', () => {
    expect(codes(`export default function A({ v }) { foo(ref(v)); return <p/> }`)).toContain('QX-REF-TARGET')
  })
  it('nested: ref(derived) passes the computed', async () => {
    g.__take = (s: any) => (g.__sig = s)
    await app(`export default function A() { let n = state(2); let d = derived(n * 3); __take(ref(d)); return <p/> }`)
    expect(g.__sig()).toBe(6)
  })
  it('ref() of a plain name that may hold a signal — query(), an import — is the signal itself; of a prop, an error', () => {
    const code = qx(`import { count } from './c.js'
export default function A({ n }) { const q = make(); return <p on:click={() => (use(ref(q)), use(ref(count)), use(q))}/> }`).code
    expect(code).toContain('use(q), use(count), use(u(q))')
    expect(codes(`export default function A({ n }) { foo(ref(n)); return <p/> }`)).toContain('QX-REF-TARGET')
  })
})

describe('provide / inject', () => {
  it('basic: a child injects what the parent provides', async () => {
    const t = await app({
      'main.qx': `import B from './b.qx'
        export default function A() { provide('k', 'v'); return <div><B /></div> }`,
      'b.qx': `export default function B() { const v = inject('k'); return <p>{v}</p> }`,
    })
    expect(t.text()).toBe('v')
  })
  it('closure: provided signals stay live', async () => {
    const t = await app({
      'main.qx': `import B from './b.qx'
        export default function A() { let theme = state('light'); provide('theme', ref(theme)); return <div on:click={() => (theme = 'dark')}><B /></div> }`,
      'b.qx': `export default function B() { const theme = inject('theme'); return <p>{theme}</p> }`,
    })
    t.q('div').click()
    expect(t.text()).toBe('dark')
  })
  it('destructuring: inject with a fallback', async () => {
    const t = await app(`export default function A() { const { size } = inject('cfg', { size: 'm' }); return <p>{size}</p> }`)
    expect(t.text()).toBe('m')
  })
  it('a provider that returns its children, no element of its own (what migrate makes of a React context provider, 14 D)', async () => {
    const t = await app({
      'main.qx': `import P from './p.qx'
        import Q from './q.qx'
        import B from './b.qx'
        export default function A() { return <div><P><B /></P><Q><B /></Q></div> }`,
      'p.qx': `export default function P({ children }) { let k = state('from-p'); provide('k', ref(k)); return children }`,
      'q.qx': `export default function Q(props) { const { children } = props; provide('k', 'from-q'); return (children) }`,
      'b.qx': `export default function B() { return <p>{inject('k')}</p> }`,
    })
    expect(t.text()).toBe('from-pfrom-q')
    expect(codes(`export function NotOne({ items }) { let n = state(0); return items }`)).toContain('QX-MACRO-PLACEMENT')
  })
  it('nested: the nearest provider wins, through blocks', async () => {
    const t = await app({
      'main.qx': `import Mid from './mid.qx'
        export default function A() { provide('k', 'outer'); return <div>{if (true)}<Mid />{/if}</div> }`,
      'mid.qx': `import B from './b.qx'
        export default function Mid() { provide('k', 'inner'); return <section><B /></section> }`,
      'b.qx': `export default function B() { return <p>{inject('k')}</p> }`,
    })
    expect(t.text()).toBe('inner')
  })
  it('error: provide outside a component', () => {
    expect(codes(`provide('k', 1)`)).toContain('QX-MACRO-PLACEMENT')
  })
})

describe('emits / emit', () => {
  const parent = (attrs: string) => `import B from './b.qx'
    export default function A() { let log = state(''); return <div><B ${attrs} /><p>{log}</p></div> }`
  it('basic: emit calls the listener', async () => {
    const t = await app({
      'main.qx': parent(`on:hit={(n) => (log = log + n)}`),
      'b.qx': `export default function B() { let emit = emits<{ hit: number }>(); return <button on:click={() => emit('hit', 7)}>b</button> }`,
    })
    t.q('button').click()
    expect(t.q('p').textContent).toBe('7')
  })
  it('closure: emit later from a timer-like callback', async () => {
    const t = await app({
      'main.qx': parent(`on:done={(v) => (log = v)}`),
      'b.qx': `export default function B() { let emit = emits<{ done: string }>(); const later = () => emit('done', 'ok'); return <button on:click={later}>b</button> }`,
    })
    t.q('button').click()
    expect(t.q('p').textContent).toBe('ok')
  })
  it('destructuring: tuple payloads become positional arguments', async () => {
    const t = await app({
      'main.qx': parent(`on:pick={(id, multi) => (log = id + ':' + multi)}`),
      'b.qx': `export default function B({ id }) { let emit = emits<{ pick: [id: string, multi: boolean] }>(); return <button on:click={() => emit('pick', id, true)}>b</button> }`,
    })
    // id is not passed by the parent: undefined
    t.q('button').click()
    expect(t.q('p').textContent).toBe('undefined:true')
  })
  it('nested: emit from inside a {for}', async () => {
    const t = await app({
      'main.qx': parent(`on:remove={(x) => (log = log + x)}`),
      'b.qx': `export default function B() { let emit = emits<{ remove: string }>(); return <ul>{for (const x of ['a', 'b'])}<li on:click={() => emit('remove', x)}>{x}</li>{/for}</ul> }`,
    })
    for (const li of t.all('li')) li.click()
    expect(t.q('p').textContent).toBe('ab')
  })
  it('error: undeclared events; emit without emits; emits outside a component', () => {
    expect(codes(`export default function B() { let emit = emits<{ a: 1 }>(); emit('b', 1); return <p/> }`)).toContain('QX-EMIT-UNDECLARED')
    expect(codes(`export default function B() { emit('b', 1); return <p/> }`)).toContain('QX-EMIT-NO-EMITS')
    expect(codes(`let emit = emits<{ a: 1 }>()`)).toContain('QX-MACRO-PLACEMENT')
  })
})

describe('an arrow component that is its expression, with the rest of its props (D350)', () => {
  it('the rest is declared before the markup: it was read where nothing declared it — or, in parentheses, the compiler ran without end', async () => {
    for (const body of ['<ul class={a} {...rest} />', '(<ul class={a} {...rest} />)', 'a ? <ul class={a} {...rest} /> : <i />']) {
      const r = qx(`export const P = ({ a, ...rest }) => ${body}`)
      expect(r.diagnostics).toEqual([])
      expect(r.code).toMatch(/const rest = splitProps\(props, \["a"\]\)\[1\]\nreturn /)
    }
    const t = await app({ 'main.qx': `const P = ({ a, ...rest }) => (<ul class={a} {...rest} />)\nexport default function A() { return <P a="list" title="t" /> }` })
    expect([t.q('ul').className, t.q('ul').title]).toEqual(['list', 't'])
  })
})

describe('expose', () => {
  it('in mount(): the element itself, once it is there — what a forwardRef to an element is (D350)', async () => {
    const t = await app({
      'main.qx': `import B from './b.qx'\nexport default function A() { let b; mount(() => (globalThis.__got = b)); return <B ref={b} /> }`,
      'b.qx': `export default function B() { let el; mount(() => expose(el)); return <input class="field" /> }`.replace('<input', '<input ref={el}'),
    })
    expect((globalThis as any).__got).toBe(t.q('input.field'))
    delete (globalThis as any).__got
    // (and nowhere else in a function: a handler has no component to speak for)
    expect(qx(`export default function A() { const f = () => expose({ a: 1 }); return <p on:click={f} /> }`).diagnostics.map((d) => d.code)).toContain('QX-MACRO-PLACEMENT')
  })
  const parent = `import B from './b.qx'
    export default function A() { let b; return <div><B ref={b} /><i on:click={() => (globalThis.__res = b.value())}>x</i></div> }`
  it('basic: the parent ref receives the exposed object', async () => {
    const t = await app({ 'main.qx': parent, 'b.qx': `export default function B() { expose({ value: () => 42 }); return <p/> }` })
    t.q('i').click()
    expect(g.__res).toBe(42)
  })
  it('closure: exposed functions read state live', async () => {
    const t = await app({
      'main.qx': parent,
      'b.qx': `export default function B() { let n = state(1); expose({ value: () => n }); return <p on:click={() => n++}/> }`,
    })
    t.q('p').click()
    t.q('i').click()
    expect(g.__res).toBe(2)
  })
  it('destructuring: works when props are destructured', async () => {
    const t = await app({ 'main.qx': parent, 'b.qx': `export default function B({ base = 10 }) { expose({ value: () => base + 1 }); return <p/> }` })
    t.q('i').click()
    expect(g.__res).toBe(11)
  })
  it('nested: a component inside a block exposes too', async () => {
    const t = await app({
      'main.qx': `import B from './b.qx'
        export default function A() { let b; return <div>{if (true)}<B ref={b} />{/if}<i on:click={() => (globalThis.__res = b.value())}>x</i></div> }`,
      'b.qx': `export default function B() { expose({ value: () => 'in block' }); return <p/> }`,
    })
    t.q('i').click()
    expect(g.__res).toBe('in block')
  })
  it('error: expose outside a component; wrong arity', () => {
    expect(codes(`expose({})`)).toContain('QX-MACRO-PLACEMENT')
    expect(codes(`export default function A() { expose(); return <p/> }`)).toContain('QX-MACRO-ARGS')
  })
})

describe('shallow', () => {
  it('basic: notifies on replacement', async () => {
    const t = await app(`export default function A() { let xs = shallow([1]); return <p on:click={() => (xs = [...xs, 2])}>{xs.length}</p> }`)
    t.q('p').click()
    expect(t.text()).toBe('2')
  })
  it('closure: in-place mutation is not reactive (by design)', async () => {
    const t = await app(`export default function A() { let xs = shallow([1]); return <p on:click={() => xs.push(2)}>{xs.length}</p> }`)
    t.q('p').click()
    expect(t.text()).toBe('1')
  })
  it('destructuring: elements are never proxied', async () => {
    g.__raw = { a: 1 }
    const t = await app(`export default function A() { let v = shallow({ inner: __raw }); globalThis.__got = v.inner; return <p/> }`)
    void t
    expect(g.__got).toBe(g.__raw)
  })
  it('nested: compiles to a plain signal without @qatjs/core/deep', () => {
    const out = qx(`export default function A() { let xs = shallow([1]); return <p>{xs.length}</p> }`).code
    expect(out).toContain('const xs = signal([1])')
    expect(out).not.toContain('@qatjs/core/deep')
  })
  it('error: shallow must initialize a variable', () => {
    expect(codes(`export default function A() { use(shallow([])); return <p/> }`)).toContain('QX-MACRO-DECL')
  })
})

describe('raw', () => {
  it('basic: raw(state) is the plain object', async () => {
    const t = await app(`export default function A() { let o = state({ a: 1 }); globalThis.__plain = raw(o); return <p/> }`)
    void t
    expect(Object.getPrototypeOf(g.__plain)).toBe(Object.prototype)
    expect(structuredClone(g.__plain)).toEqual({ a: 1 })
  })
  it('closure: raw inside a handler sees current contents', async () => {
    const t = await app(`export default function A() { let xs = state([1]); return <p on:click={() => { xs.push(2); globalThis.__plain = structuredClone(raw(xs)) }}/> }`)
    t.q('p').click()
    expect(g.__plain).toEqual([1, 2])
  })
  it('destructuring: raw of a nested path', async () => {
    await app(`export default function A() { let f = state({ user: { name: 'a' } }); globalThis.__plain = raw(f.user); return <p/> }`)
    expect(g.__plain).toEqual({ name: 'a' })
  })
  it('nested: writes through raw() are not tracked', async () => {
    const t = await app(`export default function A() { let o = state({ n: 1 }); return <p on:click={() => (raw(o).n = 2)}>{o.n}</p> }`)
    t.q('p').click()
    expect(t.text()).toBe('1')
  })
  it('error: raw cannot be imported or declared', () => {
    expect(codes(`import { raw } from 'somewhere'`)).toContain('QX-RESERVED')
    expect(codes(`const raw = 1`)).toContain('QX-RESERVED')
  })
})

describe('untrack', () => {
  it('basic: reads without tracking', async () => {
    g.__log = []
    const t = await app(`export default function A() {
      let a = state(1)
      let b = state(1)
      effect(() => { __log.push(a + untrack(() => b)) })
      return <p on:click={() => b++} on:dblclick={() => a++}/>
    }`)
    t.q('p').click()
    t.q('p').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    expect(g.__log).toEqual([2, 4])
  })
  it('closure: untrack in JSX keeps a value fixed', async () => {
    const t = await app(`export default function A() { let n = state(1); return <p on:click={() => n++}>{untrack(() => n)}</p> }`)
    t.q('p').click()
    expect(t.text()).toBe('1')
  })
  it('destructuring: untrack over a destructured prop', async () => {
    const t = await app(`export default function A({ v }) { const first = untrack(() => v); return <p>{first}</p> }`, { v: 'x' })
    expect(t.text()).toBe('x')
  })
  it('nested: untrack inside a derived', async () => {
    const t = await app(`export default function A() {
      let a = state(1)
      let b = state(10)
      let d = derived(a + untrack(() => b))
      return <p on:click={() => b++} on:dblclick={() => a++}>{d}</p>
    }`)
    t.q('p').click()
    expect(t.text()).toBe('11')
    t.q('p').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
    expect(t.text()).toBe('13')
  })
  it('error: untrack cannot be shadowed', () => {
    expect(codes(`export default function A() { const f = (untrack) => untrack; return <p/> }`)).toContain('QX-RESERVED')
  })
})

describe('batch', () => {
  it('basic: effects run once for several writes', async () => {
    g.__log = []
    const t = await app(`export default function A() {
      let a = state(1)
      let b = state(1)
      effect(() => { __log.push(a + b) })
      return <p on:click={() => batch(() => { a = 2; b = 2 })}/>
    }`)
    t.q('p').click()
    expect(g.__log).toEqual([2, 4])
  })
  it('closure: batch inside a nested callback', async () => {
    g.__log = []
    const t = await app(`export default function A() {
      let a = state(0)
      effect(() => { __log.push(a) })
      const bump = () => batch(() => { a++; a++ })
      return <p on:click={bump}/>
    }`)
    t.q('p').click()
    expect(g.__log).toEqual([0, 2])
  })
  it('destructuring: batch updates of a deep object', async () => {
    g.__log = []
    const t = await app(`export default function A() {
      let p = state({ x: 0, y: 0 })
      effect(() => { __log.push(p.x + ',' + p.y) })
      return <p on:click={() => batch(() => { p.x = 1; p.y = 1 })}/>
    }`)
    t.q('p').click()
    expect(g.__log).toEqual(['0,0', '1,1'])
  })
  it('nested: batch inside batch', async () => {
    g.__log = []
    const t = await app(`export default function A() {
      let a = state(0)
      effect(() => { __log.push(a) })
      return <p on:click={() => batch(() => { a = 1; batch(() => { a = 2 }) })}/>
    }`)
    t.q('p').click()
    expect(g.__log).toEqual([0, 2])
  })
  it('error: batch cannot be imported', () => {
    expect(codes(`import { batch } from '@qatjs/core'`)).toContain('QX-RESERVED')
  })
})

describe('u(): signal methods are calls on the signal (B1)', () => {
  it('imported.set(v) and local.update(fn) are not unwrapped', () => {
    const code = qx(`import { count } from './store'
export default function A() { const page = query(); return <p on:click={() => { count.set(1); page.update((n) => n + 1) }}>{count}</p> }`).code
    expect(code).toContain('count.set(1); page.update((n) => n + 1)')
    expect(code).toContain('() => u(count)')
  })
})

describe('a live load: `load(fn, { live: true, key })` (Phase 12 B2, D313)', () => {
  it('compiles to live(createLoad, fn, options), its key a getter', () => {
    const { code, diagnostics } = qx(`export default function S({ id }) {\n  let stock = load(() => fetch('/s/' + id).then((r) => r.json()), { live: true, key: ['stock', id] })\n  return <p>{stock.data}</p>\n}`)
    expect(diagnostics.filter((d) => d.severity === 'error')).toEqual([])
    expect(code).toContain("import { live } from '@qatjs/core/live'")
    expect(code).toMatch(/live\(createLoad, \(\) => fetch\('\/s\/' \+ props\.id\)\.then\(\(r\) => r\.json\(\)\), \{ live: true, key: \(\) => \['stock', props\.id\] \}\)/)
  })
  it('QX-LIVE-KEY: a live load with no key, unless an api operation keys it', () => {
    expect(codes(`export default function S() {\n  let s = load(() => fetch('/s').then((r) => r.json()), { live: true })\n  return <p>{s.data}</p>\n}`)).toContain('QX-LIVE-KEY')
    expect(codes(`import { api } from './contract/index.ts'\nexport default function S({ id }) {\n  let s = load(() => api.stock.get({ id }), { live: true })\n  return <p>{s.data}</p>\n}`)).not.toContain('QX-LIVE-KEY')
  })
  it('in a page: subscribed to its key; a push is its data, and only its node changes', async () => {
    const G = globalThis as any
    const sent: string[] = []
    let source: any
    G.EventSource = class {
      onmessage: any
      constructor(public url: string) {
        source = this
      }
    }
    G.fetch = async (u: string, init?: any) => (init?.method === 'POST' ? (sent.push(init.body), new Response(null)) : new Response('3'))
    const { host: root } = await app(`export default function S() {\n  let stock = load(() => fetch('/s/5').then((r) => r.json()), { live: true, key: ['stock', '5'] })\n  return <p><b>{stock.data}</b> in stock, <i>always</i></p>\n}`)
    await new Promise((r) => setTimeout(r, 5))
    expect(source.url).toBe('/__qat/live')
    expect(root.querySelector('b')!.textContent).toBe('3')
    const b = root.querySelector('b')!.firstChild
    const i = root.querySelector('i')
    source.onmessage({ data: JSON.stringify({ s: 'sess-1' }) })
    await new Promise((r) => setTimeout(r, 5))
    expect(sent).toEqual(['["[\\"stock\\",\\"5\\"]"]'])
    source.onmessage({ data: JSON.stringify([['["stock","5"]', 2]]) })
    expect(root.querySelector('b')!.textContent).toBe('2')
    // (the same text node, written; the rest untouched)
    expect([root.querySelector('b')!.firstChild === b, root.querySelector('i') === i]).toEqual([true, true])
    delete G.EventSource
  })
})

describe('@qatjs/core/scenario in a file (Phase 12 B3, D314)', () => {
  const SRC = (body: string) => `import { scenario } from '@qatjs/core/scenario'\nimport { setStatus } from './api.js'\n${body}`
  it('`<App scope={s} />` is the component within the scenario; with loads in the file, their cache the scenario’s', () => {
    const { code } = qx(SRC(`import Page from './page.qx'\nexport default function App() {\n  let r = load(() => fetch('/x'))\n  const s = scenario({ name: 'Try' })\n  return <main><Page scope={s} title="t" /></main>\n}`))
    expect(code).toContain("import { scenario, within } from '@qatjs/core/scenario'")
    expect(code).toMatch(/within\((u\()?s\)?, \(\) => component\(Page, \{ title: 't' \}\), LoadCache\)/)
    // (@qatjs/core/scenario's own <Compare scope={s}> takes it as a prop)
    expect(qx(SRC(`import { Compare } from '@qatjs/core/scenario'\nexport default function A() { const s = scenario({ name: 'x' }); return <Compare scope={s}>{() => 1}</Compare> }`)).code).toMatch(/component\(Compare, \{ get scope\(\) \{ return u\(s\) \}/)
    // (without @qatjs/core/scenario, `scope` is a prop as any other)
    expect(qx(`import Page from './page.qx'\nexport default function App() { return <Page scope={1} /> }`).code).toContain('scope: 1')
  })
  it('QX-SCENARIO-UNTRACKED: a request, storage, a socket in run() or a mutate’s apply — through this file’s functions too; a commit may', () => {
    const ds = qx(SRC(`function save(o) { localStorage.setItem('o', JSON.stringify(o)) }\nexport default function A({ o }) {\n  const s = scenario({ name: 'Try' })\n  s.run(() => { fetch('/api/x'); save(o) })\n  s.mutate(o, (d) => { d.status = 'x'; new WebSocket('/w') }, () => setStatus(o.id, 'x'))\n  return <p />\n}`)).diagnostics
    const untracked = ds.filter((d) => d.code === 'QX-SCENARIO-UNTRACKED')
    expect(untracked.map((d) => [d.severity, d.message.slice(0, d.message.indexOf('`', 2) + 1)])).toEqual([
      // (in the order of the source, D349: `save` is written first)
      ['warning', '`localStorage.setItem(…)`'],
      ['warning', '`fetch(…)`'],
      ['warning', '`new WebSocket(…)`'],
    ])
    // (--strict: an error)
    expect(qx(SRC(`export default function A() { const s = scenario({ name: 'x' }); s.run(() => fetch('/a')); return <p /> }`), { lint: { 'scenario-untracked': 'error' } }).diagnostics.find((d) => d.code === 'QX-SCENARIO-UNTRACKED')!.severity).toBe('error')
  })
})
