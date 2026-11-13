// SPDX-License-Identifier: MIT
/**
 * Compile-time permissions (Phase 9a B3, additions §6.4). `policy.json` declares the permissions
 * (or `qatjs api` takes them from the OpenAPI security schemes); `can('orders.cancel')` is typed
 * against them (policy.d.ts, written by `qatjs dev` and `qatjs check`) and an unknown name is a compile
 * error, QX-POLICY-UNKNOWN, with the nearest declared one. What a user may do is the app's: a
 * resolver, provided, so any auth backend fits — a role table, a token's scopes, a server call
 * cached in a signal. A resolver that reads signals makes `{if (can(…))}` reactive.
 *
 * @example
 * // app.qx
 * providePolicy((p) => session.scopes.includes(p))
 * // anywhere below
 * {if (can('orders.cancel'))}<button on:click={cancel}>Cancel</button>{/if}
 */
import { inject, provide } from '@qatjs/core'

/** the declared permissions: policy.d.ts adds one key per permission */
// eslint-disable-next-line @typescript-eslint/no-empty-object-type -- an interface for declaration merging
export interface Permissions {}
/** a declared permission (any string until policy.d.ts declares some) */
export type Permission = keyof Permissions extends never ? string : keyof Permissions & string
/** what a user may do: true to allow */
export type Resolver = (permission: Permission) => boolean

const KEY = Symbol.for('qat.policy')
/**
 * the last resolver provided: for code that runs outside the owner tree (a handler, a timer). In the
 * browser only: a server renders many users at once, and there the last one provided is another
 * request's — outside its owner tree, `can()` on a server says no.
 */
let last: Resolver | undefined

/** provide the resolver to everything below (and, in the browser, to code outside any owner: the last one provided) */
export function providePolicy(resolver: Resolver): Resolver {
  if ((globalThis as any).document) last = resolver
  return provide(KEY, resolver)
}

/** may the current user do `permission`? (no resolver provided: no) */
export function can(permission: Permission): boolean {
  return !!(inject<Resolver | undefined>(KEY) ?? last)?.(permission)
}
