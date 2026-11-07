// Phase 11a A1, D293: `virtual()` (qat/ui's `@qatjs/ui/virtual`) is known to the compiler. A `{for}`
// over a virtual — `const v = virtual(rows, { size: 32 })`, then `{for (const row of v)}` — is the
// virtual's own recycler: `v.list((row, i) => …)`, each pool slot a row whose item and index are
// accessors (so a slot given a new item rewrites only its changed bindings, and 10a's selector
// applies to `sel === row.id`). In .qx the items argument is passed as a function, so the window
// follows the list (`virtual(rows, …)` is `virtual(() => rows, …)`).
import type { Node } from './ast'
import type { Binding, ScopeInfo } from './scope'

/** is this binding qat/ui's `virtual` (imported from `@qatjs/ui/virtual` or a copied `…/virtual.ts`)? */
export function isVirtualImport(b: Binding | null | undefined): boolean {
  if (!b || b.kind !== 'import' || b.decl.type !== 'ImportDeclaration') return false
  const sp = (b.decl.specifiers as Node[]).find((s) => s.local === b.id)
  const name = sp?.type === 'ImportSpecifier' ? (sp.imported.name ?? sp.imported.value) : null
  return name === 'virtual' && /(^@qatjs\/ui\/virtual$|(^|\/)virtual(\.[jt]s)?$)/.test(String(b.decl.source.value))
}

/** a `virtual(…)` call */
export const isVirtualCall = (n: Node | null | undefined, info: ScopeInfo): boolean => n?.type === 'CallExpression' && n.callee.type === 'Identifier' && isVirtualImport(info.refs.get(n.callee))

/** the `{for}` iterable is a virtual: an identifier bound to a `virtual(…)` call */
export function virtualFor(iterable: Node, info: ScopeInfo): boolean {
  if (iterable.type !== 'Identifier') return false
  const b = info.refs.get(iterable)
  return !!b && b.kind === 'const' && isVirtualCall(b.init, info)
}
