// SPDX-License-Identifier: MIT
/**
 * `@qatjs/resume/later`: prioritized resume (`page(p, { resume: ['#search'] })`) and island mode. A
 * build whose pages use them compiles `<Comp … />` to this `component`: a component the server left
 * for later (`<!--q:a:b-->`) is claimed without running its setup now, and resumes in an idle slice
 * (≤ 8 ms, B8's task), in document order, under the same owner; events on it are queued and replayed
 * once it has; a static one (`<!--q:a:b:s-->`, island mode) never runs.
 */
import { component as create, getOwner, runWithOwner } from '@qatjs/core'
import { H, claimingNow, drop, frag, isC, mine, pass, peek, replay, run, setLoads, take } from './claim'

type N = any
/** a component left for later: its nodes, owner, and the load counter at its start */
const later: { c: any; p: any; o: any; k: N[]; a: number }[] = []
const W: any = self
const task = (f: () => void) => (W.scheduler?.postTask ? W.scheduler.postTask(f, { priority: 'background' }) : (W.requestIdleCallback ?? setTimeout)(f))

// not resumed yet: inside a component left for later
H.b = (t) => later.some((l) => l.k.some((n) => n.contains(t)))
H.e = () => {
  const slice = () => {
    for (const t = performance.now() + 8; later.length && performance.now() < t; replay()) {
      const l = later.shift()!
      if (l.k[0].isConnected) {
        for (const n of l.k) for (const b of n.querySelectorAll ? [n, ...n.querySelectorAll('[aria-busy]')] : []) b.removeAttribute('aria-busy')
        runWithOwner(l.o, () => pass(l.k, l.a, () => create(l.c, l.p)))
      }
    }
    later.length && task(slice)
  }
  later.length && task(slice)
}

export function component<P, R>(Comp: (props: P) => R, props: P): R {
  const n = claimingNow() && peek()
  if (!isC(n) || !n.data.startsWith('q:')) return create(Comp, props)
  const [, a, b, s] = n.data.split(':')
  const k: N[] = []
  let e = n.nextSibling
  for (; e && !isC(e, '/q'); e = e.nextSibling) k.push(e)
  take(n)
  run().n = e?.nextSibling
  drop(n, e)
  setLoads(+b)
  if (!s) later.push({ c: Comp, p: props, o: getOwner(), k, a: +a })
  for (const x of k) mine.add(x)
  return k.length == 1 ? k[0] : frag(k)
}
