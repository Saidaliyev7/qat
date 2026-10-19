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
import { layout } from '@qat/router'

export { type Expose, type FederateOptions, type ImportMap, type Manifest, type Remote, type Shared, QatFederationError, federate, plan } from './boot'

const Outlet = () => document.createElement('qat-outlet')

/** a remote's exposed module, by the name `federate()` mapped it under: `payments/routes` */
export const expose = <T = any>(name: string, path: string): Promise<T> => import(/* @vite-ignore */ name + path.slice(1))

/**
 * A Qat remote's route table, mounted below this route's prefix (`'/pay/**'`). Its module is
 * fetched on the first visit there, after the route's guards; its pages are split points of the
 * remote's own build.
 * @example '/pay/**': remote('payments', './routes')
 */
export const remote = (name: string, path = './routes') => layout(() => Outlet, () => expose(name, path))
