// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  attr,
  branch,
  component,
  computed,
  dynamic,
  effect,
  getOwner,
  inject,
  insert,
  list,
  on,
  onCleanup,
  onError,
  onMount,
  prop,
  provide,
  render,
  root,
  signal,
  style,
  template,
  toggleClass,
} from '../src'
import { deep } from '../src/deep'
import { tryCatch } from '../src/boundary'

afterEach(() => {
  document.body.innerHTML = ''
})
const div = template('<div> </div>')
const html = () => document.body.innerHTML.replace(/<!---->/g, '')

describe('template', () => {
  it('parses once and clones', () => {
    const tpl = template('<p class="x"><b>hi</b></p>')
    const a = tpl()
    const b = tpl()
    expect(a).not.toBe(b)
    expect((a as Element).outerHTML).toBe('<p class="x"><b>hi</b></p>')
  })
  it('multiple roots return a fragment', () => {
    const tpl = template('<i>a</i><i>b</i>')
    const f = tpl()
    expect(f.nodeType).toBe(11)
    expect(f.childNodes.length).toBe(2)
  })
  it('svg templates create svg-namespaced nodes', () => {
    const tpl = template('<circle r="2"></circle>', true)
    expect((tpl() as Element).namespaceURI).toBe('http://www.w3.org/2000/svg')
  })
})

describe('binders', () => {
  it('attr sets, removes and handles booleans', () => {
    const s = signal<unknown>('x')
    const el = div() as Element
    attr(el, 'title', s)
    expect(el.getAttribute('title')).toBe('x')
    s.set(true)
    expect(el.getAttribute('title')).toBe('')
    s.set(false)
    expect(el.hasAttribute('title')).toBe(false)
    s.set(0)
    expect(el.getAttribute('title')).toBe('0')
  })
  it('prop sets properties', () => {
    const v = signal('hello')
    const input = template('<input>')() as HTMLInputElement
    prop(input, 'value', v)
    expect(input.value).toBe('hello')
    v.set('bye')
    expect(input.value).toBe('bye')
  })
  it('toggleClass toggles one class', () => {
    const on = signal(true)
    const el = template('<div class="a"></div>')() as Element
    toggleClass(el, 'b', on)
    expect(el.className).toBe('a b')
    on.set(false)
    expect(el.className).toBe('a')
  })
  it('style sets one property', () => {
    const c = signal<string | null>('red')
    const el = div() as HTMLElement
    style(el, 'color', c)
    expect(el.style.color).toBe('red')
    c.set(null)
    expect(el.style.color).toBe('')
  })
  it('a plain value is written once and creates no effect (D35)', () => {
    const el = template('<div class="a"></div>')() as HTMLElement
    root(() => {
      attr(el, 'title', 0)
      attr(el, 'hidden', false)
      prop(el, 'id', 'x')
      toggleClass(el, 'b', 1)
      style(el, 'color', 'red')
      expect((getOwner() as any)._owned ?? null).toBe(null)
    })
    expect(el.getAttribute('title')).toBe('0')
    expect(el.hasAttribute('hidden')).toBe(false)
    expect([el.id, el.className, el.style.color]).toEqual(['x', 'a b', 'red'])
  })
  it('binders only write when the value changes', () => {
    const el = div() as Element
    const set = vi.spyOn(el, 'setAttribute')
    const s = signal('a')
    const other = signal(0)
    attr(el, 'title', () => (other(), s()))
    other.set(1)
    expect(set).toHaveBeenCalledTimes(1)
  })
})

describe('events', () => {
  it('delegates click to one document listener', () => {
    const add = vi.spyOn(document, 'addEventListener')
    const a = vi.fn()
    const b = vi.fn()
    const x = div() as HTMLElement
    const y = div() as HTMLElement
    document.body.append(x, y)
    on(x, 'click', a)
    on(y, 'click', b)
    x.click()
    y.click()
    expect(a).toHaveBeenCalledTimes(1)
    expect(b).toHaveBeenCalledTimes(1)
    expect(add.mock.calls.filter((c) => c[0] === 'click').length).toBeLessThanOrEqual(1)
  })
  it('bubbles through delegated ancestors and sets currentTarget', () => {
    const outer = template('<div><button></button></div>')() as HTMLElement
    document.body.append(outer)
    const log: string[] = []
    on(outer, 'click', (e) => log.push('outer:' + (e.currentTarget === outer)))
    on(outer.firstChild as Element, 'click', (e) => log.push('inner:' + (e.currentTarget === outer.firstChild)))
    ;(outer.firstChild as HTMLElement).click()
    expect(log).toEqual(['inner:true', 'outer:true'])
  })
  it('stopPropagation (compiled from |stop) stops delegated bubbling', () => {
    const outer = template('<div><button></button></div>')() as HTMLElement
    document.body.append(outer)
    const outerFn = vi.fn()
    on(outer, 'click', outerFn)
    on(outer.firstChild as Element, 'click', (e: Event) => e.stopPropagation())
    ;(outer.firstChild as HTMLElement).click()
    expect(outerFn).not.toHaveBeenCalled()
  })
  it('listener options (compiled from |capture |passive) attach directly', () => {
    const el = div() as HTMLElement
    const add = vi.spyOn(el, 'addEventListener')
    on(el, 'click', () => {}, { capture: true })
    on(el, 'touchstart', () => {}, { passive: true })
    expect(add.mock.calls.map((c) => [c[0], c[2]])).toEqual([
      ['click', { capture: true }],
      ['touchstart', { passive: true }],
    ])
  })
  it('non-delegatable events (focus, scroll) attach directly', () => {
    const el = div() as HTMLElement
    const add = vi.spyOn(el, 'addEventListener')
    on(el, 'focus', () => {})
    on(el, 'scroll', () => {})
    expect(add.mock.calls.map((c) => c[0])).toEqual(['focus', 'scroll'])
  })
  it('contextmenu and beforeinput attach directly and still fire (D45: a semantic change paid for bytes)', () => {
    const el = div() as HTMLElement
    document.body.append(el)
    const add = vi.spyOn(el, 'addEventListener')
    const seen: string[] = []
    on(el, 'contextmenu', (e) => seen.push(e.type))
    on(el, 'beforeinput', (e) => seen.push(e.type))
    expect(add.mock.calls.map((c) => c[0])).toEqual(['contextmenu', 'beforeinput'])
    el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
    el.dispatchEvent(new Event('beforeinput', { bubbles: true }))
    expect(seen).toEqual(['contextmenu', 'beforeinput'])
  })
  it('skips disabled elements', () => {
    const b = template('<button disabled></button>')() as HTMLButtonElement
    document.body.append(b)
    const fn = vi.fn()
    on(b, 'click', fn)
    b.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(fn).not.toHaveBeenCalled()
  })
})

describe('insert / dynamic', () => {
  it('whole content (no marker): text updates in place in a single text node', () => {
    const s = signal<unknown>('a')
    const el = template('<p></p>')() as Element
    insert(el, s as () => string)
    const t = el.firstChild
    expect(el.childNodes.length).toBe(1)
    s.set('b')
    s.set(3)
    expect(el.textContent).toBe('3')
    expect(el.firstChild).toBe(t)
    expect(el.childNodes.length).toBe(1)
  })
  it('whole content: switches between text and nodes', () => {
    const s = signal<unknown>('a')
    const el = template('<p></p>')() as Element
    insert(el, s as () => string)
    const b = document.createElement('b')
    s.set(b)
    expect(el.innerHTML).toBe('<b></b>')
    s.set(['x', document.createElement('i')])
    expect(el.innerHTML).toBe('x<i></i>')
    s.set(null)
    expect(el.innerHTML).toBe('')
    s.set('back')
    expect(el.innerHTML).toBe('back')
  })
  it('static (non-function) values are inserted once', () => {
    const el = template('<p>a<!>c</p>')() as Element
    insert(el, 'b', el.childNodes[1])
    insert(el, document.createElement('i'))
    expect(el.innerHTML.replace(/<!---->/g, '')).toBe('abc<i></i>')
  })
  it('before a marker: replaces nodes and arrays, removes on null', () => {
    const s = signal<unknown>(null)
    const el = template('<p>x<!>y</p>')() as Element
    insert(el, s as () => Node, el.childNodes[1])
    expect(el.textContent).toBe('xy')
    const b = document.createElement('b')
    s.set(b)
    const inner = () => el.innerHTML.replace(/<!---->/g, '')
    expect(inner()).toBe('x<b></b>y')
    s.set(['1', 2, [document.createElement('i')]])
    expect(inner()).toBe('x12<i></i>y')
    s.set(null)
    expect(inner()).toBe('xy')
  })
  it('dynamic works without a parent element', () => {
    const s = signal('a')
    render(() => ['[', dynamic(s), ']'], document.body)
    expect(html()).toBe('[a]')
    s.set('bc')
    expect(html()).toBe('[bc]')
    s.set('')
    expect(html()).toBe('[]')
  })
})

describe('branch', () => {
  it('switches branches and only rebuilds on index change', () => {
    const n = signal(0)
    const builds = vi.fn()
    const mk = (s: string) => () => {
      builds(s)
      return s
    }
    render(() => branch(() => (n() > 10 ? 0 : n() > 5 ? 1 : 2), [mk('big'), mk('mid'), mk('small')]), document.body)
    expect(html()).toBe('small')
    n.set(1)
    n.set(2)
    expect(builds).toHaveBeenCalledTimes(1)
    n.set(7)
    expect(html()).toBe('mid')
    n.set(20)
    expect(html()).toBe('big')
    expect(builds).toHaveBeenCalledTimes(3)
  })
  it('function content in a branch is reactive', () => {
    const n = signal(1)
    render(() => branch(() => 0, [() => () => 'n=' + n()]), document.body)
    n.set(2)
    expect(html()).toBe('n=2')
  })
  it('-1 renders nothing', () => {
    const on = signal(false)
    render(() => ['a', branch(() => (on() ? 0 : -1), [() => 'b']), 'c'], document.body)
    expect(html()).toBe('ac')
    on.set(true)
    expect(html()).toBe('abc')
  })
  it('disposes the old branch', () => {
    const on = signal(true)
    const fn = vi.fn()
    render(
      () =>
        branch(() => (on() ? 0 : 1), [
          () => {
            onCleanup(fn)
            return 'x'
          },
          () => 'y',
        ]),
      document.body,
    )
    on.set(false)
    expect(fn).toHaveBeenCalledTimes(1)
  })
  it('nests', () => {
    const a = signal(true)
    const b = signal(true)
    render(
      () =>
        branch(() => (a() ? 0 : 1), [
          () => ['[', branch(() => (b() ? 0 : 1), [() => 'b1', () => 'b2']), ']'],
          () => 'no',
        ]),
      document.body,
    )
    expect(html()).toBe('[b1]')
    b.set(false)
    expect(html()).toBe('[b2]')
    a.set(false)
    expect(html()).toBe('no')
    b.set(true)
    a.set(true)
    expect(html()).toBe('[b1]')
  })
  it('inner content never sees state that made its branch go away', () => {
    const user = signal<{ name: string } | null>({ name: 'ada' })
    render(
      () =>
        branch(() => (user() ? 0 : 1), [
          () => {
            const el = div()
            insert(el, () => user()!.name)
            return el
          },
          () => 'anon',
        ]),
      document.body,
    )
    expect(() => user.set(null)).not.toThrow()
    expect(html()).toBe('anon')
  })
  it('works at a component root next to siblings', () => {
    const on = signal(false)
    function C() {
      return [div(), branch(() => (on() ? 0 : -1), [() => template('<b></b>')()]), template('<i></i>')()]
    }
    render(() => component(C, {}), document.body)
    on.set(true)
    expect(html()).toBe('<div> </div><b></b><i></i>')
  })
})

describe('list', () => {
  const rowTpl = template('<li> </li>')
  it('a row that throws is an empty row, its error reported; the list goes on updating', () => {
    const items = signal([1, 2, 3])
    const errors: unknown[] = []
    onError((e) => errors.push((e as Error).message))
    const ul = document.createElement('ul')
    document.body.append(ul)
    let fail = true
    const dispose = render(
      () =>
        list(
          () => items(),
          (x: number) => {
            if (x === 2 && fail) throw new Error('row 2')
            const li = rowTpl() as Element
            li.textContent = '' + x
            return li
          },
        ),
      ul,
    )
    expect([ul.textContent, errors]).toEqual(['13', ['row 2']])
    items.set([1, 2, 3, 4])
    expect(ul.textContent).toBe('134')
    items.set([4, 3])
    expect(ul.textContent).toBe('43')
    fail = false
    items.set([2, 4])
    expect(ul.textContent).toBe('24')
    expect(errors).toEqual(['row 2'])
    dispose()
    onError(() => {})
  })
  it('a row that throws inside {try} shows the catch branch', () => {
    const host = document.createElement('div')
    document.body.append(host)
    render(
      () =>
        tryCatch(
          () => list(() => [1, 2], (x: number) => { if (x === 2) throw new Error('bad'); return document.createTextNode('' + x) }),
          (err) => document.createTextNode('caught ' + err().message),
        ),
      host,
    )
    expect(host.textContent).toBe('caught bad')
  })
  function mount(items: () => readonly any[], key?: (x: any) => unknown) {
    const created = vi.fn()
    const disposed = vi.fn()
    const ul = template('<ul><!></ul>')() as Element
    document.body.append(ul)
    const range = list(
      items,
      (item: any) => {
        created()
        onCleanup(disposed)
        const li = rowTpl() as Element
        insert(li, () => (key ? item().label : item))
        return li
      },
      key,
    )
    ul.replaceChildren(range)
    const texts = () => [...ul.children].map((c) => c.textContent).join(',')
    return { ul, created, disposed, texts }
  }

  it('creates, appends, removes, clears', () => {
    const items = signal(['a', 'b'])
    const { texts, created, disposed } = mount(items)
    expect(texts()).toBe('a,b')
    items.set(['a', 'b', 'c'])
    expect(texts()).toBe('a,b,c')
    expect(created).toHaveBeenCalledTimes(3)
    items.set(['a', 'c'])
    expect(texts()).toBe('a,c')
    expect(disposed).toHaveBeenCalledTimes(1)
    items.set([])
    expect(texts()).toBe('')
    expect(disposed).toHaveBeenCalledTimes(3)
  })
  it('keeps DOM nodes for kept keys and moves minimally (swap)', () => {
    const data = Array.from({ length: 10 }, (_, i) => String(i))
    const items = signal(data)
    const { ul, texts, created } = mount(items)
    const before = [...ul.children]
    const insertSpy = vi.spyOn(ul, 'insertBefore')
    const next = data.slice()
    ;[next[1], next[8]] = [next[8], next[1]]
    items.set(next)
    expect(texts()).toBe(next.join(','))
    expect(created).toHaveBeenCalledTimes(10)
    expect(insertSpy).toHaveBeenCalledTimes(2)
    expect([...ul.children][1]).toBe(before[8])
  })
  it('reverses', () => {
    const data = ['a', 'b', 'c', 'd', 'e']
    const items = signal(data)
    const { texts } = mount(items)
    items.set(data.slice().reverse())
    expect(texts()).toBe('e,d,c,b,a')
  })
  it('replace-all clears fast and rebuilds', () => {
    const items = signal(['a', 'b'])
    const { texts, disposed } = mount(items)
    items.set(['c', 'd'])
    expect(texts()).toBe('c,d')
    expect(disposed).toHaveBeenCalledTimes(2)
  })
  it('random permutations with insertions and removals stay correct (fuzz)', () => {
    let seed = 7
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
    const items = signal<string[]>([])
    const { texts, ul } = mount(items)
    const nodeOf = new Map<string, Element>()
    for (let round = 0; round < 300; round++) {
      const pool = Array.from({ length: 30 }, (_, i) => 'k' + i)
      const next = pool.filter(() => rnd() < 0.6).sort(() => rnd() - 0.5)
      items.set(next)
      expect(texts()).toBe(next.join(','))
      // a key that survives keeps its node
      for (const el of ul.children) {
        const k = el.textContent!
        if (nodeOf.has(k)) expect(nodeOf.get(k)).toBe(el)
      }
      nodeOf.clear()
      for (const el of ul.children) nodeOf.set(el.textContent!, el)
    }
  })
  it('keyed: same key with a new item updates the row instead of re-creating it', () => {
    const items = signal([{ id: 1, label: 'one' }])
    const { texts, created } = mount(items, (x) => x.id)
    items.set([{ id: 1, label: 'uno' }])
    expect(texts()).toBe('uno')
    expect(created).toHaveBeenCalledTimes(1)
  })
  it('provides a reactive index when map declares it', () => {
    const items = signal(['a', 'b', 'c'])
    const ul = template('<ul><!></ul>')() as Element
    document.body.append(ul)
    ul.replaceChildren(
      list(items, (item: string, i: () => number) => {
        const li = rowTpl() as Element
        insert(li, () => i() + item)
        return li
      }),
    )
    items.set(['c', 'a'])
    expect(ul.textContent).toBe('0c1a')
  })
  it('rows may be multi-node and contain blocks', () => {
    const items = signal([1, 2, 3])
    const show = signal(false)
    render(
      () =>
        list(items, (n: number) => [
          String(n),
          branch(() => (show() ? 0 : -1), [() => '!']),
          ';',
        ]),
      document.body,
    )
    expect(html()).toBe('1;2;3;')
    show.set(true)
    expect(html()).toBe('1!;2!;3!;')
    items.set([3, 1, 2])
    expect(html()).toBe('3!;1!;2!;')
    show.set(false)
    items.set([2, 3])
    expect(html()).toBe('2;3;')
  })
  it('works over deep (proxied) arrays mutated in place', () => {
    const todos = deep([{ t: 'a' }, { t: 'b' }])
    render(
      () =>
        list(
          () => todos,
          (x: { t: string }) => {
            const li = rowTpl()
            insert(li, () => x.t)
            return li
          },
        ),
      document.body,
    )
    todos.push({ t: 'c' })
    expect(document.body.textContent).toBe('abc')
    todos[0].t = 'A'
    expect(document.body.textContent).toBe('Abc')
    todos.splice(1, 1)
    expect(document.body.textContent).toBe('Ac')
    todos.reverse()
    expect(document.body.textContent).toBe('cA')
  })
  it('function content in a row is reactive (item, index and outer state)', () => {
    const items = signal([{ id: 1, t: 'a' }, { id: 2, t: 'b' }])
    const suffix = signal('!')
    render(() => list(items, (x: () => { t: string }, i: () => number) => () => `${i()}${x().t}${suffix()} `, (x) => x.id), document.body)
    expect(html()).toBe('0a! 1b! ')
    items.set([{ id: 2, t: 'B' }, { id: 1, t: 'a' }])
    expect(html()).toBe('0B! 1a! ')
    suffix.set('?')
    expect(html()).toBe('0B? 1a? ')
  })
  it('is disposed with its owner', () => {
    const show = signal(true)
    const fn = vi.fn()
    render(
      () =>
        branch(() => (show() ? 0 : -1), [
          () =>
            list(
              () => [1, 2],
              () => {
                onCleanup(fn)
                return div()
              },
            ),
        ]),
      document.body,
    )
    show.set(false)
    expect(fn).toHaveBeenCalledTimes(2)
  })
  it('clear does not disturb siblings outside the list', () => {
    const items = signal(['a', 'b'])
    render(() => ['[', list(items, (x: string) => x), ']'], document.body)
    items.set([])
    expect(html()).toBe('[]')
    items.set(['c'])
    expect(html()).toBe('[c]')
  })
})

describe('tryCatch', () => {
  it('renders the catch branch when setup throws', () => {
    render(
      () =>
        tryCatch(
          () => {
            throw new Error('bad')
          },
          (err) => ['caught: ', dynamic(() => err().message)],
        ),
      document.body,
    )
    expect(html()).toBe('caught: bad')
  })
  it('catches errors from effects later and disposes the try branch', () => {
    const s = signal(0)
    const cleanup = vi.fn()
    render(
      () => [
        '[',
        tryCatch(
          () => {
            onCleanup(cleanup)
            const el = div()
            insert(el, () => {
              if (s() === 1) throw new Error('one')
              return s()
            })
            return el
          },
          (err) => dynamic(() => 'E:' + err().message),
        ),
        ']',
      ],
      document.body,
    )
    expect(html()).toBe('[<div>0</div>]')
    s.set(1)
    expect(html()).toBe('[E:one]')
    expect(cleanup).toHaveBeenCalledTimes(1)
    s.set(2)
    expect(html()).toBe('[E:one]')
  })
  it('catches errors thrown by a nested component', () => {
    function Bad(): Node {
      throw new Error('nested')
    }
    render(() => tryCatch(() => [div(), component(Bad, {}) as Node], () => 'oops'), document.body)
    expect(html()).toBe('oops')
  })
  it('catches errors from effects during initial creation', () => {
    render(
      () =>
        tryCatch(
          () => {
            const el = div()
            insert(el, () => {
              throw new Error('x')
            })
            return el
          },
          () => 'caught',
        ),
      document.body,
    )
    expect(html()).toBe('caught')
  })
  it('uncaught setup errors go to render(…, { onError }), else onError, then console.error', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const local: unknown[] = []
    render(
      () => {
        throw new Error('raw')
      },
      document.body,
      { onError: (e) => local.push((e as Error).message) },
    )
    expect(local).toEqual(['raw'])
    expect(log).not.toHaveBeenCalled()
    const global: unknown[] = []
    onError((e) => global.push((e as Error).message))
    render(() => {
      throw new Error('raw2')
    }, document.body)
    expect(global).toEqual(['raw2'])
    expect(log).toHaveBeenCalledTimes(1)
    onError(() => {})
    log.mockRestore()
  })
  it('event-handler errors are not caught by {try}; they go to onError', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const seen: unknown[] = []
    onError((e) => seen.push((e as Error).message))
    let btn!: HTMLElement
    render(
      () =>
        tryCatch(
          () => {
            btn = div() as HTMLElement
            on(btn, 'click', () => {
              throw new Error('click')
            })
            return btn
          },
          () => 'caught',
        ),
      document.body,
    )
    btn.click()
    expect(seen).toEqual(['click'])
    expect(html()).toBe('<div> </div>')
    onError(() => {})
    log.mockRestore()
  })
  it('mount errors are caught by the nearest {try}', () => {
    function Bad() {
      onMount(() => {
        throw new Error('mount')
      })
      return div()
    }
    render(() => tryCatch(() => component(Bad, {}), (err) => dynamic(() => 'E:' + err().message)), document.body)
    expect(html()).toBe('E:mount')
  })
  it('derived errors are caught via the effect that reads them', () => {
    const s = signal(0)
    const c = computed(() => {
      if (s() === 1) throw new Error('derived')
      return s()
    })
    render(
      () =>
        tryCatch(
          () => {
            const el = div()
            insert(el, c)
            return el
          },
          (err) => dynamic(() => 'E:' + err().message),
        ),
      document.body,
    )
    s.set(1)
    expect(html()).toBe('E:derived')
  })
  it('retry() rebuilds the content', () => {
    const s = signal(1)
    let retry!: () => void
    render(
      () =>
        tryCatch(
          () => {
            if (s() === 1) throw new Error('first')
            return 'ok'
          },
          (_, r) => ((retry = r), 'failed'),
        ),
      document.body,
    )
    expect(html()).toBe('failed')
    s.set(2)
    retry()
    expect(html()).toBe('ok')
  })
  it('an error thrown by the catch content goes to the next boundary out', () => {
    render(
      () =>
        tryCatch(
          () =>
            tryCatch(
              () => {
                throw new Error('inner')
              },
              (err) => {
                throw err()
              },
            ),
          (err) => dynamic(() => 'outer caught ' + err().message),
        ),
      document.body,
    )
    expect(html()).toBe('outer caught inner')
  })
  it('nested boundaries catch innermost first', () => {
    render(
      () =>
        tryCatch(
          () => [
            'a',
            tryCatch(
              () => {
                throw new Error('in')
              },
              () => 'inner',
            ),
          ],
          () => 'outer',
        ),
      document.body,
    )
    expect(html()).toBe('ainner')
  })
})

describe('context through components and blocks', () => {
  it('provide in a parent is visible to children, not siblings', () => {
    const T = Symbol()
    const seen: unknown[] = []
    const Reader = () => (seen.push(inject(T)), div())
    const Provider = () => (provide(T, 'p'), component(Reader, {}))
    render(() => [component(Provider, {}), component(Reader, {})], document.body)
    expect(seen).toEqual(['p', undefined])
  })
  it('flows into block branches and list rows created later', () => {
    const T = Symbol()
    const show = signal(false)
    const seen: unknown[] = []
    function App() {
      provide(T, 'ctx')
      return branch(() => (show() ? 0 : -1), [
        () =>
          list(
            () => [1],
            () => {
              seen.push(inject(T))
              return div()
            },
          ),
      ])
    }
    render(() => component(App, {}), document.body)
    show.set(true)
    expect(seen).toEqual(['ctx'])
  })
})

describe('effects inside DOM', () => {
  it('component effects created in a list row run after the row is mounted', () => {
    const items = signal<number[]>([])
    const log: boolean[] = []
    function Row() {
      const el = div()
      effect(() => void log.push(el.isConnected))
      return el
    }
    render(() => list(items, () => component(Row, {})), document.body)
    items.set([1])
    expect(log).toEqual([true])
  })
})

describe('Portal', () => {
  it('removes what its content became, not only what it first was', async () => {
    const { Portal } = await import('../src/portal')
    const on = signal(false)
    const target = document.createElement('div')
    document.body.append(target)
    const dispose = render(() => Portal({ to: target, children: () => branch(() => (on() ? 0 : -1), [() => template('<p>modal</p>')()]) }) as any, document.createElement('div'))
    on.set(true)
    expect(target.textContent).toBe('modal')
    dispose()
    expect(target.innerHTML).toBe('')
  })
})
