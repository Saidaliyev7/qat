// SPDX-License-Identifier: MIT
/**
 * `@qatjs/resume` (Phase 7a): the browser side of server rendering. Resume, never hydrate: setup runs
 * again, but every node the server wrote is **claimed** instead of cloned (packages/server/DESIGN.md
 * §5). Only signal values cross the wire: the loads' results, the route data, the chain's modules.
 * A resumable build imports this module first; without server state on the page it does nothing.
 *
 * Opt-in entries, imported by the build only where they are used: `@qatjs/resume/later` (prioritized
 * resume and island mode: components left for later) and `@qatjs/resume/element` (Declarative Shadow
 * DOM for `define(…, { shadow: true })`).
 */
export { Portal, route, routeLoad } from './claim'
