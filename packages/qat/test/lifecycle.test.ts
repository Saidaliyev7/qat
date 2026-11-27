// @vitest-environment happy-dom
// The lifecycle guarantees of spec §5, one describe per guarantee.
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  branch,
  component,
  effect,
  insert,
  list,
  on,
  onCleanup,
  onMount,
  render,
  signal,
  template,
  watch,
} from '../src'
import { fade, slide, transition } from '../src/transitions'
import { keepBranch } from '../src/keep'

const div = template('<div> </div>')
afterEach(() => {
  document.body.innerHTML = ''
})

describe('§5.1 setup runs exactly once per instance', () => {
  it('state changes never re-invoke the component', () => {
    const count = signal(0)
    const setup = vi.fn()
    function Counter() {
      setup()
      const el = div()
      insert(el, count)
      return el
    }
    render(() => component(Counter, {}), document.body)
    for (let i = 1; i <= 5; i++) count.set(i)
    expect(setup).toHaveBeenCalledTimes(1)
    expect(document.body.textContent).toBe('5')
  })
  it('each instance runs its own setup once', () => {
    const setup = vi.fn()
    const Item = () => (setup(), div())
    render(() => [component(Item, {}), component(Item, {}), component(Item, {})], document.body)
    expect(setup).toHaveBeenCalledTimes(3)
  })
  it('setup is untracked: reading a signal in setup does not subscribe anything', () => {
    const s = signal(0)
    const setup = vi.fn()
    function C() {
      setup(s())
      return div()
    }
    render(() => branch(() => 0, [() => component(C, {})]), document.body)
    s.set(1)
    expect(setup).toHaveBeenCalledTimes(1)
  })
})

describe('§5.2 order: parent setup → children setup → children mount → parent mount', () => {
  it('follows tree order and the parent mount sees children DOM', () => {
    const log: string[] = []
    let childEl!: Element
    function Child(p: { name: string }) {
      log.push('setup ' + p.name)
      const el = div()
      if (p.name === 'a') childEl = el as Element
      onMount(() => log.push('mount ' + p.name))
      return el
    }
    function Parent() {
      log.push('setup parent')
      onMount(() => {
        log.push('mount parent')
        expect(document.body.contains(childEl)).toBe(true)
      })
      const el = div() as Element
      el.append(component(Child, { name: 'a' }), component(Child, { name: 'b' }))
      return el
    }
    render(() => component(Parent, {}), document.body)
    expect(log).toEqual(['setup parent', 'setup a', 'setup b', 'mount a', 'mount b', 'mount parent'])
  })
  it('holds for grandchildren', () => {
    const log: string[] = []
    const Leaf = () => (onMount(() => log.push('leaf')), div())
    const Mid = () => (onMount(() => log.push('mid')), component(Leaf, {}))
    const Top = () => (onMount(() => log.push('top')), component(Mid, {}))
    render(() => component(Top, {}), document.body)
    expect(log).toEqual(['leaf', 'mid', 'top'])
  })
})

describe('§5.3 mount runs synchronously after insertion, before paint', () => {
  it('runs before render() returns, with the node connected', () => {
    let connected = false
    let ran = false
    function C() {
      const el = div()
      onMount(() => {
        ran = true
        connected = el.isConnected
      })
      return el
    }
    render(() => component(C, {}), document.body)
    expect(ran).toBe(true)
    expect(connected).toBe(true)
  })
  it('runs synchronously after a block inserts its branch', () => {
    const show = signal(false)
    const connected: boolean[] = []
    function C() {
      const el = div()
      onMount(() => connected.push(el.isConnected))
      return el
    }
    render(() => branch(() => (show() ? 0 : -1), [() => component(C, {})]), document.body)
    expect(connected).toEqual([])
    show.set(true)
    expect(connected).toEqual([true])
  })
  it('runs synchronously after a list inserts a row', () => {
    const items = signal<number[]>([])
    const connected: boolean[] = []
    function Row() {
      const el = div()
      onMount(() => connected.push(el.isConnected))
      return el
    }
    render(() => list(items, () => component(Row, {})), document.body)
    items.set([1, 2])
    expect(connected).toEqual([true, true])
  })
  it('a returned function is registered as cleanup', () => {
    const show = signal(true)
    const cleanup = vi.fn()
    const C = () => (onMount(() => cleanup), div())
    render(() => branch(() => (show() ? 0 : -1), [() => component(C, {})]), document.body)
    show.set(false)
    expect(cleanup).toHaveBeenCalledTimes(1)
  })
})

describe('§5.4 effect runs once after mount, then on change; cleanup before re-run and on unmount', () => {
  it('orders setup → mount → effect', () => {
    const log: string[] = []
    const s = signal(0)
    const show = signal(true)
    function C() {
      log.push('setup')
      effect(() => {
        const v = s()
        log.push('effect ' + v)
        return () => log.push('cleanup ' + v)
      })
      onMount(() => log.push('mount'))
      return div()
    }
    render(() => branch(() => (show() ? 0 : -1), [() => component(C, {})]), document.body)
    expect(log).toEqual(['setup', 'mount', 'effect 0'])
    s.set(1)
    expect(log).toEqual(['setup', 'mount', 'effect 0', 'cleanup 0', 'effect 1'])
    show.set(false)
    expect(log.at(-1)).toBe('cleanup 1')
    s.set(2)
    expect(log.at(-1)).toBe('cleanup 1')
  })
  it('children effects run after the parent mount (all mounts first)', () => {
    const log: string[] = []
    const Child = () => (effect(() => void log.push('child effect')), onMount(() => log.push('child mount')), div())
    const Parent = () => (onMount(() => log.push('parent mount')), component(Child, {}))
    render(() => component(Parent, {}), document.body)
    expect(log).toEqual(['child mount', 'parent mount', 'child effect'])
  })
  it('sees the latest value even if state changed between setup and mount', () => {
    const seen: number[] = []
    function C() {
      const s = signal(1)
      effect(() => void seen.push(s()))
      s.set(2)
      return div()
    }
    render(() => component(C, {}), document.body)
    expect(seen).toEqual([2])
  })
})

describe('§5.5 watch does not run initially and receives (now, before)', () => {
  it('in a component', () => {
    const s = signal('a')
    const calls: [string, string][] = []
    function C() {
      watch(s, (now, before) => calls.push([now, before]))
      return div()
    }
    render(() => component(C, {}), document.body)
    expect(calls).toEqual([])
    s.set('b')
    expect(calls).toEqual([['b', 'a']])
  })
})

describe('§5.6 there is no component-level update phase', () => {
  it('only the bound node changes; siblings and the root element keep identity', () => {
    const s = signal('x')
    const tpl = template('<section><p>static</p><b> </b></section>')
    let root!: Element
    function C() {
      root = tpl() as Element
      insert(root.lastChild!, s)
      return root
    }
    render(() => component(C, {}), document.body)
    const p = root.firstChild
    s.set('y')
    expect(document.body.querySelector('section')).toBe(root)
    expect(root.firstChild).toBe(p)
    expect(root.textContent).toBe('staticy')
  })
})

describe('§5.7 unmount disposes everything in reverse order', () => {
  it('children before parents, each in reverse registration order', () => {
    const log: string[] = []
    const show = signal(true)
    function Child(p: { n: string }) {
      onCleanup(() => log.push(p.n + '1'))
      onMount(() => () => log.push(p.n + ' mount-cleanup'))
      onCleanup(() => log.push(p.n + '2'))
      return div()
    }
    function Parent() {
      onCleanup(() => log.push('parent'))
      return [component(Child, { n: 'a' }), component(Child, { n: 'b' })]
    }
    render(() => branch(() => (show() ? 0 : -1), [() => component(Parent, {})]), document.body)
    show.set(false)
    expect(log).toEqual(['b mount-cleanup', 'b2', 'b1', 'a mount-cleanup', 'a2', 'a1', 'parent'])
  })
  it('effects and watches stop after unmount', () => {
    const s = signal(0)
    const show = signal(true)
    const e = vi.fn()
    const w = vi.fn()
    function C() {
      effect(() => void e(s()))
      watch(s, w)
      return div()
    }
    render(() => branch(() => (show() ? 0 : -1), [() => component(C, {})]), document.body)
    show.set(false)
    s.set(1)
    expect(e).toHaveBeenCalledTimes(1)
    expect(w).not.toHaveBeenCalled()
  })
  it('aborts in-flight work registered on the owner (what `load` uses)', () => {
    const show = signal(true)
    let ctrl!: AbortController
    function C() {
      ctrl = new AbortController()
      onCleanup(() => ctrl.abort())
      return div()
    }
    render(() => branch(() => (show() ? 0 : -1), [() => component(C, {})]), document.body)
    show.set(false)
    expect(ctrl.signal.aborted).toBe(true)
  })
  it('delegated listeners need no cleanup', () => {
    const show = signal(true)
    const click = vi.fn()
    let btn!: HTMLElement
    function C() {
      btn = div() as HTMLElement
      on(btn, 'click', click)
      return btn
    }
    render(() => branch(() => (show() ? 0 : -1), [() => component(C, {})]), document.body)
    btn.click()
    show.set(false)
    btn.click()
    expect(click).toHaveBeenCalledTimes(1)
  })
  it('render() returns a disposer that unmounts', () => {
    const fn = vi.fn()
    const C = () => (onCleanup(fn), div())
    const unmount = render(() => component(C, {}), document.body)
    unmount()
    expect(fn).toHaveBeenCalled()
    expect(document.body.childNodes.length).toBe(0)
  })
})

describe('§5.8 no async setup', () => {
  it('throws when a component returns a promise', () => {
    async function Bad() {
      return div()
    }
    // (the message was 'async', shortened to pay for bytes, D45/D55: it says what happened and what to do, D354)
    expect(() => component(Bad, {})).toThrow(/a component returned a promise.*load\(\)/)
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    render(() => component(Bad, {}) as unknown as Node, document.body)
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringMatching(/returned a promise/) }))
    log.mockRestore()
  })
})

describe('§5.9 keep preserves the instance', () => {
  it('state, form values and scroll survive switching away and back', () => {
    const tab = signal(0)
    const setup = vi.fn()
    const input = template('<div><input><div style="height:50px;overflow:auto"> </div></div>')
    let count!: ReturnType<typeof signal<number>>
    let inp!: HTMLInputElement
    let scroller!: HTMLElement
    function Form() {
      setup()
      count = signal(0)
      const el = input() as HTMLElement
      inp = el.firstChild as HTMLInputElement
      scroller = el.lastChild as HTMLElement
      insert(scroller, count)
      return el
    }
    render(() => keepBranch(tab, [() => component(Form, {}), () => div()]), document.body)
    count.set(3)
    inp.value = 'typed'
    scroller.scrollTop = 40
    const keptInput = inp
    const savedScroll = scroller.scrollTop
    tab.set(1)
    expect(keptInput.isConnected).toBe(false)
    tab.set(0)
    expect(setup).toHaveBeenCalledTimes(1)
    expect(inp).toBe(keptInput)
    expect(inp.isConnected).toBe(true)
    expect(inp.value).toBe('typed')
    expect(count()).toBe(3)
    expect(scroller.textContent).toBe('3')
    expect(scroller.scrollTop).toBe(savedScroll)
  })
  it('kept instances stay reactive while hidden and are disposed with the block', () => {
    const tab = signal(0)
    const show = signal(true)
    const s = signal('a')
    const cleanup = vi.fn()
    let el!: Node
    function A() {
      el = div()
      insert(el, s)
      onCleanup(cleanup)
      return el
    }
    render(
      () => branch(() => (show() ? 0 : -1), [() => keepBranch(tab, [() => component(A, {}), () => div()])]),
      document.body,
    )
    tab.set(1)
    s.set('b')
    expect(el.textContent).toBe('b')
    show.set(false)
    expect(cleanup).toHaveBeenCalledTimes(1)
  })
  it('without keep, switching back re-creates the instance', () => {
    const tab = signal(0)
    const setup = vi.fn()
    const A = () => (setup(), div())
    render(() => branch(tab, [() => component(A, {}), () => div()]), document.body)
    tab.set(1)
    tab.set(0)
    expect(setup).toHaveBeenCalledTimes(2)
  })
})

describe('§5.10 transitions: enter on insert, leave delays removal', () => {
  function mockAnimate() {
    const anims: { el: Element; keyframes: Keyframe[]; opts: KeyframeAnimationOptions; finish: () => void }[] = []
    ;(Element.prototype as any).animate = function (keyframes: Keyframe[], opts: KeyframeAnimationOptions) {
      const a: any = { onfinish: null, oncancel: null }
      anims.push({ el: this, keyframes, opts, finish: () => a.onfinish?.() })
      return a
    }
    return anims
  }
  afterEach(() => {
    delete (Element.prototype as any).animate
  })
  it('fade: enter runs after insertion; leave keeps the node until the animation ends', () => {
    const anims = mockAnimate()
    const show = signal(false)
    let el!: Element
    function Box() {
      el = div() as Element
      transition(el, fade, { duration: 100 })
      return el
    }
    render(() => branch(() => (show() ? 0 : -1), [() => component(Box, {})]), document.body)
    show.set(true)
    expect(anims).toHaveLength(1)
    expect(anims[0].el.isConnected).toBe(true)
    expect(anims[0].opts.direction).toBe('normal')
    expect(anims[0].opts.duration).toBe(100)
    expect(anims[0].keyframes).toEqual([{ opacity: 0 }, { opacity: 1 }])
    show.set(false)
    expect(anims).toHaveLength(2)
    expect(anims[1].opts.direction).toBe('reverse')
    expect(el.isConnected).toBe(true)
    anims[1].finish()
    expect(el.isConnected).toBe(false)
  })
  it('slide animates height', () => {
    const anims = mockAnimate()
    render(() => {
      const el = div() as Element
      transition(el, slide, { duration: 300 })
      return el
    }, document.body)
    expect(anims[0].keyframes[0]).toMatchObject({ height: 0 })
    expect(anims[0].opts.duration).toBe(300)
  })
  it('list rows with transitions leave before removal', () => {
    const anims = mockAnimate()
    const items = signal([1, 2])
    const els: Element[] = []
    render(
      () =>
        list(items, (n: number) => {
          const el = div() as Element
          el.textContent = String(n)
          els[n] = el
          transition(el, fade)
          return el
        }),
      document.body,
    )
    items.set([1])
    expect(els[2].isConnected).toBe(true)
    anims.at(-1)!.finish()
    expect(els[2].isConnected).toBe(false)
  })
  it('without the Web Animations API, removal is immediate', () => {
    const show = signal(true)
    let el!: Element
    render(
      () =>
        branch(() => (show() ? 0 : -1), [
          () => {
            el = div() as Element
            transition(el, fade)
            return el
          },
        ]),
      document.body,
    )
    show.set(false)
    expect(el.isConnected).toBe(false)
  })
})
