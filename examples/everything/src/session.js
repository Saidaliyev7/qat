// What each role may do (@qatjs/policy, policy.json's three roles), and the app's own API, the session
// token a Secret<T> (13.1) revealed only in its authorization header. The role itself is per user:
// the shell holds it (state, from this tab's sessionStorage after mount) and provides the resolver.
import { reveal, secret } from '@qatjs/core/secret'
import { providePolicy } from '@qatjs/policy'

/** policy.json's roles */
export const ROLES = { viewer: ['orders.read'], clerk: ['orders.read', 'orders.move', 'orders.comment', 'log.read'], admin: ['*'] }
/** a resolver for the role `role()` gives */
export const resolverFor = (role) => (p) => {
  const allowed = ROLES[role()] ?? []
  return allowed.includes('*') || allowed.includes(p)
}

// (the default, outside any component: what the route guards ask — this tab's role, a viewer's on
// the server — the shell provides its own, reactive, for what it shows)
providePolicy(resolverFor(() => globalThis.sessionStorage?.getItem('role') ?? 'viewer'))

/** the token this tab's sign-in gave it (read when the first request needs it: the module runs on the server too) */
let token
const session = () => (token ??= secret(globalThis.sessionStorage?.getItem('session') ?? 'demo-session'))
/** the app's own API, the token in its authorization header */
export const api = (path, init = {}) => fetch(path, { ...init, headers: { ...init.headers, authorization: 'Bearer ' + reveal(session()) } })
