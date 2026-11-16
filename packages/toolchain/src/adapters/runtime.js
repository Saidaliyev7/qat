// What every adapter's server entry shares at run time (bundled into dist/server/entry.mjs,
// dist/server/fetch.mjs and dist/_worker.js; plain JavaScript, no Node API): the runtime env
// (D108) — the deployment's values for the build's `PUBLIC_X=runtime` names, written into the
// page's `#qat-env` and set as `globalThis.__qat_env` for the server's own render — and the static
// files of an edge platform's asset binding.

const EMPTY = '<script type="application/json" id="qat-env">{}</script>'

/**
 * The values of the runtime names in `source` (process.env, a Worker's `env`): `PUBLIC_X`, or
 * `QAT_PUBLIC_X` as in the build (D109). Unset and empty ones are left out (the page reports them).
 * @param {string[]} names
 * @param {Record<string, unknown> | undefined} source
 */
export function runtimeEnv(names, source) {
  /** @type {Record<string, string>} */
  const out = {}
  for (const k of names) {
    const v = source?.[k] ?? source?.['QAT_' + k]
    if (v != null && v !== '') out[k] = String(v)
  }
  return out
}

/** a page with its `#qat-env` filled (the empty element the build wrote; a filled one is kept) */
export const fillEnv = (/** @type {string} */ html, /** @type {Record<string, string>} */ values) =>
  // (a function: a value with `$&` in it is the value, not a replacement pattern)
  Object.keys(values).length ? html.replace(EMPTY, () => `<script type="application/json" id="qat-env">${JSON.stringify(values).replace(/</g, '\\u003c')}</script>`) : html

/**
 * Set the server's `import.meta.env` (`globalThis.__qat_env`: the build's values and the runtime
 * ones) before the app's modules run, and return the runtime values for the pages.
 * @param {{ names: string[], build: Record<string, unknown> }} env
 * @param {Record<string, unknown> | undefined} source
 */
export function setEnv(env, source) {
  const values = runtimeEnv(env.names, source)
  if (env.names.length) /** @type {any} */ (globalThis).__qat_env = { ...env.build, ...values }
  return values
}

/**
 * A static file from an edge platform's asset binding (`env.ASSETS`, a Cloudflare Workers / Pages
 * fetcher), or null: only paths with an extension are asked for, never the shell or the server's
 * own files (they are bundled into the worker).
 * @param {Request} request
 * @param {any} env
 * @returns {Promise<Response | null>}
 */
export async function edgeAsset(request, env) {
  if (!env?.ASSETS || (request.method !== 'GET' && request.method !== 'HEAD')) return null
  const path = new URL(request.url).pathname
  if (!/\.\w+$/.test(path) || path === '/index.html' || path === '/_worker.js' || path.startsWith('/server/')) return null
  const res = await env.ASSETS.fetch(request)
  return res.status < 400 ? res : null
}
