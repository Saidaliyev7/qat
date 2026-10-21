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
  /** the forms of the pass, in creation order (their ids), when `@qat/server/form` is loaded */
  forms?: any[]
  /** federation (`@qat/server/federate`): the remotes rendered by the browser or as fragments, by load position */
  remotes?: { at: number; node: SNode; job?: Promise<unknown> }[]
  /** a load id as the browser will count it (null: left to the browser) */
  ids?: (id: number) => number | null
  /** a form posted without JavaScript: its id, its data, and the errors its handler set */
  sub?: { id: number; data: FormData; errors: Record<string, string>; messages?: Record<string, string>; values?: Record<string, unknown> }
}

/**
 * What the server-only entries plug in. `@qat/server/form` (progressive forms): `post` answers a
 * form's native POST, `done` writes the forms' attributes into a pass's markup before it is
 * serialized. `@qat/server/federate`: `module` gives a remote route's client module by its loader
 * number, `remotes` waits for the remotes' fragments once the pass is over, `state` adds their state.
 */
export const ext: {
  post?: (request: Request, url: URL, render: (sub?: Context['sub']) => Promise<Response>, pass: (ctx: Context) => Promise<unknown>) => Promise<Response>
  done?: (ctx: Context) => void
  module?: (n: number | string) => { file: string; imports?: string[]; css?: string[] } | undefined
  remotes?: (ctx: Context) => Promise<void>
  state?: (ctx: Context, state: { l: Record<number, unknown>; p: number[]; d: Record<string | number, unknown>; m: [number | string, string][] }, css: string[]) => void
} = {}

let cur: Context | null = null
export const current = () => cur
export const setCurrent = (c: Context | null) => ((cur = c), c)

export function context(url: URL, request?: Request): Context {
  return { url, request, route: null, n: 0, loads: [], head: [], instances: [], stack: [], css: new Map(), errors: [] }
}
