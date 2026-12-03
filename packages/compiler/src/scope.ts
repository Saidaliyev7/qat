/**
 * Scope analysis: every binding, and every identifier reference resolved to its binding (or null
 * for globals). Types (TS* nodes) are skipped. Qx block nodes introduce scopes for `{for}` items and
 * `{catch}` parameters.
 */
import { type Node, childNodes } from './ast'

export type DeclKind = 'var' | 'let' | 'const' | 'function' | 'class' | 'param' | 'import' | 'catch' | 'for-item' | 'for-index' | 'catch-param'

export interface Binding {
  name: string
  kind: DeclKind
  /** the identifier node that declares it */
  id: Node
  /** the declaring statement / function / import / Qx node */
  decl: Node
  scope: Scope
  /** VariableDeclarator init, if any */
  init?: Node | null
  /** set by the transform: how references compile */
  role?: Role
  references: Node[]
}

export type Role =
  | { type: 'state'; deep: boolean; collections: boolean }
  | { type: 'derived' }
  | { type: 'load' }
  | { type: 'emit'; events: Map<string, boolean> | null }
  | { type: 'accessor' } // keyed {for} item, index, {catch} err
  | { type: 'prop'; path: string[]; fallback: Node | null; props: string }
  | { type: 'rest-props'; exclude: string[]; props: string }

export class Scope {
  bindings = new Map<string, Binding>()
  children: Scope[] = []
  constructor(
    readonly node: Node,
    readonly parent: Scope | null,
    /** function scopes receive `var`s */
    readonly isFunction: boolean,
  ) {
    parent?.children.push(this)
  }
  lookup(name: string): Binding | null {
    for (let s: Scope | null = this; s; s = s.parent) {
      const b = s.bindings.get(name)
      if (b) return b
    }
    return null
  }
  functionScope(): Scope {
    let s: Scope = this
    while (!s.isFunction && s.parent) s = s.parent
    return s
  }
}

export interface ScopeInfo {
  root: Scope
  /** reference identifier → binding (null = global/unresolved) */
  refs: Map<Node, Binding | null>
  /** node → scope it creates */
  scopes: Map<Node, Scope>
  /** declaring identifier → binding */
  decls: Map<Node, Binding>
  /** a second declaration of a name in one scope where JavaScript forbids it (`let x` twice; `import { x }` and `const x`) */
  redeclared: Node[]
  /** all bindings */
  bindings: Binding[]
}

const FUNCTION = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'])

/** identifiers declared by a pattern */
export function patternIds(p: Node | null, out: Node[] = []): Node[] {
  if (!p) return out
  switch (p.type) {
    case 'Identifier':
      out.push(p)
      break
    case 'ObjectPattern':
      for (const prop of p.properties) patternIds(prop.type === 'RestElement' ? prop.argument : prop.value, out)
      break
    case 'ArrayPattern':
      for (const e of p.elements) patternIds(e, out)
      break
    case 'AssignmentPattern':
      patternIds(p.left, out)
      break
    case 'RestElement':
      patternIds(p.argument, out)
      break
    case 'TSParameterProperty':
      patternIds(p.parameter, out)
      break
  }
  return out
}

export function analyze(program: Node): ScopeInfo {
  const refs = new Map<Node, Binding | null>()
  const scopes = new Map<Node, Scope>()
  const decls = new Map<Node, Binding>()
  const bindings: Binding[] = []
  const redeclared: Node[] = []
  const root = new Scope(program, null, true)
  scopes.set(program, root)

  const declare = (scope: Scope, id: Node, kind: DeclKind, decl: Node, init?: Node | null) => {
    const target = kind === 'var' ? scope.functionScope() : scope
    const existing = target.bindings.get(id.name)
    const block = (k: DeclKind) => k === 'let' || k === 'const' || k === 'class' || k === 'import'
    if (existing && (block(kind) || block(existing.kind))) redeclared.push(id)
    if (existing && (kind === 'var' || kind === 'function')) {
      decls.set(id, existing)
      return
    }
    const b: Binding = { name: id.name, kind, id, decl, scope: target, init, references: [] }
    target.bindings.set(id.name, b)
    decls.set(id, b)
    bindings.push(b)
  }

  // pass 1: scopes and declarations (hoisted)
  const visit = (n: Node, scope: Scope) => {
    if (n.type.startsWith('TS') && n.type !== 'TSAsExpression' && n.type !== 'TSSatisfiesExpression' && n.type !== 'TSNonNullExpression' && n.type !== 'TSInstantiationExpression' && n.type !== 'TSParameterProperty' && n.type !== 'TSExportAssignment' && n.type !== 'TSEnumDeclaration')
      return
    let inner = scope
    if (FUNCTION.has(n.type)) {
      if (n.type === 'FunctionDeclaration' && n.id) declare(scope, n.id, 'function', n)
      inner = new Scope(n, scope, true)
      scopes.set(n, inner)
      if (n.type === 'FunctionExpression' && n.id) declare(inner, n.id, 'function', n)
      for (const p of n.params) for (const id of patternIds(p)) declare(inner, id, 'param', n)
    } else if (n.type === 'ClassDeclaration' || n.type === 'ClassExpression') {
      if (n.id) declare(n.type === 'ClassDeclaration' ? scope : (inner = new Scope(n, scope, false)), n.id, 'class', n)
      // (a class expression's own name is in scope in its fields and computed keys as in its methods)
      if (inner !== scope) scopes.set(n, inner)
    } else if (n.type === 'BlockStatement' || n.type === 'StaticBlock') {
      // a function body shares the function scope
      if (!(scope.node.body === n && FUNCTION.has(scope.node.type))) {
        inner = new Scope(n, scope, false)
        scopes.set(n, inner)
      }
    } else if (n.type === 'ForStatement' || n.type === 'ForInStatement' || n.type === 'ForOfStatement' || n.type === 'SwitchStatement') {
      inner = new Scope(n, scope, false)
      scopes.set(n, inner)
    } else if (n.type === 'CatchClause') {
      inner = new Scope(n, scope, false)
      scopes.set(n, inner)
      for (const id of patternIds(n.param)) declare(inner, id, 'catch', n)
    } else if (n.type === 'VariableDeclaration') {
      const kind = n.kind === 'var' ? 'var' : n.kind === 'const' ? 'const' : 'let'
      for (const d of n.declarations) for (const id of patternIds(d.id)) declare(scope, id, kind, d, d.init)
    } else if (n.type === 'ImportDeclaration') {
      if (n.importKind !== 'type') for (const s of n.specifiers) if (s.importKind !== 'type') declare(scope, s.local, 'import', n)
      return
    } else if (n.type === 'QxFor') {
      inner = new Scope(n, scope, false)
      scopes.set(n, inner)
      visit(n.iterable, scope)
      for (const id of patternIds(n.item)) declare(inner, id, 'for-item', n)
      if (n.index) for (const id of patternIds(n.index)) declare(inner, id, 'for-index', n)
      for (const c of n.children) visit(c, inner)
      // defaults inside the item pattern are expressions in the item scope
      visitPatternDefaults(n.item, inner)
      return
    } else if (n.type === 'QxTry') {
      for (const c of n.children) visit(c, scope)
      inner = new Scope(n, scope, false)
      scopes.set(n, inner)
      for (const p of n.params) for (const id of patternIds(p)) declare(inner, id, 'catch-param', n)
      for (const c of n.handler) visit(c, inner)
      return
    }
    for (const c of childNodes(n)) visit(c, inner)
  }
  const visitPatternDefaults = (p: Node, scope: Scope) => {
    if (p.type === 'AssignmentPattern') visit(p.right, scope)
    for (const c of childNodes(p)) if (c.type !== 'Identifier') visitPatternDefaults(c, scope)
  }
  visit(program, root)

  // pass 2: references
  const scopeOf = (n: Node, s: Scope) => scopes.get(n) ?? s
  /**
   * the functions whose parameters are being resolved: a default (`p = x`) sees the parameters and
   * what is outside, never what the body declares — `function f(p = x) { let x }` reads the outer x
   */
  const inParams: Scope[] = []
  const ref = (id: Node, scope: Scope) => {
    let b: Binding | null = null
    for (let s: Scope | null = scope; s && !b; s = s.parent) {
      const found = s.bindings.get(id.name)
      if (found && !(inParams.includes(s) && found.kind !== 'param' && found.decl !== s.node)) b = found
    }
    refs.set(id, b)
    b?.references.push(id)
  }
  const resolve = (n: Node, scope: Scope, parent: Node | null) => {
    if (n.type.startsWith('TS') && n.type !== 'TSAsExpression' && n.type !== 'TSSatisfiesExpression' && n.type !== 'TSNonNullExpression' && n.type !== 'TSInstantiationExpression' && n.type !== 'TSParameterProperty' && n.type !== 'TSExportAssignment')
      return
    const s = scopeOf(n, scope)
    switch (n.type) {
      case 'Identifier':
        if (!decls.has(n) && isReference(n, parent)) ref(n, s)
        return
      case 'JSXIdentifier':
        // <Comp> refers to a value binding; lowercase tags are elements
        if (parent && (parent.type === 'JSXOpeningElement' || parent.type === 'JSXClosingElement') && parent.name === n && /^[A-Z_$]/.test(n.name)) ref(n, s)
        else if (parent?.type === 'JSXMemberExpression' && parent.object === n) ref(n, s)
        return
      case 'MemberExpression':
        resolve(n.object, s, n)
        if (n.computed) resolve(n.property, s, n)
        return
      case 'Property':
      case 'MethodDefinition':
      case 'PropertyDefinition':
      case 'AccessorProperty':
        if (n.computed) resolve(n.key, s, n)
        else if (n.type === 'Property' && n.shorthand && parent?.type === 'ObjectExpression') resolve(n.value, s, n)
        if (n.value && !(n.type === 'Property' && n.shorthand && parent?.type === 'ObjectExpression')) resolve(n.value, s, n)
        return
      case 'LabeledStatement':
      case 'BreakStatement':
      case 'ContinueStatement':
        if (n.body) resolve(n.body, s, n)
        return
      case 'ImportDeclaration':
        return
      case 'ExportNamedDeclaration':
        if (n.declaration) resolve(n.declaration, s, n)
        else if (!n.source) for (const sp of n.specifiers) if (sp.exportKind !== 'type') resolve(sp.local, s, sp)
        return
      case 'ExportSpecifier':
        resolve(n.local, s, n)
        return
      case 'QxFor':
        resolve(n.iterable, scope, n)
        visitDefaults(n.item, s)
        for (const c of n.children) resolve(c, s, n)
        return
      case 'QxTry':
        for (const c of n.children) resolve(c, scope, n)
        for (const c of n.handler) resolve(c, s, n)
        return
    }
    if (FUNCTION.has(n.type) && n.params.some((q: Node) => q.type !== 'Identifier')) {
      for (const c of childNodes(n)) {
        const param = n.params.includes(c)
        if (param) inParams.push(s)
        resolve(c, s, n)
        if (param) inParams.pop()
      }
      return
    }
    for (const c of childNodes(n)) resolve(c, s, n)
  }
  const visitDefaults = (p: Node, scope: Scope) => {
    if (p.type === 'AssignmentPattern') resolve(p.right, scope, p)
    for (const c of childNodes(p)) if (c.type !== 'Identifier') visitDefaults(c, scope)
  }
  resolve(program, root, null)
  return { root, refs, scopes, decls, bindings, redeclared }
}

/** is this Identifier (not a declaration) read or written as a value? */
function isReference(id: Node, parent: Node | null): boolean {
  if (!parent) return true
  switch (parent.type) {
    case 'MemberExpression':
      return parent.object === id || parent.computed
    case 'Property':
      return parent.value === id || parent.computed
    case 'MethodDefinition':
      return parent.computed && parent.key === id
    // (a field's initializer is read — `y = x` — its name is not, unless computed)
    case 'PropertyDefinition':
    case 'AccessorProperty':
      return parent.value === id || (parent.computed && parent.key === id)
    case 'LabeledStatement':
    case 'BreakStatement':
    case 'ContinueStatement':
      return false
    case 'ImportSpecifier':
    case 'ImportDefaultSpecifier':
    case 'ImportNamespaceSpecifier':
      return false
    case 'ExportSpecifier':
      return parent.local === id
    case 'MetaProperty':
      return false
  }
  return true
}
