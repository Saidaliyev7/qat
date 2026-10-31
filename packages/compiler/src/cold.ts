// 10b B3, D288 (option B): `store({ … cold: true })`. The core and @qat/store are frozen, so a
// module with such a store is routed to `qat/cold`'s `coldStore` — the same store, its fields
// cold-capable: `import { store } from '@qat/store'` becomes `import { coldStore as store } from
// 'qat/cold'` (an aliased import: every call and `store.scoped` of the module follow, and the dev
// instrumentation that passes `store` along too). A module without a `cold` key in a store
// literal is returned as it is (null).
import { type Node, type OxcOptions, RAW, oxcParse, walk } from './ast'

/** the module with its `store` import routed to qat/cold, or null when no store literal of it says `cold` */
export const coldStores = (code: string, filename: string): string | null => routeStores(code, filename, 'cold', `coldStore as {local} } from 'qat/cold'`)

/**
 * 11b B2, D300: `store({ … version: 2, migrate })` — the module's `store` import routed to
 * `@qat/store/version`'s `versionStore`, which migrates a persisted state (and a live switch's) to
 * the store's version first; @qat/store is frozen. Null when no store literal of it says `version`
 */
export const versionStores = (code: string, filename: string): string | null => routeStores(code, filename, 'version', `versionStore as {local} } from '@qat/store/version'`)

/** the module with its `store` import routed by `to` when a store literal of it has the key `key` (not `false`) */
function routeStores(code: string, filename: string, key: string, to: string): string | null {
  if (!code.includes(key) || !code.includes('@qat/store')) return null
  const program = oxcParse(filename, code, { lang: /\.tsx?$/.test(filename) ? 'ts' : 'js', experimentalRawTransfer: RAW } as OxcOptions).program as unknown as Node
  let spec: Node | null = null
  let decl: Node | null = null
  for (const s of program.body as Node[])
    if (s.type === 'ImportDeclaration' && s.source.value === '@qat/store' && s.importKind !== 'type')
      for (const sp of s.specifiers as Node[]) if (sp.type === 'ImportSpecifier' && (sp.imported.name ?? sp.imported.value) === 'store' && sp.importKind !== 'type') (spec = sp), (decl = s)
  if (!spec || !decl) return null
  const local: string = spec.local.name
  // a store literal with the key: the first argument of `store(…)`, `store.scoped(…)`, or of a call
  // that passes `store` along (the dev instrumentation's `__qat_hot.store(url, name, store, def)`)
  let found = false
  walk(program, (n: Node) => {
    if (found || n.type !== 'CallExpression') return
    const c = n.callee
    const direct = (c.type === 'Identifier' && c.name === local) || (c.type === 'MemberExpression' && !c.computed && c.object.type === 'Identifier' && c.object.name === local && c.property.name === 'scoped')
    const args = n.arguments as Node[]
    const def = direct ? args[0] : args.some((a) => a.type === 'Identifier' && a.name === local) ? args[args.length - 1] : null
    if (def?.type === 'ObjectExpression' && (def.properties as Node[]).some((p) => p.type === 'Property' && !p.computed && (p.key.name ?? p.key.value) === key && !(p.value.type === 'Literal' && p.value.value === false))) found = true
  })
  if (!found) return null
  const others = (decl.specifiers as Node[]).filter((s) => s !== spec)
  const text = (n: Node) => code.slice(n.start, n.end)
  // (on the import's own line: the lines after it do not move)
  const rest = others.length ? `import { ${others.map(text).join(', ')} } from '@qat/store'; ` : ''
  return code.slice(0, decl.start) + `${rest}import { ${to.replace('{local}', local)}` + code.slice(decl.end).replace(/^;/, '')
}
