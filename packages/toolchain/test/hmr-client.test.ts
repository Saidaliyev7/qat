// @vitest-environment happy-dom
// The dev client's swaps (src/client/hmr.js), driven through its own message path — the socket's
// `onmessage`, a module that re-executes — without a dev server or a browser (the browser half is
// examples/shop/e2e/hmr.spec.js):
//   - a store whose module is edited: actions and derived values swapped, an action removed is gone
//     from the store; a state field added or removed (or a derived value removed) is a full reload
//     that says why — never a field nothing follows;
//   - a component edited: its own state kept by name, the state of the components below it starts
//     over and the toast names them; a state that is only new is not named as reset.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { effect, signal } from '@qatjs/core'
import { store } from '../../store/src/index'

const G = globalThis as any
let hot: any
let sock: any = null
let t = 0
let reloads = 0

/** the page gets an update: `mod` is what the re-executed module does */
const swap = async (mod: () => void, kind = 'component') => {
  G.__mod = mod
  await sock.onmessage({ data: JSON.stringify({ kind, file: 'src/x.js', files: ['data:text/javascript,globalThis.__mod();//'], t: ++t }) })
}
const toasts = () => [...document.querySelectorAll('qat-toast')].map((x) => x.textContent)
const url = (f: string) => `${location.origin}/src/${f}`

beforeAll(async () => {
  vi.stubGlobal('__QAT_HMR__', true)
  vi.stubGlobal(
    'WebSocket',
    class {
      onmessage: any = null
      constructor() {
        sock ??= this
      }
    },
  )
  vi.stubGlobal('fetch', async () => ({ json: async () => ({ error: 1 }) }))
  vi.spyOn(location, 'reload').mockImplementation(() => void reloads++)
  ;({ hot } = await import('../src/client/hmr.js'))
})
afterAll(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  delete G.__mod
})
beforeEach(() => {
  reloads = 0
  sessionStorage.removeItem('qat:reload')
  document.body.textContent = ''
})

describe('a store module edited', () => {
  const def = () => ({
    state: { items: [1] as number[], open: false },
    derived: { count: (s: any) => s.items.length },
    actions: {
      add(s: any, x: number) {
        s.items.push(x)
      },
      gone(s: any) {
        s.open = true
      },
    },
  })

  it('actions and derived values are swapped, state kept; a removed action is no longer on the store', async () => {
    const file = url('cart-a.js')
    const cart = hot.store(file, 'cart', store, def())
    cart.add(2)
    let again: any
    await swap(
      () =>
        (again = hot.store(file, 'cart', store, {
          // (another first value: the store keeps what it holds)
          state: { items: [], open: true },
          derived: { count: (s: any) => s.items.length * 10, total: () => 5 },
          actions: {
            add(s: any, x: number) {
              s.items.push(x * 100)
            },
          },
        })),
      'module',
    )
    expect(again).toBe(cart)
    cart.add(3)
    expect(JSON.parse(JSON.stringify(cart()))).toEqual({ items: [1, 2, 300], open: false, count: 30, total: 5 })
    expect('gone' in cart).toBe(false)
    expect('gone' in cart()).toBe(false)
    expect(reloads).toBe(0)
    // (and back: an action written again is there again)
    await swap(() => hot.store(file, 'cart', store, { ...def(), derived: { ...def().derived, total: () => 5 } }), 'module')
    cart.gone()
    expect(cart().open).toBe(true)
    expect(reloads).toBe(0)
  })

  it('a state field added: a full reload that names it (not a property nothing follows)', async () => {
    const file = url('cart-b.js')
    const cart = hot.store(file, 'cart', store, def())
    await swap(() => hot.store(file, 'cart', store, { ...def(), state: { ...def().state, note: 'hello' } }), 'module')
    expect(reloads).toBe(1)
    expect(sessionStorage.getItem('qat:reload')).toMatch(/cart-b\.js#cart: the store’s fields changed \(added note\)/)
    // (until the page is loaded again the store is the one it was: no half-made field)
    expect('note' in cart).toBe(false)
    expect('note' in cart()).toBe(false)
  })

  it('a state field removed, a derived value removed: a full reload that names it', async () => {
    const file = url('cart-c.js')
    hot.store(file, 'cart', store, def())
    await swap(() => hot.store(file, 'cart', store, { ...def(), state: { items: [] } }), 'module')
    expect(reloads).toBe(1)
    expect(sessionStorage.getItem('qat:reload')).toMatch(/\(removed open\)/)
    const other = url('cart-d.js')
    hot.store(other, 'cart', store, def())
    await swap(() => hot.store(other, 'cart', store, { ...def(), derived: {} }), 'module')
    expect(reloads).toBe(2)
    expect(sessionStorage.getItem('qat:reload')).toMatch(/\(removed count\)/)
  })
})

describe('a component edited', () => {
  it('its own state is kept by name; the state of the components below it starts over, and the toast names them', async () => {
    let k: any
    let m: any
    const Child = hot.c(url('child.qx'), 'Child', () => {
      k = hot.s('k', 'number', () => signal(0))
      const el = document.createElement('i')
      effect(() => (el.textContent = `k=${k()};`))
      return el
    }, '[]', 1)
    const parent = (label: string) => () => {
      m = hot.s('m', 'number', () => signal(0))
      const el = document.createElement('div')
      el.append(`${label} m=${m()};`, ...[Child({})].flat())
      return el
    }
    const file = url('parent.qx')
    const P = hot.c(file, 'P', parent('one'), '[]', 1)
    document.body.append(...[P({})].flat())
    k.set(42)
    m.set(7)
    expect(document.body.textContent).toBe('one m=0;k=42;')
    await swap(() => hot.c(file, 'P', parent('two'), '[]', 1))
    expect(document.querySelector('div')!.textContent).toBe('two m=7;k=0;')
    expect(toasts()).toEqual(['state below P reset: Child'])
  })

  it('a state that is only new is not named as reset; a renamed one is, and one of another kind', async () => {
    const file = url('likes.qx')
    const impl = (names: [string, string][]) => () => {
      const el = document.createElement('p')
      const all = names.map(([n, tag]) => [n, hot.s(n, tag, () => signal(tag === 'number' ? 0 : 'x'))] as const)
      effect(() => (el.textContent = all.map(([n, s]) => `${n}=${s()}`).join(' ')))
      el.addEventListener('set', () => all.forEach(([, s]) => s.set(tag(s))))
      return el
    }
    const tag = (s: any) => (typeof s() === 'number' ? 5 : 'typed')
    const L = hot.c(file, 'Likes', impl([['likes', 'number']]), '[]', 1)
    document.body.append(...[L({})].flat())
    document.querySelector('p')!.dispatchEvent(new Event('set'))
    await swap(() => hot.c(file, 'Likes', impl([['likes', 'number'], ['label', 'string']]), '[]', 1))
    expect(document.querySelector('p')!.textContent).toBe('likes=5 label=x')
    expect(toasts()).toEqual([])
    // renamed: the name of the last version is gone, the new one starts over
    await swap(() => hot.c(file, 'Likes', impl([['likes', 'number'], ['caption', 'string']]), '[]', 1))
    expect(toasts()).toEqual(['state reset: caption'])
    document.querySelectorAll('qat-toast').forEach((x) => x.remove())
    // another kind under the same name
    await swap(() => hot.c(file, 'Likes', impl([['likes', 'string'], ['caption', 'string']]), '[]', 1))
    expect(document.querySelector('p')!.textContent).toBe('likes=x caption=x')
    expect(toasts()).toEqual(['state reset: likes'])
  })
})

// the corner note ("this route: … in production") is put away with Alt+Shift+B, and stays away (D375)
describe('the production note in the corner', () => {
  const key = () => dispatchEvent(Object.assign(new Event('keydown'), { altKey: true, shiftKey: true, code: 'KeyB' }))
  const note = () => document.querySelector('qat-dev-size')
  const ask = async () => (dispatchEvent(new Event('popstate')), await new Promise((r) => setTimeout(r, 80)))
  it('Alt+Shift+B hides it and shows it again; hidden, a navigation does not bring it back', async () => {
    localStorage.removeItem('qat-dev-size')
    vi.stubGlobal('fetch', async () => ({ json: async () => ({ text: 'this route: 1.2 kB in production', gzip: 1200 }) }))
    await ask()
    expect(note()?.shadowRoot?.textContent).toContain('this route: 1.2 kB')
    key()
    expect(note()).toBeNull()
    expect(localStorage.getItem('qat-dev-size')).toBe('off')
    await ask()
    expect(note()).toBeNull()
    key()
    expect(note()).not.toBeNull()
    expect(localStorage.getItem('qat-dev-size')).toBeNull()
  })
})
