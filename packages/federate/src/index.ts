// SPDX-License-Identifier: MIT
/**
 * `@qat/federate` (main spec §8): federation without a build step. `federate()` (the boot, see
 * ./boot.ts) runs before the app; then a Qat remote's routes mount with `remote()` in the route
 * table, and any exposed module loads with `expose()`.
 *
 *   export default router({
 *     '/pay/**': remote('payments', './routes'),
 *     '/admin/**': guard(() => isAdmin(), remote('admin', './routes'), { redirect: '/' }),
 *   })
 */
import { inject, insert, provide } from 'qat'
import { layout } from '@qat/router'

export { type Expose, type FederateOptions, type ImportMap, type Manifest, type Remote, type Shared, QatFederationError, federate, plan } from './boot'

/**
 * What the shell gives its remotes (`federate({ env })`): `const env = inject(ShellEnv)` in a remote
 * route (`inject<ShellEnvValues>(ShellEnv)` for its type). A global symbol, so a remote's own copy
 * of this package names the same token.
 */
export const ShellEnv = Symbol.for('qat.shell-env')
/** the values a remote reads with `inject(ShellEnv)`: the names the shell's `env` lists */
export type ShellEnvValues = Readonly<Record<string, string | boolean | undefined>>

/** a remote's routes render here; what the shell passes is provided to them */
const Outlet = () => {
  provide(ShellEnv, (globalThis as any).__qat_shell_env ?? {})
  // (as a compiled <qat-outlet> does: the level the router provides below this one)
  const el = document.createElement('qat-outlet')
  insert(el, inject(Symbol.for('qat.outlet')) as any)
  return el
}

/** a remote's exposed module, by the name `federate()` mapped it under: `payments/routes` */
export const expose = <T = any>(name: string, path: string): Promise<T> => import(/* @vite-ignore */ name + path.slice(1))

/**
 * A Qat remote's route table, mounted below this route's prefix (`'/pay/**'`). Its module is
 * fetched on the first visit there, after the route's guards; its pages are split points of the
 * remote's own build.
 * @example '/pay/**': remote('payments', './routes')
 */
export const remote = (name: string, path = './routes') => layout(() => Outlet, () => expose(name, path))
