// Secrets in an app (Phase 13.1, D318): its modules under src/, read once. When one of them uses
// @qatjs/core/secret or a vault store, `qatjs compress` checks where every secret flows before it builds (an
// error stops it, as `qatjs check` reports it), and both builds — compress and dev — compile with
// `secrets`, so what the markup shows is revealed in its own view.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

/** the app's modules under src/, by root-relative path (`/` separators) */
export function appSources(/** @type {string} */ root) {
  /** @type {Record<string, string>} */ const out = {}
  const walk = (/** @type {string} */ d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name.startsWith('.')) continue
      const p = join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (/\.(qx|tsx?|jsx?|mjs)$/.test(e.name) && !/\.d\.ts$/.test(e.name) && statSync(p).size < 2e6) out[relative(root, p).split('\\').join('/')] = readFileSync(p, 'utf8')
    }
  }
  if (existsSync(join(root, 'src'))) walk(join(root, 'src'))
  return out
}

/** does the app use secrets (@qatjs/core/secret, a vault store) */
export async function usesSecrets(/** @type {string} */ root) {
  const { usesSecrets } = await import('@qatjs/compiler')
  return usesSecrets(appSources(root))
}

/** the secret errors of the app (what stops `qatjs compress`), as lines */
export async function secretErrors(/** @type {string} */ root) {
  const { secretDiagnostics, usesSecrets } = await import('@qatjs/compiler')
  const sources = appSources(root)
  if (!usesSecrets(sources)) return []
  return secretDiagnostics(sources)
    .filter((d) => d.severity === 'error')
    .map((d) => `${d.file}:${d.line}:${d.col} ${d.code} ${d.message}`)
}

/**
 * QX-VAULT-NO-CSP (13.2, D319): the page a vault opens in, when the app keeps a vault store —
 * index.html's policy, inline handlers, `javascript:` URLs, foreign scripts without integrity
 */
export async function checkVaultPage(/** @type {string} */ root) {
  const { usesVault, vaultInShell, vaultPage } = await import('@qatjs/compiler')
  if (!usesVault(appSources(root))) return []
  const html = join(root, 'index.html')
  const out = existsSync(html) ? vaultPage(readFileSync(html, 'utf8')) : []
  // (Phase 14 C, the owner's call: a federation shell runs its remotes' code in the vault's page)
  const config = join(root, 'qat.federate.js')
  const fed = existsSync(config) ? await (await import('./federation.js')).readFederation(root).catch(() => null) : null
  if (fed) out.push(...vaultInShell(readFileSync(config, 'utf8'), Object.keys(fed.remotes ?? {})))
  return out
}
