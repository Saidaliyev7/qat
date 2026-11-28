// SPDX-License-Identifier: MIT
/**
 * `@qatjs/federate` (main spec §8): federation without a build step. `federate()` (the boot, see
 * ./boot.ts) runs before the app; then a Qat remote's routes mount with `remote()` in the route
 * table, and any exposed module loads with `expose()`.
 *
 *   export default router({
 *     '/pay/**': remote('payments', './routes'),
 *     '/admin/**': guard(() => isAdmin(), remote('admin', './routes'), { redirect: '/' }),
 *   })
 */
import { inject, insert, provide, template } from '@qatjs/core'
import { layout } from '@qatjs/router'

import { specifier } from './boot'

export { type Expose, type FederateOptions, type ImportMap, type Manifest, type Remote, type Shared, QatFederationError, federate, plan } from './boot'

/**
 * What the shell gives its remotes (`federate({ env })`): `const env = inject(ShellEnv)` in a remote
 * route (`inject<ShellEnvValues>(ShellEnv)` for its type). A global symbol, so a remote's own copy
 * of this package names the same token.
 */
export const ShellEnv = Symbol.for('qat.shell-env')
/** the values a remote reads with `inject(ShellEnv)`: the names the shell's `env` lists */
export type ShellEnvValues = Readonly<Record<string, string | boolean | undefined>>

/** (a template, so a server-rendered outlet is claimed on resume) */
const T = template('<qat-outlet></qat-outlet>')
/** a remote's routes render here; what the shell passes is provided to them */
const Outlet = () => {
  provide(ShellEnv, (globalThis as any).__qat_shell_env ?? {})
  // (as a compiled <qat-outlet> does: the level the router provides below this one)
  const el = T()
  insert(el, inject(Symbol.for('qat.outlet')) as any)
  return el
}

/** how the shell's server renders a remote's routes (`@qatjs/server/federate`; ignored in the browser) */
export interface RemoteOptions {
  /**
   * `'import'`: the shell's server imports the remote's server entry (its qat.json `server`) and
   * renders it in its own pass; `'fragment'`: it asks the remote's own server for the HTML
   * (`fragment` in its qat.json). Either way the browser resumes it. Without `ssr` the remote's
   * routes render in the browser only.
   */
  ssr?: 'import' | 'fragment'
  /** the longest the shell's server waits for the remote (ms, default 1000); then the browser renders it */
  timeout?: number
}

/** a remote's exposed module, by the name `federate()` mapped it under: `payments/routes` */
export const expose = <T = any>(name: string, path: string): Promise<T> => import(/* @vite-ignore */ specifier(name, path))

/**
 * A Qat remote's route table, mounted below this route's prefix (`'/pay/**'`). Its module is
 * fetched on the first visit there, after the route's guards; its pages are split points of the
 * remote's own build. `options.ssr` renders it on the shell's server (see `RemoteOptions`).
 * @example '/pay/**': remote('payments', './routes')
 * @example '/pay/**': remote('payments', './routes', { ssr: 'import' })
 */
export const remote = (name: string, path = './routes', _options?: RemoteOptions, wrap = (_n: number, f: () => Promise<any>) => f) =>
  // (`wrap`: a resumable build's route wrapper, added by the compiler — resume waits for the table)
  layout(() => Outlet, wrap(0, () => expose(name, path)))
