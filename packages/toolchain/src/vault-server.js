// The app's vault endpoint (Phase 13.2, D319), by convention: `server/vault.js`, whose default
// export is `vault({ owner, store })` from `@qatjs/server/vault` — the app's own auth decides whose
// records a request reads. `qatjs dev` and `qatjs preview` serve it at `/__qat/vault/`. Without the
// file, `qatjs dev` keeps one developer's records in node_modules/.qat/vault (owner `dev`: a dev
// server has one user); `qatjs preview` and a deployment have none, and a vault stays on its device.
import { existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { fromResponse, toRequest } from './live-server.js'

/** @type {Map<string, { at: number, handler: any }>} */
const handlers = new Map()

/** the app's vault endpoint (`dev`: the developer's own when the app has no server/vault.js), or null */
export async function vaultEndpoint(/** @type {string} */ root, { dev = false } = {}) {
  const file = join(root, 'server/vault.js')
  if (!existsSync(file)) {
    if (!dev) return null
    const key = root + '#dev'
    if (!handlers.has(key)) {
      const { file: files, vault } = await import('@qatjs/server/vault')
      handlers.set(key, { at: 0, handler: vault({ owner: () => 'dev', store: files(join(root, 'node_modules/.qat/vault')) }) })
    }
    return handlers.get(key)?.handler
  }
  const at = statSync(file).mtimeMs
  const had = handlers.get(file)
  if (had?.at === at) return had.handler
  const handler = (await import(pathToFileURL(file).href + '?t=' + at)).default
  if (!handler || typeof handler.handle !== 'function') throw new Error(`server/vault.js: its default export must be vault({ owner, store }) from @qatjs/server/vault`)
  handlers.set(file, { at, handler })
  return handler
}

/** serve `/__qat/vault/…`; false when the app has no endpoint */
export async function serveVault(/** @type {string} */ root, /** @type {any} */ req, /** @type {any} */ res, /** @type {string} */ origin, { dev = false } = {}) {
  const h = await vaultEndpoint(root, { dev })
  const r = h && (await h.handle(await toRequest(req, origin)))
  if (!r) return false
  await fromResponse(r, res)
  return true
}
