// SPDX-License-Identifier: MIT
/**
 * The server side of `@qatjs/resume`'s compile targets (a server build resolves `@qatjs/resume` here):
 * `component` records each instance (its nodes and load positions, for deferred and static
 * ranges); `route` and `routeLoad` tag a route table's loaders with their numbers.
 */
import { component as create } from '@qatjs/core'
import { type Instance, current } from './context'
import { FRAGMENT, type SNode } from './dom'

/** the nodes a component returned, or null when they are not all nodes yet (text, a function) */
function nodesOf(r: any, out: SNode[] = []): SNode[] | null {
  if (r == null || typeof r === 'boolean') return out
  if (Array.isArray(r)) {
    for (const x of r) if (!nodesOf(x, out)) return null
    return out
  }
  if (r instanceof Object && 'nodeType' in r) {
    if (r.nodeType === FRAGMENT) out.push(...r.childNodes)
    else out.push(r)
    return out
  }
  return null
}

export function component<P, R>(Comp: (props: P) => R, props: P): R {
  const ctx = current()
  if (!ctx) return create(Comp, props)
  const inst: Instance = { comp: Comp, props, n0: ctx.n, n1: 0, kids: [] }
  ;(ctx.stack[ctx.stack.length - 1]?.kids ?? ctx.instances).push(inst)
  ctx.stack.push(inst)
  let r: R
  try {
    r = create(Comp, props)
  } finally {
    ctx.stack.pop()
  }
  inst.n1 = ctx.n
  const nodes = nodesOf(r)
  if (nodes?.length) (inst.first = nodes[0]), (inst.last = nodes[nodes.length - 1])
  return r
}

/** (a build that resumes imports `<Portal>` from @qatjs/resume: on the server it renders nothing) */
export { Portal } from './stubs'
export const route = <T extends () => unknown>(n: number, loader: T): T => Object.assign(() => loader(), { qn: n }) as unknown as T
export const routeLoad = <T>(_n: number, load: T): T => load
/** `@qatjs/resume/delta`'s router hook: nothing to do on the server */
export const app = <T>(r: T): T => r
