// SPDX-License-Identifier: MIT
/**
 * The request a server pass renders (DESIGN.md §2). A pass is synchronous, so the request being
 * rendered is a module variable: `<Head>`, `load`, components and custom elements report to it.
 */
import type { LoadOptions } from '@qat/load'
import type { Resolution } from '@qat/router/server'
import type { SNode } from './dom'

/** a load of the request, by position (its id) */
export interface LoadRecord {
  options: LoadOptions
  /** its request (once started) */
  p?: Promise<unknown>
  /** settled: [data] or [undefined, error] */
  done?: [unknown, unknown?]
  /** 'user': not run on the server */
  user?: boolean
  /** settled after the page was sent (streamed) */
  late?: boolean
}

/** a component instance of the pass (for deferred and static ranges) */
export interface Instance {
  comp: any
  props: any
  /** the load counter at its start and end */
  n0: number
  n1: number
  /** its first and last node, when it returned nodes */
  first?: SNode
  last?: SNode
  kids: Instance[]
}

export interface Context {
  url: URL
  request?: Request
  route: Resolution | null
  /** the route's mode ('static': no user, so `cache: 'user'` loads are left to the browser) */
  mode?: string
  /** load counter of the current pass */
  n: number
  loads: LoadRecord[]
  /** `<Head>` children, in mount order */
  head: SNode[][]
  /** component instances at the top (their parents are not tracked: the router's levels) */
  instances: Instance[]
  stack: Instance[]
  /** scoped CSS registered by `css()` (when not extracted) */
  css: Map<string, string>
  errors: unknown[]
  /** per load: still loading when the last pass ended (its value streams) */
  open?: boolean[]
  /** called when a load settles */
  settled?: (id: number) => void
  dispose?: () => void
}

let cur: Context | null = null
export const current = () => cur
export const setCurrent = (c: Context | null) => ((cur = c), c)

export function context(url: URL, request?: Request): Context {
  return { url, request, route: null, n: 0, loads: [], head: [], instances: [], stack: [], css: new Map(), errors: [] }
}
