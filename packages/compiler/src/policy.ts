/**
 * `can('orders.cancel')` checks (Phase 9a B3, `@qatjs/policy`): a permission `policy.json` does not
 * declare is QX-POLICY-UNKNOWN, with the nearest declared name as the fix. Only literal names are
 * checked; `can` is `@qatjs/policy`'s, by its import.
 */
import { parseSync } from 'oxc-parser'
import { type Node, walk } from './ast'
import { type Diagnostic, diag, phrase } from './diagnostics'

/** `can('x')` calls in a program: the literal and its node */
export function policyUses(program: Node): { name: string; node: Node }[] {
  const locals = new Set<string>()
  for (const s of program.body as Node[])
    if (s.type === 'ImportDeclaration' && s.source.value === '@qatjs/policy')
      for (const sp of s.specifiers ?? []) if (sp.type === 'ImportSpecifier' && (sp.imported.name ?? sp.imported.value) === 'can') locals.add(sp.local.name)
  if (!locals.size) return []
  const out: { name: string; node: Node }[] = []
  walk(program, (n) => {
    if (n.type !== 'CallExpression' || n.callee.type !== 'Identifier' || !locals.has(n.callee.name)) return
    const a = n.arguments[0]
    if (a?.type === 'Literal' && typeof a.value === 'string') out.push({ name: a.value, node: a })
    else if (a?.type === 'TemplateLiteral' && !a.expressions.length) out.push({ name: a.quasis[0].value.cooked, node: a })
  })
  return out
}

/** edit distance, for the nearest declared name */
function distance(a: string, b: string) {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]
    d[0] = i
    for (let j = 1; j <= b.length; j++) {
      const t = d[j]
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1))
      prev = t
    }
  }
  return d[b.length]
}

/** the declared name nearest to `name`, when one is near enough (a typo, a missing segment) */
export function nearest(name: string, names: readonly string[]): string | null {
  let best: string | null = null
  let score = Infinity
  for (const n of names) {
    const s = distance(name, n)
    if (s < score) (score = s), (best = n)
  }
  return best !== null && score <= Math.max(2, Math.floor(name.length / 3)) ? best : null
}

export function policyDiagnostics(program: Node, src: string, file: string, names: readonly string[]): Diagnostic[] {
  const known = new Set(names)
  return policyUses(program)
    .filter(({ name }) => !known.has(name))
    .map(({ name, node }) => {
      const near = nearest(name, names)
      const q = src[node.start]
      return diag('QX-POLICY-UNKNOWN', src, file, node.start, node.end, { name, hint: near ? phrase(" — did you mean '{near}'?", { near }) : names.length ? phrase(' (declared: {names})', { names: names.slice(0, 8).join(', ') + (names.length > 8 ? ', …' : '') }) : phrase(' (policy.json declares none)') }, near ? [{ message: `Use '${near}'`, edits: [{ start: node.start, end: node.end, text: q + near + q }] }] : [])
    })
}

/** the same check for a plain .js/.ts module (the route table's guards) */
export function checkPolicy(source: string, file: string, names: readonly string[]): Diagnostic[] {
  if (!source.includes('@qatjs/policy')) return []
  const r = parseSync(file, source, { lang: /\.tsx?$/.test(file) ? (file.endsWith('x') ? 'tsx' : 'ts') : 'js' })
  return policyDiagnostics(r.program as unknown as Node, source, file, names)
}
