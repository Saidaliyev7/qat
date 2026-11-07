// Who is using the shop, and what they may do (@qatjs/policy): the role a signal (sessionStorage,
// default customer), the resolver reading it, so `{if (can(…))}` follows a change of role. The
// roles are policy.json's; this is the app's own auth, any backend would fit the same resolver.
import { signal } from '@qatjs/core'
import { secret } from '@qatjs/core/secret'
import { providePolicy } from '@qatjs/policy'

/** what each role may do (policy.json's roles) */
export const ROLES = { customer: ['orders.place'], staff: ['orders.place', 'orders.cancel', 'products.edit'], admin: ['*'] }

export const role = signal(globalThis.sessionStorage?.getItem('role') ?? 'customer')

/** the resolver every can() asks (provided outside any owner: the default for the whole app) */
export const resolver = providePolicy((p) => {
  const allowed = ROLES[role()] ?? []
  return allowed.includes('*') || allowed.includes(p)
})

/**
 * the session token the shop's backend gave this tab (13.1: a secret — it goes only to the shop's
 * own API, revealed there in its authorization header, src/backend.js)
 */
export const token = secret(globalThis.sessionStorage?.getItem('session') ?? 'guest')
