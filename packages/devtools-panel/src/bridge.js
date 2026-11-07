// SPDX-License-Identifier: MIT
// The two ways the panel reaches the page's agent: directly (the drawer runs in the page) or
// through `chrome.devtools.inspectedWindow.eval` (the extension's panel). Both carry JSON only,
// except that in the page an Element can be passed as itself.

/** @typedef {import('./panel.js').Bridge} Bridge */

/**
 * In the page: the agent's methods are called directly.
 * @param {any} agent `globalThis.__qat_devtools_agent`
 * @param {{ pick?: () => Promise<Element | null>, base?: string }} [o]
 *   `base`: where the app is served from (a build under `--base`); the dev server's paths are at /
 * @returns {Bridge}
 */
export function pageBridge(agent, { pick, base = '/' } = {}) {
  return {
    kind: 'page',
    call: async (method, ...args) => agent.call(method, ...args),
    explain: async (target) => agent.call('explain', target),
    get: async (path) => {
      try {
        const r = await fetch(base + path.replace(/^\//, ''), { cache: 'no-store' })
        if (!r.ok || !/json/.test(r.headers.get('content-type') ?? '')) return null
        return await r.json()
      } catch {
        return null
      }
    },
    pick,
  }
}

/**
 * In the extension's DevTools panel: expressions evaluated in the inspected page; JSON from its
 * origin fetched by the panel (the extension's host permissions: localhost only).
 * @param {any} chrome the extension API
 * @returns {Bridge}
 */
export function extensionBridge(chrome) {
  const evaluate = (/** @type {string} */ expr) =>
    new Promise((resolve, reject) =>
      chrome.devtools.inspectedWindow.eval(expr, (/** @type {any} */ result, /** @type {any} */ error) => {
        if (error) reject(new Error(error.value ?? error.description ?? 'the page could not be read: is it a qatjs dev page?'))
        else resolve(result)
      }),
    )
  const agent = 'globalThis.__qat_devtools_agent'
  /** @type {Promise<string> | null} */ let origin = null
  return {
    kind: 'extension',
    call: (method, ...args) => evaluate(`${agent}.call(${JSON.stringify(method)}, ...${JSON.stringify(args)})`),
    // (no target: the element selected in the Elements panel, `$0`)
    explain: (target) => evaluate(`${agent}.call('explain', ${target ? JSON.stringify(target) : '$0'})`),
    get: async (path) => {
      origin ??= /** @type {Promise<string>} */ (evaluate('location.origin'))
      try {
        const r = await fetch((await origin) + path, { cache: 'no-store' })
        if (!r.ok || !/json/.test(r.headers.get('content-type') ?? '')) return null
        return await r.json()
      } catch {
        return null
      }
    },
  }
}
