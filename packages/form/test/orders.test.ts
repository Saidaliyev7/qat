// @vitest-environment happy-dom
// @qatjs/form/offline under every order of the same events (D370): explore() drives a form that
// sends itself — a submission, the network going and coming back, each request answered or failed
// (a network error) in any order, the unmount at any point. After each step: nothing reaches the
// server twice, submissions reach it in the order made, the form is told of each once and of no
// replay after its unmount, and what it says is queued is what waits. Each run has the module afresh (its
// replays are one chain per page: a request a run left unanswered would hold the next run's).
import * as outer from '@qatjs/core'
import { invariant } from '@qatjs/core/invariant'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { explore, label, replay } from '../../test/src/explore.js'
import type { QueueAdapter, Queued } from '../src/offline'

// (a search of every order is counted, not timed: the time is the machine's, and a run beside
// many others took longer than a test is given)
vi.setConfig({ testTimeout: 60_000 })

const memory = (): QueueAdapter & { items: Queued[] } => {
  let id = 0
  const items: Queued[] = []
  return {
    items,
    add: async (item) => void items.push({ ...item, id: ++id }),
    all: async () => items.map((i) => ({ ...i })),
    delete: async (n) => void items.splice(items.findIndex((i) => i.id === n), 1),
  }
}
/** the run that is on: its network, its queue, what its server took */
let stuck = false
let online = true
let queue = memory()
let took: (msg: string) => void = () => {}
const answers = { 'fetch POST /api/messages': (args: any[]) => (took(JSON.parse(args[1].body).msg), { ok: true }) }

beforeEach(() => void vi.spyOn(navigator, 'onLine', 'get').mockImplementation(() => online))
afterEach(() => vi.restoreAllMocks())

const button = (name: string, on: () => unknown) => {
  const b = document.createElement('button')
  b.className = name
  b.textContent = name
  b.addEventListener('click', () => void on())
  return b
}
/** the component, with the module and the core of this run (`slow`: the queue's add is a call the explorer answers) */
const target = {
  load: async () => {
    vi.resetModules()
    const core = await import('@qatjs/core')
    const { form } = await import('../src/offline')
    // (before the explorer takes the queue's calls as its own, when a test asks it to)
    online = true
    queue = memory()
    return function Messages() {
      const el = document.createElement('div')
      // (this run's core owns the form; the explorer's own unmounts it)
      const dispose = core.root((d) => {
        const accepted = core.signal<string[]>([])
        const told = core.signal<string[]>([])
        const out = core.signal(0)
        took = (msg) => accepted.set([...core.untrack(accepted), msg])
        let mounted = true
        let late = 0
        // (the submissions whose own request was out when the form went)
        let direct = 0
        const f = form({ msg: { required: true } }, { action: '/api/messages', offline: true, queue, onSubmitted: (_r, v) => (mounted ? told.set([...core.untrack(told), v.msg]) : late++), onFailed: () => (mounted ? 0 : late++) })
        const input = document.createElement('input')
        input.name = 'msg'
        f.field('msg')(input)
        // (the requests out: what is queued is compared with what waits only when none is)
        const fetched = globalThis.fetch
        globalThis.fetch = ((...a: Parameters<typeof fetch>) => (out.set(core.untrack(out) + 1), fetched(...a).finally(() => out.set(core.untrack(out) - 1)))) as typeof fetch
        core.onCleanup(() => ((mounted = false), (direct = f.submitting ? 1 : 0), (globalThis.fetch = fetched)))
        let n = 0
        const net = core.signal(true)
        const pre = document.createElement('pre')
        core.effect(() => void (pre.textContent = JSON.stringify([accepted(), told(), f.queued, f.submitting, net(), out()])))
        el.append(
          button('send', () => {
            if (f.submitting) return
            input.value = String(++n)
            input.dispatchEvent(new Event('input'))
            f.submit()().catch(() => {})
          }),
          button('offline', () => ((online = false), net.set(false))),
          button('online', () => ((online = true), net.set(true), dispatchEvent(new Event('online')))),
          pre,
        )
        const nums = () => accepted().map(Number)
        invariant(() => new Set(accepted()).size === accepted().length, 'nothing reaches the server twice', 'form Messages')
        invariant(() => nums().every((x, i) => i === 0 || nums()[i - 1] < x), 'submissions reach the server in the order made', 'form Messages')
        invariant(() => new Set(told()).size === told().length && told().every((m) => accepted().includes(m)), 'the form is told of each submission the server took, once', 'form Messages')
        // (a submission sent before the unmount and answered after it is still said to onSubmitted — the
        // handler's own await, as written; only what a replay sends is not: `direct` tells them apart)
        invariant(() => late <= direct, 'after the unmount the form is told nothing of a replay', 'form Messages')
        invariant(() => !mounted || out() > 0 || f.submitting || f.queued === queue.items.length, 'with no request out, what the form says is queued is what waits', 'form Messages')
        // (asked for by a test: what waits is sent once the network is there — or something is still on its way)
        if (stuck) invariant(() => !mounted || !net() || out() > 0 || f.submitting || queue.items.length === 0, 'with the network there, nothing waits in the queue with no request out', 'form Messages')
        return d
      })
      outer.onCleanup(dispose)
      return el
    }
  },
}
const options = { answers, inputs: { 'input[name="msg"]': [] as unknown[] } }
const found = (r: Awaited<ReturnType<typeof explore>>) => r.findings.map((f) => `${f.message}: ${f.sequence.map(label).join(' → ')}`)

describe('form/offline: every order of a submission, the network, the answers and the unmount', () => {
  it('nothing twice, in the order made, the form told once and not after its unmount, the count what waits', async () => {
    const r = await explore(target, { ...options, depth: 5, walks: 300 })
    if (process.env.QAT_ORDERS) console.log(`explore (offline): ${r.stats.sequences} sequences, ${r.stats.states} states, ${r.stats.walks} walks${r.stats.capped ? `, capped: ${r.stats.capped}` : ''}`)
    expect(found(r)).toEqual([])
    expect(r.rules).toHaveLength(5)
  }, 30_000)
  it('and with a queue that takes its time to add (IndexedDB): the same rules', async () => {
    const r = await explore(target, { ...options, mock: () => ({ queue }), only: { queue: ['add'] }, through: true, depth: 5, walks: 300 })
    if (process.env.QAT_ORDERS) console.log(`explore (offline, slow queue): ${r.stats.sequences} sequences, ${r.stats.states} states, ${r.stats.walks} walks${r.stats.capped ? `, capped: ${r.stats.capped}` : ''}`)
    expect(found(r)).toEqual([])
  }, 30_000)
  // (not fixed, D370: the queue is replayed on the `online` event, at a form's start and by the next submission — nothing
  // else. A retry of its own is a timer the entry does not have, and its 2,530 B have 2 to spare: the owner's to decide)
  const slow = { ...options, mock: () => ({ queue }), only: { queue: ['add'] }, through: true }
  const click = (name: string) => ({ kind: 'event', event: 'click', target: 'button.' + name })
  const waits = async (steps: object[]) => {
    stuck = true
    return replay(target, { steps: steps as any }, slow).finally(() => (stuck = false))
  }
  it.fails('a submission whose request fails while the browser says it is online is sent again without another event (it waits for the next `online`, submission or reload)', async () => {
    expect(await waits([click('send'), { kind: 'response', load: 'fetch POST /api/messages', outcome: 'error', nth: 0 }, { kind: 'response', load: 'queue.add', outcome: 'ok', nth: 0 }])).toEqual({ broken: [], skipped: [] })
  })
  it.fails('a submission made offline that reaches the queue after the network came back is sent (the replay had read the queue before it was in)', async () => {
    expect(await waits([click('offline'), click('send'), click('online'), { kind: 'response', load: 'queue.add', outcome: 'ok', nth: 0 }])).toEqual({ broken: [], skipped: [] })
  })
})
