/**
 * QX-VAULT-NO-CSP (Phase 13.2, D319): an app with a vault store (`persist: 'vault'`) is only as safe
 * as the page that opens the vault — a script injected into it reads what the vault decrypts. So
 * the page is held to a strict policy: index.html may not weaken the Content-Security-Policy
 * (`'unsafe-inline'`, `'unsafe-eval'`, a wildcard or a scheme source in `script-src`), carry inline
 * handlers (`onclick=`) or `javascript:` URLs, or load a script from another origin without
 * `integrity`. `qatjs compress` writes the strict policy itself (hashes of what the page inlines,
 * SRI on what it loads) into the page as a `<meta>`, so a vault build has one wherever it is served.
 */
import { type Diagnostic, diag } from './diagnostics'

/** does any of these sources keep a vault store */
export const usesVault = (sources: Record<string, string>): boolean => Object.values(sources).some((s) => /\bpersist\s*:\s*['"]vault['"]/.test(s))

/** QX-VAULT-NO-CSP for each way `html` (index.html) weakens the page a vault opens in */
export function vaultPage(html: string, file = 'index.html'): Diagnostic[] {
  const out: Diagnostic[] = []
  const at = (i: number, len: number, problem: string, fix: string) => out.push(diag('QX-VAULT-NO-CSP', html, file, i, i + len, { problem, fix }))
  for (const m of html.matchAll(/<meta\b[^>]*http-equiv=["']?content-security-policy["']?[^>]*>/gi)) {
    const content = /content=(["'])(.*?)\1/i.exec(m[0])?.[2] ?? ''
    const script = /(?:^|;)\s*script-src\s+([^;]*)/i.exec(content)?.[1] ?? /(?:^|;)\s*default-src\s+([^;]*)/i.exec(content)?.[1] ?? ''
    const weak = script.split(/\s+/).find((s) => /^'unsafe-(inline|eval|hashes)'$|^\*$|^(https?|data|blob):$/i.test(s))
    if (weak) at(m.index!, m[0].length, `index.html's Content-Security-Policy allows ${weak} in script-src`, `Remove ${weak}: qatjs compress writes a policy of hashes and SRI for what the page loads`)
  }
  for (const m of html.matchAll(/<[a-z][^>]*?\s(on[a-z]+)\s*=\s*["']?/gi)) at(m.index! + m[0].indexOf(m[1]), m[1].length, `index.html has an inline handler (${m[1]}=)`, 'Move it into a module: on:click in a component, or addEventListener in a script file')
  for (const m of html.matchAll(/\b(?:href|src|action)\s*=\s*["']?\s*javascript:/gi)) at(m.index!, m[0].length, 'index.html has a javascript: URL', 'Use a handler in a module instead')
  for (const m of html.matchAll(/<script\b[^>]*\bsrc=["']?((?:https?:)?\/\/[^"'\s>]+)[^>]*>/gi))
    if (!/\bintegrity=/.test(m[0])) at(m.index!, m[0].length, `index.html loads ${m[1]} without integrity`, 'Add integrity="sha384-…" and crossorigin, or serve the script from the app itself')
  return out
}

/**
 * QX-VAULT-NO-CSP for a vault in a federation shell (Phase 14 C, the owner's call): its remotes' code —
 * another team's, another origin's — runs in the page that opens the vault, and its import map, made
 * at run time, cannot be in a build's policy. A vault is its own app, on its own origin.
 */
export function vaultInShell(config: string, remotes: string[], file = 'qat.federate.js'): Diagnostic[] {
  return remotes.length ? [diag('QX-VAULT-NO-CSP', config, file, 0, 0, { problem: `it is a federation shell (remotes: ${remotes.join(', ')}): their code runs in the page that opens the vault`, fix: 'Keep the vault in an app of its own, on its own origin, and link to it from the shell' })] : []
}
