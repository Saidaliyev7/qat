// SPDX-License-Identifier: MIT
/**
 * `@qatjs/server` (Phase 7a): server rendering for Qat. A string renderer over light DOM-shaped
 * nodes, a per-request pass, streaming, the per-signal cache, and the adapter interface
 * `(request: Request) => Promise<Response>`. Server-only code: nothing here ships to the browser.
 * See DESIGN.md.
 *
 * @example
 *   import routes from './routes.js'
 *   import { createHandler } from '@qatjs/server'
 *   import { listen, serveStatic } from '@qatjs/server/node'
 *   listen(createHandler({ app: routes, template, assets: serveStatic('dist') }), 3000)
 */
import { current } from './context'

export { string, container } from './renderer'
export { SNode, parse, serialize, matches } from './dom'
export { pass, renderApp, markRanges, stateOf } from './render'
export { context, type Context, type LoadRecord, type Instance } from './context'
export { createHandler, renderPage, type Handler, type HandlerOptions, type Mode } from './handler'
export { page as pageHTML, BOOT, buildOf, dataChunk } from './document'
export { lifetime, store as serverCache, dump as dumpCache, restore as restoreCache } from './cache'
export { winners as headWinners } from './head'

/** the request being rendered (call it in setup: a load's function runs after the pass) */
export const request = (): Request | undefined => current()?.request
