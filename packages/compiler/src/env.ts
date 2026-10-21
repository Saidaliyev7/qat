/**
 * `import.meta.env.NAME` checks (Phase 4): a name the .env files do not define is QX-ENV-UNKNOWN; a
 * variable without the `PUBLIC_` prefix, in code that runs in the browser, is QX-ENV-PRIVATE.
 */
import { parseSync } from 'oxc-parser'
import { type Node, walk } from './ast'
import { type Diagnostic, diag } from './diagnostics'

export interface EnvNames {
  /** what the browser gets: PUBLIC_* plus MODE, DEV, PROD, BASE_URL */
  public: string[]
  /** the rest (server-only) */
  private: string[]
}

/** `import.meta.env.X` member expressions in a program */
export function envUses(program: Node): { name: string; node: Node }[] {
  const out: { name: string; node: Node }[] = []
  walk(program, (n) => {
    if (n.type !== 'MemberExpression' || n.computed) return
    const o = n.object
    if (o.type === 'MemberExpression' && !o.computed && o.property.name === 'env' && o.object.type === 'MetaProperty' && o.object.meta.name === 'import')
      out.push({ name: n.property.name, node: n.property })
  })
  return out
}

export function envDiagnostics(program: Node, src: string, file: string, env: EnvNames): Diagnostic[] {
  const pub = new Set(env.public)
  const priv = new Set(env.private)
  return envUses(program)
    .filter(({ name }) => !pub.has(name))
    .map(({ name, node }) => diag(priv.has(name) ? 'QX-ENV-PRIVATE' : 'QX-ENV-UNKNOWN', src, file, node.start, node.end, { name }))
}

/** the same check for a plain .js/.ts module */
export function checkEnv(source: string, file: string, env: EnvNames): Diagnostic[] {
  if (!source.includes('import.meta.env')) return [] // (most modules: no parse needed)
  const r = parseSync(file, source, { lang: /\.tsx?$/.test(file) ? (file.endsWith('x') ? 'tsx' : 'ts') : 'js' })
  return envDiagnostics(r.program as unknown as Node, source, file, env)
}
