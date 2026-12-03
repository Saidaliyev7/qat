// SPDX-License-Identifier: MIT
/**
 * The request a server pass renders (DESIGN.md §2). A pass is synchronous, so the request being
 * rendered is a module variable: `<Head>`, `load`, components and custom elements report to it.
 */
import type { LoadOptions } from '@qatjs/load'
import type { Resolution } from '@qatjs/router/server'
import type { SNode } from './dom'

/** a load of the request */
export interface LoadRecord {
  options: LoadOptions
  /** its position among the loads of the last pass it was made in: what the browser counts */
  id: number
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
  /** every load the request has made, in any pass, by the component that made it (render.ts `record`) */
  records: Map<string, LoadRecord>
  /** how many loads of the current pass were made at each place: in the source (`at`: the shared cache does not keep one made twice), and in a component (which of them a record is) */
  sites: Map<string, number>
  /** `<Head>` children, in mount order */
  head: SNode[][]
  /** component instances at the top (their parents are not tracked: the router's levels) */
  instances: Instance[]
  stack: Instance[]
  /** scoped CSS registered by `css()` (when not extracted) */
  css: Map<string, string>
  errors: unknown[]
  /** called when a load settles */
  settled?: (id: number) => void
  dispose?: () => void
  /** the forms of the pass, in creation order (their ids), when `@qatjs/server/form` is loaded */
  forms?: any[]
  /** federation (`@qatjs/server/federate`): the remotes rendered by the browser or as fragments, by load position */
  remotes?: { at: number; node: SNode; job?: Promise<unknown> }[]
  /** a load id as the browser will count it (null: left to the browser) */
  ids?: (id: number) => number | null
  /** a form posted without JavaScript: its id, its data, and the errors its handler set */
  sub?: { id: number; data: FormData; errors: Record<string, string>; messages?: Record<string, string>; values?: Record<string, unknown> }
}

/**
 * What the server-only entries plug in. `@qatjs/server/form` (progressive forms): `post` answers a
 * form's native POST, `done` writes the forms' attributes into a pass's markup before it is
 * serialized. `@qatjs/server/federate`: `module` gives a remote route's client module by its loader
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
  return { url, request, route: null, n: 0, loads: [], records: new Map(), sites: new Map(), head: [], instances: [], stack: [], css: new Map(), errors: [] }
}
