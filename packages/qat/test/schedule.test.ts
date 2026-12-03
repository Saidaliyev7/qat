// @vitest-environment happy-dom
// Fix prompt B8: defer, transition, chunked.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { component, computed, effect, list, onCleanup, onMount, root, signal, template } from '../src'
import { deep } from '../src/deep'
import { chunked, defer, hold, transition } from '../src/schedule'

/** a controllable scheduler.postTask: tasks run only when the test says so */
let tasks: (() => void)[] = []
let priorities: string[] = []
beforeEach(() => {
  tasks = []
  priorities = []
  ;(globalThis as any).scheduler = { postTask: (f: () => void, o: { priority: string }) => (priorities.push(o.priority), tasks.push(f)) }
})
afterEach(() => delete (globalThis as any).scheduler)
const runTasks = () => {
  while (tasks.length) tasks.shift()!()
}

describe('defer', () => {
  it('writes are held back: readers see old values until the background flush', async () => {
    const a = signal(1)
    const b = signal('x')
    const twice = computed(() => a() * 2)
    const seen: number[] = []
    root(() => effect(() => void seen.push(a())))
    const done = defer(() => {
      a.set(2)
      b.set('y')
    })
    expect([a(), b(), twice(), seen]).toEqual([1, 'x', 2, [1]])
    expect(priorities).toEqual(['background'])
    runTasks()
    await done
    expect([a(), b(), twice(), seen]).toEqual([2, 'y', 4, [1, 2]])
  })
  it('flushes in slices of ≤ 8 ms, yielding between them', async () => {
    const sigs = Array.from({ length: 50 }, () => signal(0))
    let t = 0
    const now = performance.now
    performance.now = () => t++ // every clock read is 1 ms later
    try {
      const done = defer(() => sigs.forEach((s) => s.set(1)))
      tasks.shift()!()
      const first = sigs.filter((s) => s() === 1).length
      expect(first).toBeGreaterThan(0)
      expect(first).toBeLessThanOrEqual(8)
      expect(tasks.length).toBe(1) // the next slice is scheduled, not run
      runTasks()
      await done
      expect(sigs.every((s) => s() === 1)).toBe(true)
    } finally {
      performance.now = now
    }
  })
  it('falls back to requestIdleCallback, then setTimeout', async () => {
    delete (globalThis as any).scheduler
    const s = signal(0)
    await defer(() => s.set(5))
    expect(s()).toBe(5)
  })
})

describe('transition', () => {
  it('pending is true until the writes are committed, in one batch', async () => {
    const n = signal(0)
    const runs: number[] = []
    root(() => effect(() => void runs.push(n())))
    expect(transition.pending()).toBe(false)
    const done = transition(() => {
      n.set(1)
      n.set(2)
    })
    expect([transition.pending(), n()]).toEqual([true, 0])
    runTasks()
    await done
    expect([transition.pending(), n(), runs]).toEqual([false, 2, [0, 2]])
  })
})

describe('chunked', () => {
  it('renders the first chunk now and the rest in background tasks', () => {
    const rows = signal(Array.from({ length: 1000 }, (_, i) => i))
    const tpl = template('<li></li>')
    const ul = document.createElement('ul')
    root(() => ul.append(list(() => chunked(rows(), 300), () => tpl()) as Node))
    expect(ul.children.length).toBe(300)
    tasks.shift()!()
    expect(ul.children.length).toBe(600)
    runTasks()
    expect(ul.children.length).toBe(1000)
  })
  it('rows added to a list once shown whole are grown to as well (D367)', () => {
    const xs = deep([1, 2])
    let seen: number[] = []
    root(() => effect(() => void (seen = [...chunked(xs, 1)])))
    runTasks()
    expect(seen).toEqual([1, 2])
    xs.push(3)
    runTasks()
    expect(seen).toEqual([1, 2, 3])
  })
  it('a list no longer than one chunk is returned as is', () => {
    const xs = [1, 2]
    expect(chunked(xs, 10)).toBe(xs)
  })
})

describe('hold (the detached build)', () => {
  it('setup and bindings run now; mount hooks and effects wait for the commit, children first', () => {
    const log: string[] = []
    const n = signal(1)
    const Child = () => (onMount(() => void log.push('child mount')), template('<i>c</i>')())
    const Page = () => {
      log.push('setup')
      onMount(() => void log.push('page mount'))
      effect(() => void log.push('effect ' + n()))
      onCleanup(() => log.push('cleanup'))
      const p = template('<p></p>')() as Element
      p.append(component(Child, {}) as Node)
      return p
    }
    let stop!: () => void
    const [node, commit] = root((d) => ((stop = d), hold(() => component(Page, {}))))
    expect(log).toEqual(['setup'])
    expect((node as Element).outerHTML).toBe('<p><i>c</i></p>')
    commit()
    expect(log).toEqual(['setup', 'child mount', 'page mount', 'effect 1'])
    n.set(2)
    expect(log.at(-1)).toBe('effect 2')
    stop()
    expect(log.at(-1)).toBe('cleanup')
  })
  it('an abandoned build is disposed without its mount hooks or effects ever running', () => {
    const log: string[] = []
    root((d) => {
      hold(() => component(() => (onMount(() => void log.push('mount')), effect(() => void log.push('effect')), onCleanup(() => log.push('cleanup')), template('<p></p>')()), {}))
      d()
    })
    expect(log).toEqual(['cleanup'])
  })
})
