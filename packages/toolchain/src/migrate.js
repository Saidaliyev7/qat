// `qatjs migrate` (main spec §11, additions §3 and §5.3): React → Qat, standard `.tsx` by default
// (the smaller diff), `--to qx` all the way. A codemod over the oxc AST using the React → Qat
// dictionary; what it cannot convert is left as `// TODO:qat` with the original in a comment.
// Every React construct it meets is counted, so the report gives the automatic coverage.
// `--audit` classifies the dependencies instead.
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join, relative, resolve } from 'node:path'
import { compile, qx2tsx, reactAttr } from '@qatjs/compiler'
import { classesToFunctions } from './migrate-class.js'
import { parseJSONC } from './jsonc.js'
import { parseSync } from 'oxc-parser'
import { relativeURL, specifier } from './paths.js'
import { RANGE } from './version.js'

const HTML_ATTRS = new Set(['disabled', 'type', 'name', 'value', 'id', 'title', 'href', 'checked', 'placeholder', 'required', 'hidden', 'role', 'tabIndex', 'form'])
const DOM_EVENTS_ON_CHANGE_INPUT = (/** @type {string} */ tag, /** @type {any} */ attrs) => (tag === 'input' && !/^(checkbox|radio|file)$/.test(attrs.type ?? '')) || tag === 'textarea'
/** react-query options with a load() equivalent */
/** @type {Record<string, string>} */
const QUERY_OPTIONS = { staleTime: 'stale', retry: 'retry', refetchInterval: 'refetch', refetchOnWindowFocus: 'refetchOnFocus' }
const WRAPPERS = /^(BrowserRouter|HashRouter|Router|MemoryRouter|QueryClientProvider|StrictMode|React\.StrictMode|HelmetProvider|Fragment|React\.Fragment|Suspense|React\.Suspense)$/
const NAVLINK = 'NavLink: an <a href> now, and the router marks the link to the page being shown with aria-current="page" — style a[aria-current="page"] where this named a class or a style for the active link'
const lowerFirst = (/** @type {any} */ s) => s[0].toLowerCase() + s.slice(1)
const kebab = (/** @type {any} */ s) => s.replace(/[A-Z]/g, (/** @type {any} */ c, /** @type {any} */ i) => (i ? '-' : '') + c.toLowerCase())

/** walk every child node of `n` */
function children(/** @type {any} */ n) {
  const out = []
  for (const k in n) {
    if (k === 'parent' || k === 'type' || k === 'start' || k === 'end' || k === 'range' || k === 'loc') continue
    const v = n[k]
    if (Array.isArray(v)) for (const x of v) x && typeof x === 'object' && typeof x.type === 'string' && out.push(x)
    else if (v && typeof v === 'object' && typeof v.type === 'string') out.push(v)
  }
  return out.sort((a, b) => a.start - b.start)
}
function walk(/** @type {any} */ n, /** @type {any} */ fn, parent = null) {
  if (fn(n, parent) === false) return
  for (const c of children(n)) walk(c, fn, n)
}

/**
 * A TypeScript `enum` as what it stands for where there is none (.qx): `const E = { A: 0, B: 'b' }
 * as const` and `type E = (typeof E)[keyof typeof E]`. Only one whose every value is written or
 * counted (a number, a string, the one after a number) and that nothing reads backwards
 * (`E[0]`, a numeric enum's reverse mapping); the others are left and said.
 * @param {string} source @param {'tsx' | 'jsx'} lang @param {string} file
 * @returns {{ code: string, done: string[], left: { name: string, why: string }[] }}
 */
function enumsToObjects(source, lang, file) {
  /** @type {{ code: string, done: string[], left: { name: string, why: string }[] }} */
  const out = { code: source, done: [], left: [] }
  if (lang !== 'tsx' || !/\benum\s+[A-Za-z_$]/.test(source)) return out
  let ast
  try {
    ast = /** @type {any} */ (parseSync(file.replace(/\.(js|ts)$/, '.tsx'), source, { lang }).program)
  } catch {
    return out
  }
  /** @type {{ start: number, end: number, text: string }[]} */ const edits = []
  for (const st of ast.body) {
    const d = st.type === 'TSEnumDeclaration' ? st : (st.type === 'ExportNamedDeclaration' && st.declaration?.type === 'TSEnumDeclaration' ? st.declaration : null)
    if (!d) continue
    const name = d.id.name
    if (d.declare) {
      out.left.push({ name, why: 'is only declared' })
      continue
    }
    if (new RegExp(`(?<![\\w$.])${name.replace(/\$/g, '\\$')}\\s*\\[`).test(source)) {
      out.left.push({ name, why: 'is read by index (a numeric enum maps its values back to their names)' })
      continue
    }
    /** @type {string[]} */ const props = []
    /** @type {number | null} */ let next = 0
    let ok = true
    for (const m of d.body?.members ?? d.members ?? []) {
      const key = m.id.type === 'Identifier' ? m.id.name : source.slice(m.id.start, m.id.end)
      const init = m.initializer
      /** @type {string} */ let value
      if (!init) {
        if (next === null) {
          ok = false
          break
        }
        value = String(next++)
      } else if (init.type === 'Literal' && typeof init.value === 'number') (value = source.slice(init.start, init.end)), (next = init.value + 1)
      else if (init.type === 'UnaryExpression' && init.operator === '-' && init.argument.type === 'Literal' && typeof init.argument.value === 'number') (value = source.slice(init.start, init.end)), (next = -init.argument.value + 1)
      else if ((init.type === 'Literal' && typeof init.value === 'string') || (init.type === 'TemplateLiteral' && !init.expressions.length)) (value = source.slice(init.start, init.end)), (next = null)
      else {
        ok = false
        break
      }
      props.push(`${key}: ${value}`)
    }
    if (!ok) {
      out.left.push({ name, why: 'has a value that is computed' })
      continue
    }
    const exported = st !== d ? 'export ' : ''
    edits.push({ start: st.start, end: st.end, text: `${exported}const ${name} = { ${props.join(', ')} } as const\n${exported}type ${name} = (typeof ${name})[keyof typeof ${name}]` })
    out.done.push(name)
  }
  for (const e of edits.sort((a, b) => b.start - a.start)) out.code = out.code.slice(0, e.start) + e.text + out.code.slice(e.end)
  return out
}

/**
 * Convert one file. `project` carries what other files define (zustand stores, contexts, styled
 * components are per file). Returns { code, css, ext, constructs, todos } — or null when the file
 * has nothing React in it.
 */
/** @returns {any} */ export function convert(/** @type {any} */ source, /** @type {any} */ { file, to = 'tsx', project = { stores: new Map(), contexts: new Map() } }) {
  const T = to === 'tsx'
  const lang = /\.(tsx|ts)$/.test(file) ? 'tsx' : 'jsx'
  // (a class component as the function it is, defaultProps in the props pattern: migrate-class.js)
  const pre = classesToFunctions(source, lang, file)
  source = pre.code
  // (.qx has no `enum` — QX-TS-UNSUPPORTED: one whose values are written out is the object it
  // stands for, and the type of its values; D350 left it as it was, with no word, D351)
  const enums = T ? { code: source, done: [], left: [] } : enumsToObjects(source, lang, file)
  source = enums.code
  const ast = /** @type {any} */ (parseSync(file.replace(/\.(js|ts)$/, lang === 'tsx' ? '.tsx' : '.jsx'), source, { lang, preserveParens: false }).program)
  /** @type {any} */ const constructs = []
  /** @type {any} */ const todos = []
  // (each construct once: a node can be reached twice, e.g. a wrapper flattened at a .tsx root)
  const seen = new Set()
  const count = (/** @type {any} */ kind, /** @type {any} */ auto, /** @type {any} */ at) => {
    const k = kind + '@' + at
    if (at != null && seen.has(k)) return
    seen.add(k)
    constructs.push({ kind, auto, line: at == null ? 0 : lineOf(at) })
  }
  const lineOf = (/** @type {any} */ pos) => source.slice(0, pos).split('\n').length
  for (let i = 0; i < pre.classes; i++) count('class component', true, -1 - i)
  enums.done.forEach((/** @type {string} */ _n, /** @type {number} */ i) => count('enum', true, -1000 - i))
  enums.left.forEach((/** @type {{ name: string, why: string }} */ e, /** @type {number} */ i) => (count('enum', false, -2000 - i), todos.push(`enum ${e.name}: .qx has no enum, and this one ${e.why} — write it as a const object (\`const ${e.name} = { … } as const\`) or keep it in a .ts file`)))
  for (let i = 0; i < pre.defaults; i++) count('defaultProps', true, -100 - i)
  const src = (/** @type {any} */ n) => source.slice(n.start, n.end)
  // a statement's own `;`, kept when more code follows on its line (`const [n, d] = useReducer(r, 0); return …`)
  const sameLine = (/** @type {any} */ n) => (source[n.end - 1] === ';' && /^[ \t]*[^\s]/.test(source.slice(n.end).split('\n')[0]) ? ';' : '')
  const qatImports = new Set()
  const typeImports = new Set()
  const routerImports = new Set()
  const extraImports = []
  /** @type {any} */ const fileTodos = []
  const styled = new Map() // Name → { tag, css, interps, name }
  let usesReact = false
  // user names that collide with Qat's (macros, compile targets, what migrate imports) are renamed
  const TAKEN = new Set(['state', 'derived', 'load', 'effect', 'watch', 'mount', 'unmount', 'idle', 'emits', 'emit', 'expose', 'provide', 'inject', 'raw', 'shallow', 'ref', 'untrack', 'batch', 'defer', 'transition', 'If', 'For', 'navigate', 'params', 'query', 'store', 'render'])
  const renames = new Map()
  walk(ast, (/** @type {any} */ n, /** @type {any} */ par) => {
    const decl = (/** @type {any} */ id) => id?.type === 'Identifier' && TAKEN.has(id.name) && renames.set(id.name, id.name === 'ref' ? 'forwardedRef' : id.name + 'Value')
    // (const navigate = useNavigate() goes: the name is the router's import then)
    if (n.type === 'VariableDeclarator' && !(n.id.name === 'navigate' && /useNavigate$/.test(n.init?.callee?.name ?? ''))) walk(n.id, (/** @type {any} */ x, /** @type {any} */ pp) => void (x.type === 'Identifier' && !(pp?.type === 'Property' && pp.key === x && !pp.shorthand) && decl(x)))
    // (a function declared with a taken name: `async function load()`)
    if (n.type === 'FunctionDeclaration' && n.id && !/^use[A-Z]/.test(n.id.name)) decl(n.id)
    if ((n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression') && n.params) for (const p of n.params) walk(p, (/** @type {any} */ x, /** @type {any} */ pp) => void (x.type === 'Identifier' && !(pp?.type === 'Property' && pp.key === x && !pp.shorthand) && decl(x)))
    void par
  })
  const nm = (/** @type {any} */ name) => renames.get(name) ?? name
  // a custom hook (a function named use…, not a component) is plain reactive JS: the runtime API,
  // reads are calls, and its parameters are accessors (call sites pass () => value: the closure rule)
  let hookMode = false
  /** the names a hook returns as the signals they are (in a tuple or an object), and its parameters' defaults */
  const bare = new WeakSet()
  const hookDefaults = new WeakSet()
  /** @type {Record<string, string>} */
  const RUNTIME = { state: 'signal', derived: 'computed', mount: 'onMount', effect: 'effect', inject: 'inject', provide: 'provide', load: 'createLoad' }
  // (.qx: a hook beside a component is plain runtime calls in a file where `effect`, `watch`,
  // `inject`, `provide` are the compiler's words and cannot be imported: under other names there, D345)
  const willBeQx = !T && /<[A-Za-z][^<>]*>|<\/[A-Za-z]/.test(source)
  const QX_WORDS = new Set(['effect', 'watch', 'inject', 'provide'])
  const rt = (/** @type {string} */ name) => (willBeQx && QX_WORDS.has(name) ? `q${name[0].toUpperCase()}${name.slice(1)}` : name)
  const api = (/** @type {any} */ name) => (hookMode ? rt(RUNTIME[name] ?? name) : name)
  const C = () => T || hookMode
  // (a hook's imports are runtime imports in either target)
  const runtimeImports = new Set()
  const need = (/** @type {any} */ name) => (hookMode ? runtimeImports.add(RUNTIME[name] ?? name) : qatImports.add(name))
  // <Route path element={<Page />}>: the page components (their imports become split points in routes.js)
  const routeElements = new Map()
  const attrOf = (/** @type {any} */ el, /** @type {any} */ k) => el.openingElement.attributes.find((/** @type {any} */ a) => a.type === 'JSXAttribute' && a.name.name === k)
  /** the page component a route renders: element={<X />} (v6), component={X}, render={() => <X />}, or one child <X /> (v5) */
  const pageOf = (/** @type {any} */ r) => {
    const el = attrOf(r, 'element')?.value?.expression ?? attrOf(r, 'render')?.value?.expression?.body
    const one = (/** @type {any} */ x) => (x?.type === 'JSXElement' && x.openingElement.attributes.length === 0 && x.openingElement.name.type === 'JSXIdentifier' && !meaningfulKids(x).length ? x.openingElement.name.name : null)
    if (el) return one(unparenX(el))
    const comp = attrOf(r, 'component')?.value?.expression
    if (comp?.type === 'Identifier') return comp.name
    const kids = meaningfulKids(r)
    return kids.length === 1 ? one(kids[0]) : null
  }
  /** @type {(e: any) => any} */
  const unparenX = (e) => (e?.type === 'ParenthesizedExpression' ? unparenX(e.expression) : e)
  const routeKids = (/** @type {any} */ sw) => meaningfulKids(sw).filter((/** @type {any} */ r) => r.type === 'JSXElement' && (attrOf(r, 'path') || attrOf(r, 'index') || (r.openingElement.name.name === 'Redirect' && attrOf(r, 'to'))))
  walk(ast, (/** @type {any} */ n) => {
    if (n.type !== 'JSXElement' || !/^(Routes|Switch)$/.test(n.openingElement.name.name)) return
    for (const r of routeKids(n)) {
      const name = pageOf(r)
      if (name) routeElements.set(name, null)
    }
  })
  for (const st of ast.body)
    if (st.type === 'ImportDeclaration' && st.source.value.startsWith('.'))
      for (const sp of st.specifiers) if (routeElements.has(sp.local.name)) routeElements.set(sp.local.name, { spec: st.source.value, name: sp.type === 'ImportDefaultSpecifier' ? 'default' : (sp.imported.name ?? sp.imported.value) })
  // route guard wrappers (react-router 5): a component that renders <Route {...rest}>{children}</Route>
  // plus a <Redirect to> under a condition — every use of it inside <Switch> becomes
  // guard(() => !condition, page(…), { redirect }) in routes.js, the props of the use substituted
  /** @type {Map<string, { props: Set<string>, cond: any, to: string, fn: any }>} */
  const guards = new Map()
  {
    const redirectTo = (/** @type {any} */ x) => (x?.type === 'JSXElement' && x.openingElement.name.name === 'Redirect' ? attrOf(x, 'to')?.value?.value ?? null : null)
    for (const st of ast.body) {
      const d = st.type === 'ExportNamedDeclaration' || st.type === 'ExportDefaultDeclaration' ? st.declaration : st
      const fn = d?.type === 'FunctionDeclaration' ? d : d?.type === 'VariableDeclaration' && /Function/.test(d.declarations[0]?.init?.type ?? '') ? d.declarations[0].init : null
      const name = d?.type === 'FunctionDeclaration' ? d.id?.name : d?.declarations?.[0]?.id?.name
      if (!fn || !name || !/^[A-Z]/.test(name) || fn.params[0]?.type !== 'ObjectPattern') continue
      const body = fn.body.type === 'BlockStatement' ? (fn.body.body.length === 1 && fn.body.body[0].type === 'ReturnStatement' ? fn.body.body[0].argument : null) : fn.body
      const ret = unparenX(body)
      if (ret?.type !== 'JSXElement' || ret.openingElement.name.name !== 'Route' || !ret.openingElement.attributes.some((/** @type {any} */ a) => a.type === 'JSXSpreadAttribute')) continue
      const kids = meaningfulKids(ret)
      const hasChildren = kids.some((/** @type {any} */ k) => k.type === 'JSXExpressionContainer' && k.expression.type === 'Identifier' && k.expression.name === 'children')
      const cond = kids.map((/** @type {any} */ k) => (k.type === 'JSXExpressionContainer' && k.expression.type === 'LogicalExpression' && k.expression.operator === '&&' && redirectTo(unparenX(k.expression.right)) ? k.expression : null)).find(Boolean)
      if (!hasChildren || !cond || kids.length !== 2) continue
      const props = new Set(fn.params[0].properties.filter((/** @type {any} */ p) => p.type === 'Property').map((/** @type {any} */ p) => p.key.name))
      guards.set(name, { props, cond: cond.left, to: redirectTo(unparenX(cond.right)), fn })
    }
    // a wrapper used anywhere but as a route goes on as a component
    walk(ast, (/** @type {any} */ n, /** @type {any} */ par) => {
      if (n.type === 'JSXElement' && guards.has(n.openingElement.name.name) && !(par?.type === 'JSXElement' && /^(Switch|Routes)$/.test(par.openingElement.name.name))) guards.delete(n.openingElement.name.name)
    })
  }
  /** module-level names of this file a guard condition may use (imports: routes.js imports them too) */
  const imported = new Map()
  for (const st of ast.body)
    if (st.type === 'ImportDeclaration' && st.importKind !== 'type') for (const sp of st.specifiers) imported.set(sp.local.name, { spec: st.source.value, name: sp.type === 'ImportDefaultSpecifier' ? 'default' : sp.type === 'ImportNamespaceSpecifier' ? '*' : (sp.imported.name ?? sp.imported.value) })
  /** @type {any} */ const provides = []
  /** @type {any} */ let bodyOf = null

  // ---------------------------------------------------------------- pre-pass: imports, styled, stores
  const removeImport = new Set()
  for (const st of ast.body) {
    if (st.type !== 'ImportDeclaration') continue
    const from = st.source.value
    if (from === 'react' || from === 'react/jsx-runtime') (usesReact = true), removeImport.add(st), count('import react', true, st.start)
    else if (/^react-router(-dom)?$/.test(from)) removeImport.add(st), count('import react-router', true, st.start)
    else if (/^(@tanstack\/react-query|react-query)$/.test(from)) removeImport.add(st), count('import react-query', true, st.start)
    else if (from === 'styled-components' || from === '@emotion/styled') removeImport.add(st), count('import styled-components', true, st.start)
    else if (from === 'prop-types') removeImport.add(st), count('import prop-types', true, st.start) // (the types are the component's props' types; nothing checks at run time)
    else if (from === 'zustand') removeImport.add(st), count('import zustand', true, st.start), extraImports.push(`import { store } from '@qatjs/store'`)
    else if (from === 'react-dom' || from === 'react-dom/client') removeImport.add(st), count('import react-dom', true, st.start), qatImports.add('render')
  }
  // names imported from react (types used bare: `FormEvent`, `ReactNode`)
  const reactNames = new Set()
  for (const st of ast.body) if (st.type === 'ImportDeclaration' && st.source.value === 'react') for (const sp of st.specifiers) if (sp.type === 'ImportSpecifier') reactNames.add(sp.local.name)
  const styledIdent = new Set()
  for (const st of ast.body) if (st.type === 'ImportDeclaration' && (st.source.value === 'styled-components' || st.source.value === '@emotion/styled')) for (const s of st.specifiers) if (s.type === 'ImportDefaultSpecifier' || s.local.name === 'styled') styledIdent.add(s.local.name)

  // styled.tag`…` and styled(Comp)`…` at the top level
  const removeDecl = new Set()
  for (const st of ast.body) {
    const decl = st.type === 'VariableDeclaration' ? st : st.type === 'ExportNamedDeclaration' && st.declaration?.type === 'VariableDeclaration' ? st.declaration : null
    if (!decl) continue
    for (const d of decl.declarations) {
      const init = d.init
      if (init?.type !== 'TaggedTemplateExpression') continue
      const tag = init.tag
      const el = tag.type === 'MemberExpression' && styledIdent.has(tag.object.name) ? tag.property.name : tag.type === 'CallExpression' && styledIdent.has(tag.callee.name) && tag.arguments[0]?.type === 'Literal' ? tag.arguments[0].value : null
      if (!el) continue
      const name = d.id.name
      const cls = kebab(name)
      /** @type {any} */ const interps = []
      let css = ''
      init.quasi.quasis.forEach((/** @type {any} */ q, /** @type {number} */ i) => {
        css += q.value.raw
        const e = init.quasi.expressions[i]
        if (!e) return
        const fn = e.type === 'ArrowFunctionExpression' && e.expression ? e : null
        const uses = fn ? propsUsed(fn) : null
        const ok = fn && uses && !uses.has('theme')
        interps.push({ fn, ok, text: src(e), var: `--${cls}-${i}` })
        css += `var(--${cls}-${i})`
        count('styled interpolation', !!ok, e.start)
        if (!ok) todos.push(`styled ${name}: \${${src(e)}} ${fn ? 'reads the theme' : 'is not a function of props'} — bound as ${`--${cls}-${i}`}, set its value by hand`)
      })
      styled.set(name, { tag: el, cls, css: css.trim(), interps, original: src(init) })
      removeDecl.add(d)
      count('styled component', true, init.start)
      if (decl.declarations.length === 1) removeDecl.add(decl)
    }
  }
  // `X.propTypes = propTypes`, `X.defaultProps = defaultProps` with the object a const beside the
  // component (a common style): the types go with prop-types — the const too, which stayed and
  // read a PropTypes nothing imports; the defaults go where Qat reads them, the props pattern
  /** @type {Set<any>} */ const removeStmt = new Set()
  /** @type {Map<any, string>} a props pattern's property → its default */
  const defaultsAt = new Map()
  {
    /** the top-level `const name = …`: its statement and declarator */
    const constOf = (/** @type {string} */ name) => {
      for (const st of ast.body) if (st.type === 'VariableDeclaration' && st.declarations.length === 1 && st.declarations[0].id.name === name) return { st, d: st.declarations[0] }
      return null
    }
    const uses = (/** @type {string} */ name) => {
      let k = 0
      walk(ast, (/** @type {any} */ x, /** @type {any} */ xp) => void (x.type === 'Identifier' && x.name === name && !(xp?.type === 'MemberExpression' && xp.property === x && !xp.computed) && !(xp?.type === 'Property' && xp.key === x && !xp.shorthand) && k++))
      return k
    }
    /** the object assigned: written there, or a const used nowhere else */
    const objectOf = (/** @type {any} */ right) => {
      if (right.type === 'ObjectExpression') return { object: right, held: null }
      const c = right.type === 'Identifier' && uses(right.name) === 2 ? constOf(right.name) : null
      return c?.d.init?.type === 'ObjectExpression' ? { object: c.d.init, held: c } : null
    }
    /** the function of the component `name`: declared, or a const's — through memo() and forwardRef() */
    const componentFn = (/** @type {string} */ name) => {
      for (const st of ast.body) {
        const f = st.type === 'ExportNamedDeclaration' || st.type === 'ExportDefaultDeclaration' ? st.declaration : st
        if (f?.type === 'FunctionDeclaration' && f.id?.name === name) return f
      }
      let init = constOf(name)?.d.init
      while (init?.type === 'CallExpression' && /^(React\.)?(memo|forwardRef)$/.test(src(init.callee))) init = init.arguments[0]
      return init && /Function/.test(init.type) ? init : null
    }
    for (const st of ast.body) {
      const e = st.type === 'ExpressionStatement' && st.expression.type === 'AssignmentExpression' && st.expression.left.type === 'MemberExpression' && !st.expression.left.computed && st.expression.left.object.type === 'Identifier' ? st.expression : null
      const prop = e?.left.property.name
      if (prop !== 'propTypes' && prop !== 'defaultProps') continue
      const found = objectOf(e.right)
      if (!found) continue
      if (prop === 'propTypes') {
        if (found.held) removeDecl.add(found.held.st)
        continue
      }
      const fn = componentFn(e.left.object.name)
      const param = fn?.params[0]
      const pattern = param?.type === 'AssignmentPattern' ? param.left : param
      if (pattern?.type !== 'ObjectPattern') continue
      /** @type {[any, string][]} */ const placed = []
      let all = true
      for (const p of found.object.properties) {
        if (p.type !== 'Property' || p.computed || p.kind !== 'init' || p.method) all = false
        // (`undefined` is what a prop not given already is)
        else if (p.value.type === 'Identifier' && p.value.name === 'undefined') continue
        else {
          const key = p.key.name ?? p.key.value
          const at = pattern.properties.find((/** @type {any} */ q) => q.type === 'Property' && !q.computed && (q.key.name ?? q.key.value) === key)
          let jsx = false
          walk(p.value, (/** @type {any} */ x) => void (/^JSX/.test(x.type) && (jsx = true)))
          if (!at || at.value.type !== 'Identifier' || jsx) all = false
          else placed.push([at, src(p.value)])
        }
      }
      // (every default has its place, or none moves: half of them in the pattern would say less than the comment does)
      if (!all) continue
      for (const [at, text] of placed) defaultsAt.set(at, text)
      removeStmt.add(st)
      if (found.held) removeDecl.add(found.held.st)
    }
  }
  if (styled.size && !T) {
    // (qx: the rules go in <style>; tsx: next to the file, imported with { scope: 'component' })
  }

  // zustand: export const useCart = create((set, get) => ({ … }))
  for (const st of ast.body) {
    const decl = st.type === 'ExportNamedDeclaration' && st.declaration?.type === 'VariableDeclaration' ? st.declaration : st.type === 'VariableDeclaration' ? st : null
    if (!decl) continue
    for (const d of decl.declarations)
      if (d.init?.type === 'CallExpression' && d.init.callee.name === 'create' && /^use[A-Z]/.test(d.id.name)) {
        const info = zustandStore(d)
        if (info) project.stores.set(d.id.name, info)
      }
  }
  // createContext(default) → a token object carrying the default
  for (const st of ast.body) {
    const decl = st.type === 'ExportNamedDeclaration' && st.declaration?.type === 'VariableDeclaration' ? st.declaration : st.type === 'VariableDeclaration' ? st : null
    if (!decl) continue
    for (const d of decl.declarations) if (d.init?.type === 'CallExpression' && /^(React\.)?createContext$/.test(src(d.init.callee))) project.contexts.set(d.id.name, true)
  }

  function propsUsed(/** @type {any} */ fn) {
    const p = fn.params[0]
    const names = new Set()
    if (!p) return names
    if (p.type === 'Identifier') {
      let bad = false
      walk(fn.body, (/** @type {any} */ n, /** @type {any} */ par) => {
        if (n.type === 'Identifier' && n.name === p.name) {
          if (par?.type === 'MemberExpression' && par.object === n && !par.computed) names.add(par.property.name)
          else bad = true
        }
      })
      return bad ? null : names
    }
    if (p.type === 'ObjectPattern') {
      for (const prop of p.properties) if (prop.type === 'Property' && prop.key.type === 'Identifier') names.add(prop.key.name)
      else return null
      return names
    }
    return null
  }

  function zustandStore(/** @type {any} */ d) {
    const fn = d.init.arguments[0]
    if (fn?.type !== 'ArrowFunctionExpression') return null
    let body = fn.body
    if (body.type === 'ParenthesizedExpression') body = body.expression
    if (body.type !== 'ObjectExpression') return null
    const setName = fn.params[0]?.name
    const getName = fn.params[1]?.name
    const state = []
    /** @type {any} */ const actions = []
    /** @type {any} */ const derived = []
    for (const p of body.properties) {
      const v = p.value
      if (v.type === 'ArrowFunctionExpression' || v.type === 'FunctionExpression') {
        let callsSet = false
        walk(v, (/** @type {any} */ n) => void (n.type === 'CallExpression' && n.callee.name === setName && (callsSet = true)))
        ;(callsSet || v.params.length ? actions : derived).push(p)
      } else state.push(p)
    }
    return { name: lowerFirst(d.id.name.slice(3)), hook: d.id.name, decl: d, setName, getName, state, actions, derived, keys: { state: new Set(state.map((p) => p.key.name)), actions: new Set(actions.map((/** @type {any} */ p) => p.key.name)), derived: new Set(derived.map((/** @type {any} */ p) => p.key.name)) } }
  }

  // ---------------------------------------------------------------- per component: what is reactive
  /** name → { kind, read } — read: how a read of the name is written (T adds `()` where reactive) */
  let scope = new Map()
  /** names shadowed by inner functions while emitting */
  /** @type {any} */ const shadow = []
  /** @type {any} */ const shadowed = (/** @type {any} */ name) => shadow.some((/** @type {any} */ s) => s.has(name))
  const setters = new Map() // setX → x
  const refs = new Set()

  /** does `e` read a state, a memo or a hook's signal — outside the functions written in it? */
  const readsReactive = (/** @type {any} */ e) => {
    let reads = false
    let pure = true
    const visit = (/** @type {any} */ n, /** @type {any} */ par) => {
      if (!n || typeof n.type !== 'string' || !pure) return
      if (/Function/.test(n.type)) return
      if (/^(AssignmentExpression|UpdateExpression|AwaitExpression|YieldExpression|JSXElement|JSXFragment|ClassExpression)$/.test(n.type)) return void (pure = false)
      if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && (setters.has(n.callee.name) || /^use[A-Z]/.test(n.callee.name))) return void (pure = false)
      if (n.type === 'Identifier' && isRead(n, par) && !shadowed(n.name)) {
        const k = scope.get(n.name)
        if (k && (['state', 'derived', 'accessor', 'query'].includes(k.kind) || (k.kind === 'alias' && k.reactive !== false))) reads = true
      }
      for (const key in n) {
        const v = n[key]
        if (Array.isArray(v)) v.forEach((x) => visit(x, n))
        else if (v && typeof v === 'object') visit(v, n)
      }
    }
    visit(e, null)
    return reads && pure
  }

  /** the declarations a hook call becomes (or null to keep the statement) */
  function hookDecl(/** @type {any} */ d, kind = 'const') {
    const init = d.init
    // React computes a body's `const left = todos.filter(…).length` at every render; here the body
    // runs once, and the value would be the first one for good: a derived (D344)
    if (init && kind === 'const' && d.id.type === 'Identifier' && parents.at(-1) === currentComponent?.body && !earlyDepth && !/Function|JSX|^Literal$|^Identifier$/.test(unparen(init).type) && !(init.type === 'CallExpression' && /^(React\.)?use[A-Z]/.test(src(init.callee))) && readsReactive(init)) {
      const text = emit(init)
      scope.set(d.id.name, { kind: 'derived' })
      count('value computed from state', true, init.start)
      need('derived')
      return C() ? `const ${d.id.name} = ${api('derived')}(() => ${/^\s*\{/.test(text) ? `(${text})` : text})` : `let ${d.id.name} = derived(${text})`
    }
    if (init?.type !== 'CallExpression') return null
    const callee = src(init.callee).replace(/^React\./, '')
    const args = init.arguments
    if (callee === 'useState' && d.id.type === 'ArrayPattern') {
      const [v, set] = d.id.elements
      if (!v || v.type !== 'Identifier') return null
      if (set) setters.set(set.name, v.name)
      scope.set(v.name, { kind: 'state' })
      count('useState', true, init.start)
      const a = args[0]
      const initText = !a ? '' : a.type === 'ArrowFunctionExpression' ? `(${emit(a)})()` : emit(a)
      need(('state'))
      return `${C() ? 'const' : 'let'} ${nm(v.name)} = ${api('state')}(${initText})`
    }
    if (callee === 'useMemo') {
      const fn = args[0]
      scope.set(d.id.name, { kind: 'derived' })
      count('useMemo', true, init.start)
      need(('derived'))
      if (C()) return `const ${d.id.name} = ${api('derived')}(${emit(fn)})`
      const body = fn.expression ? emit(fn.body) : `(() => ${emit(fn.body)})()`
      return `let ${d.id.name} = derived(${body})`
    }
    if (callee === 'useCallback') {
      count('useCallback', true, init.start)
      return `const ${d.id.name} = ${emit(args[0])}`
    }
    if (callee === 'useRef') {
      count('useRef', true, init.start)
      refs.add(d.id.name)
      const a = args[0]
      return a && !(a.type === 'Literal' && a.value === null) ? `let ${d.id.name} = ${emit(a)}` : `let ${d.id.name}${T ? ': any' : ''}`
    }
    if (callee === 'useContext') {
      count('useContext', true, init.start)
      qatImports.add('inject')
      const token = src(args[0])
      return `const ${d.id.name} = inject(${token}) ?? ${token}.default`
    }
    if (callee === 'useParams') {
      count('useParams', true, init.start)
      routerImports.add('params')
      if (d.id.type === 'ObjectPattern') {
        for (const p of d.id.properties) scope.set(p.value.name, { kind: 'alias', expr: `routeParams.${p.key.name}`, reactive: false })
        return `const routeParams = params()`
      }
      return `const ${d.id.name} = params()`
    }
    if (callee === 'useSearchParams') {
      count('useSearchParams', true, init.start)
      routerImports.add('query')
      const [sp, set] = d.id.type === 'ArrayPattern' ? d.id.elements : [d.id]
      if (sp) scope.set(sp.name, { kind: 'search' })
      if (set) todos.push(`${set.name}: write each param with query(name, fallback).set(v)`), count('setSearchParams', false, init.start)
      return ''
    }
    if (callee === 'useLocation') {
      // a page is created per navigation: its location at setup is the one it renders
      count('useLocation', true, init.start)
      return `const ${d.id.type === 'Identifier' ? d.id.name : src(d.id)} = window.location`
    }
    if (callee === 'useNavigate') {
      count('useNavigate', true, init.start)
      routerImports.add('navigate')
      return d.id.name === 'navigate' ? '' : `const ${d.id.name} = navigate`
    }
    if (callee === 'useQuery') {
      const opts = args[0]
      if (opts?.type !== 'ObjectExpression') return null
      const get = (/** @type {any} */ k) => opts.properties.find((/** @type {any} */ p) => p.key?.name === k)?.value
      const fn = get('queryFn')
      if (!fn) return null
      const key = get('queryKey')
      const name = d.id.type === 'Identifier' ? d.id.name : (d.id.properties.find((/** @type {any} */ p) => p.key.name === 'data')?.value.name ?? 'query') + 'Query'
      /** @type {Record<string, string>} */
      const map = { data: 'data', isLoading: 'loading', isPending: 'loading', isFetching: 'loading', error: 'error', refetch: 'reload' }
      if (d.id.type === 'ObjectPattern')
        for (const p of d.id.properties) {
          const k = p.key.name
          if (k === 'isError') scope.set(p.value.name, { kind: 'alias', expr: `!!${name}.error${T ? '()' : ''}`, raw: true })
          else if (map[k]) scope.set(p.value.name, { kind: 'alias', expr: `${name}.${map[k]}`, reactive: k !== 'refetch' })
          else todos.push(`useQuery's ${k}: no direct equivalent on load()`), count(`useQuery ${k}`, false, p.start)
        }
      else scope.set(name, { kind: 'query' })
      count('useQuery', true, init.start)
      qatImports.add('load')
      const extra = opts.properties.filter((/** @type {any} */ p) => !['queryKey', 'queryFn'].includes(p.key?.name))
      for (const p of extra) {
        const k = p.key?.name
        const opt = QUERY_OPTIONS[k]
        count(`useQuery ${k}`, !!opt, p.start)
        if (!opt) todos.push(`useQuery option ${k}: no equivalent (original: ${src(p)})`)
      }
      const rest = extra.map((/** @type {any} */ p) => QUERY_OPTIONS[p.key?.name] && `${QUERY_OPTIONS[p.key.name]}: ${emit(p.value)}`).filter(Boolean)
      return `const ${name} = load(${emit(fn)}${key ? `, { key: () => ${emit(key)}${rest.length ? ', ' + rest.join(', ') : ''} }` : rest.length ? `, { ${rest.join(', ')} }` : ''})`
    }
    if (callee === 'useMutation') {
      const opts = args[0]
      if (opts?.type !== 'ObjectExpression' || d.id.type !== 'Identifier') return null
      const get = (/** @type {any} */ k) => opts.properties.find((/** @type {any} */ p) => p.key?.name === k)?.value
      const fn = get('mutationFn')
      if (!fn) return null
      const name = d.id.name
      count('useMutation', true, init.start)
      qatImports.add('state')
      scope.set(name, { kind: 'mutation' })
      scope.set(name + 'Pending', { kind: 'state' })
      const on = (/** @type {any} */ k) => (get(k) ? `(${emit(get(k))})` : null)
      const ok = on('onSuccess')
      const fail = on('onError')
      // (as many arguments as the callback declares: `onSuccess: () => …` called with two is TS2554
      // in .tsx — React Query's own call ignored them, 14 D M3)
      const argsOf = (/** @type {any} */ k, /** @type {string[]} */ all) => {
        const f = get(k)
        return (/^(Arrow)?FunctionExpression$/.test(f?.type ?? '') ? all.slice(0, f.params.length) : all).join(', ')
      }
      const set = (/** @type {any} */ v) => (T ? `${name}Pending.set(${v})` : `${name}Pending = ${v}`)
      // (useMutation → an object with mutate() and a pending state)
      return [
        `${T ? 'const' : 'let'} ${name}Pending = state(false)`,
        `const ${name} = {`,
        `  async mutate(vars${T ? '?: any' : ''}) {`,
        `    ${set('true')}`,
        `    try {`,
        `      const result = await (${emit(fn)})(vars);`,
        ok ? `      ${ok}(${argsOf('onSuccess', ['result', 'vars'])});` : null,
        `      return result`,
        fail ? `    } catch (error) {\n      ;${fail}(${argsOf('onError', ['error', 'vars'])})\n      throw error` : null,
        `    } finally {`,
        `      ${set('false')}`,
        `    }`,
        `  },`,
        `}`,
      ]
        .filter((l) => l !== null)
        .join('\n  ')
    }
    // zustand selector: const items = useCart((s) => s.items)
    const st = project.stores.get(callee)
    if (st) {
      qatImports.add('derived')
      const sel = args[0]
      if (!sel) {
        count('zustand useStore()', false, init.start)
        todos.push(`${callee}() without a selector: read ${st.name}.<field> directly`)
        return `const ${d.id.type === 'Identifier' ? d.id.name : 'store'} = ${st.name}() // TODO:qat ${src(d).replace(/\s*\n\s*/g, ' ')}`
      }
      const param = sel.params[0]?.name
      const body = sel.body
      count('zustand selector', true, init.start)
      // a single field: the store's own signal / computed / action
      const field = body.type === 'MemberExpression' && body.object.name === param ? body.property.name : body.type === 'CallExpression' && body.callee.type === 'MemberExpression' && body.callee.object.name === param && !body.arguments.length ? body.callee.property.name : null
      if (field && st.keys.actions.has(field)) return `const ${d.id.name} = ${st.name}.${field}`
      if (field && (st.keys.state.has(field) || st.keys.derived.has(field))) {
        scope.set(d.id.name, { kind: 'derived' })
        return T ? `const ${d.id.name} = ${st.name}.${field}` : `let ${d.id.name} = derived(${st.name}.${field})`
      }
      scope.set(d.id.name, { kind: 'derived' })
      const expr = source.slice(body.start, body.end).replaceAll(`${param}.`, T ? `${st.name}().` : `${st.name}.`)
      return T ? `const ${d.id.name} = derived(() => ${expr})` : `let ${d.id.name} = derived(${expr})`
    }
    // a hook that returns a tuple or an object written out: the places that hold a state are
    // signals, read as such — `const [open, toggle] = useToggle()`: `open()` (D344)
    const shape = project.hooks?.has(callee) ? project.hookReturns?.get(callee) : null
    // a hook that returns what a context provides: an object of live getters, read as it is
    if (shape?.type === 'context' && d.id.type === 'Identifier') return null
    if (project.hooks?.has(callee) && d.id.type === 'Identifier') {
      // what a project hook returns is an accessor (a signal or computed)
      scope.set(d.id.name, { kind: 'accessor' })
      return null
    }
    if (shape?.type === 'array' && d.id.type === 'ArrayPattern' && d.id.elements.every((/** @type {any} */ e) => !e || e.type === 'Identifier')) {
      d.id.elements.forEach((/** @type {any} */ e, /** @type {number} */ i) => e && shape.kinds[i] && scope.set(e.name, { kind: 'accessor' }))
      count('destructured hook result', true, init.start)
      return `const ${src(d.id)} = ${emit(init)}`
    }
    if (shape?.type === 'object' && d.id.type === 'ObjectPattern' && d.id.properties.every((/** @type {any} */ pr) => pr.type === 'Property' && !pr.computed && pr.value.type === 'Identifier')) {
      for (const pr of d.id.properties) if (shape.keys.has(pr.key.name ?? pr.key.value)) scope.set(pr.value.name, { kind: 'accessor' })
      count('destructured hook result', true, init.start)
      return `const ${src(d.id)} = ${emit(init)}`
    }
    if (project.hooks?.has(callee) && d.id.type === 'ObjectPattern') {
      // const { a, b: { c } } = useX(…): each name reads the hook's accessor (r().a, r().b.c)
      const r = lowerFirst(callee.slice(3)) + 'State'
      /** @type {any} */ const paths = []
      const visit = (/** @type {any} */ pat, /** @type {string} */ path) => {
        for (const p of pat.properties) {
          if (p.type !== 'Property' || p.computed || p.value.type === 'AssignmentPattern') return false
          const key = p.key.name ?? p.key.value
          if (p.value.type === 'Identifier') paths.push([p.value.name, `${path}.${key}`])
          else if (p.value.type === 'ObjectPattern') {
            if (visit(p.value, `${path}.${key}`) === false) return false
          } else return false
        }
      }
      if (visit(d.id, '') !== false) {
        for (const [name, path] of paths) scope.set(name, { kind: 'alias', expr: `${r}${shape?.type === 'context' ? '' : '()'}${path}`, raw: true })
        count('destructured hook result', true, init.start)
        return `const ${r} = ${emit(init)}`
      }
    }
    if (/^use[A-Z]/.test(callee) && callee !== 'useReducer') return null
    if (callee === 'useReducer' && d.id.type === 'ArrayPattern') {
      // the reducer stays a plain function: dispatch(action) sets reducer(state, action)
      const [v, dispatch] = d.id.elements
      const [reducer, initial, initFn] = args
      const S = nm(v.name)
      scope.set(v.name, { kind: 'state' })
      count('useReducer', true, init.start)
      qatImports.add('state')
      const start = initFn ? `${emit(initFn)}(${emit(initial)})` : emit(initial)
      return [`${T ? 'const' : 'let'} ${S} = state(${start})`, dispatch ? `const ${nm(dispatch.name)} = (action${T ? ': any' : ''}) => ${T ? `${S}.set(${emit(reducer)}(${S}(), action))` : `(${S} = ${emit(reducer)}(${S}, action))`}` : null].filter(Boolean).join('\n  ')
    }
    return null
  }

  // ---------------------------------------------------------------- the printer
  /** a node as source, with every rule applied below it (rules call emit for their parts) */
  /** @returns {any} */ function emit(/** @type {any} */ n) {
    if (!n) return ''
    /** @type {any} */ const r = rule(n)
    return r !== undefined ? r : generic(n)
  }

  function withShadow(/** @type {any} */ names, /** @type {any} */ f) {
    shadow.push(names)
    try {
      return f()
    } finally {
      shadow.pop()
    }
  }
  const paramNames = (/** @type {any} */ fn) => {
    const s = new Set()
    for (const p of fn.params) walk(p, (/** @type {any} */ x, /** @type {any} */ par) => void (x.type === 'Identifier' && !(par?.type === 'Property' && par.key === x && !par.shorthand) && s.add(x.name)))
    return s
  }

  const isComponent = (/** @type {any} */ fn, /** @type {any} */ name) => name && /^([A-Z]|use[A-Z])/.test(name) && fn.body?.type === 'BlockStatement'
  /** @type {any} */ let parents = []

  /** @returns {any} */ function rule(/** @type {any} */ n) {
    /** @type {any} */ const par = parents[parents.length - 1]
    if (n === dropParam) return ''
    if (wrapBody && n === wrapBody.node) {
      const { lines } = wrapBody
      wrapBody = null
      return `\0{\n  ${lines.join('\n  ')}\n  return ${emit(n)}\n}\0`
    }
    if (removeStmt.has(n)) return count(n.expression.left.property.name, true, n.start), ''
    if (defaultsAt.has(n)) {
      const d = defaultsAt.get(n)
      defaultsAt.delete(n)
      return `${emit(n)} = ${d}`
    }
    // ---- imports / top level
    if (removeImport.has(n)) return ''
    if (n.type === 'ImportDeclaration' && n.source.value.startsWith('.')) {
      // a zustand hook import becomes the store
      // (an import for its effect — `import './index.css'`, `import './i18n'` — stays: it had no
      // names, and was dropped as if none were used; HospitalRun lost its styles and its i18n, 14 D)
      if (!n.specifiers.length) return src(n)
      /** @type {any} */ const used = n.specifiers.filter((/** @type {any} */ s) => !(routeElements.get(s.local.name) && routesFound) && !(mainRender && s.local.name === mainRender.app && project.routes))
      if (!used.length) return ''
      const specs = used.map((/** @type {any} */ s) => {
        const st = project.stores.get(s.local.name)
        return st ? st.name : src(s)
      })
      n = { ...n, specifiers: used }
      // (a default first, a namespace as itself, the named ones in braces: `* as x` came out as
      // `{ * as x }`, no JavaScript — 14 D)
      const def = used.findIndex((/** @type {any} */ s) => s.type === 'ImportDefaultSpecifier')
      const ns = used.findIndex((/** @type {any} */ s) => s.type === 'ImportNamespaceSpecifier')
      const named = specs.filter((/** @type {any} */ _, /** @type {number} */ i) => i !== def && i !== ns)
      const parts = [...(def >= 0 ? [specs[def]] : []), ...(ns >= 0 ? [specs[ns]] : []), ...(named.length ? [`{ ${named.join(', ')} }`] : [])]
      return `import ${parts.join(', ')} from ${JSON.stringify(n.source.value)}${n.attributes?.length ? ' ' + source.slice(n.source.end, n.end).trim().replace(/;$/, '') : ''}`
    }
    if (removeDecl.has(n)) return ''
    if (n.type === 'VariableDeclarator' && project.stores.get(n.id?.name)?.decl === n) return storeDef(project.stores.get(n.id.name))
    if (n.type === 'VariableDeclarator' && project.contexts.has(n.id?.name) && n.init?.type === 'CallExpression' && /createContext$/.test(src(n.init.callee))) {
      count('createContext', true, n.start)
      return `${n.id.name} = { default: ${n.init.arguments[0] ? emit(n.init.arguments[0]) : 'undefined'} }`
    }
    // memo(C) / forwardRef
    if (n.type === 'CallExpression' && /^(React\.)?memo$/.test(src(n.callee))) return count('memo', true, n.start), emit(n.arguments[0])
    if (n.type === 'CallExpression' && /^(React\.)?forwardRef$/.test(src(n.callee))) {
      const fn = n.arguments[0]
      // (the ref given only to useImperativeHandle: that is expose(), and the wrapper is nothing)
      const refName = fn?.params?.[1]?.type === 'Identifier' ? fn.params[1].name : null
      let other = !refName
      if (refName && fn.body)
        walk(fn.body, (/** @type {any} */ x, /** @type {any} */ xp) => {
          if (x.type === 'Identifier' && x.name === refName && !(xp?.type === 'CallExpression' && xp.arguments[0] === x && /useImperativeHandle$/.test(src(xp.callee))) && !(xp?.type === 'MemberExpression' && xp.property === x && !xp.computed)) other = true
        })
      if (!other && fn.body.type === 'BlockStatement') {
        count('forwardRef', true, n.start)
        dropParam = fn.params[1]
        return component(fn)
      }
      // (the ref only handed on, `ref={ref}`: what stands there — an element, or what a component
      // below exposes — is what this one exposes, once it is there)
      let handed = !!refName && !!fn.body
      if (handed)
        walk(fn.body, (/** @type {any} */ x, /** @type {any} */ xp) => {
          if (x.type === 'Identifier' && x.name === refName && !(xp?.type === 'MemberExpression' && xp.property === x && !xp.computed) && !(xp?.type === 'JSXExpressionContainer' && /\bref=$/.test(source.slice(0, xp.start)))) handed = false
        })
      if (handed && /Function/.test(fn.type)) {
        count('forwardRef', true, n.start)
        dropParam = fn.params[1]
        refs.add(refName)
        qatImports.add('mount')
        qatImports.add('expose')
        const lines = [`let ${nm(refName)}${T ? ': any' : ''}`, `mount(() => expose(${nm(refName)}))`]
        if (fn.body.type === 'BlockStatement') return component(fn, lines)
        // (an arrow that is its markup: a body, so the two lines have where to stand)
        wrapBody = { node: fn.body, lines }
        // (the parentheses around the markup went with it: `=> ({ … })` is an object, not a body)
        return emit(fn)
          .replace(/\(\s*\0/, '')
          .replace(/\0\s*\)/, '')
          .replaceAll('\0', '')
      }
      count('forwardRef', false, n.start)
      todos.push(`forwardRef: a parent’s ref gets what this component expose()s, not an element — expose({ focus: () => forwardedRef.focus() }) what it needs (original: ${src(n).split('\n')[0]} …)`)
      if (fn?.params?.[1]) {
        dropParam = fn.params[1]
        refs.add(fn.params[1].name)
      }
      /** @type {any} */ const out = fn && (fn.type === 'FunctionExpression' || fn.type === 'ArrowFunctionExpression') && fn.body.type === 'BlockStatement' ? component(fn, fn.params[1] ? [`let ${nm(fn.params[1].name)}${T ? ': any' : ''}`] : []) : emit(fn)
      return out
    }
    // `X.propTypes = …` goes with prop-types; `X.defaultProps = …` has no reader here: the defaults
    // belong in the props pattern, which migrate does not rewrite — said, not left as if it worked (D345)
    if (n.type === 'ExpressionStatement' && n.expression.type === 'AssignmentExpression' && n.expression.left.type === 'MemberExpression' && !n.expression.left.computed && par?.type === 'Program') {
      const prop = n.expression.left.property.name
      if (prop === 'propTypes') return count('propTypes', true, n.start), ''
      if (prop === 'defaultProps' || prop === 'displayName') {
        if (prop === 'displayName') return count('displayName', true, n.start), ''
        count('defaultProps', false, n.start)
        todos.push(`${src(n.expression.left)}: Qat reads no defaultProps — write the defaults in the component's props pattern, ({ id = 1 }) (original: ${src(n).split('\n')[0]})`)
        return `// ${src(n).split('\n').join('\n// ')}`
      }
    }
    // React.lazy: an import like any other — `qatjs compress` finds what to load late itself, and
    // there is no lazy() in Qat to call (it was left as it was: undefined when the module ran, D344)
    if (n.type === 'VariableDeclaration' && n.declarations.length === 1 && par?.type === 'Program') {
      const d = n.declarations[0]
      const call = d.init?.type === 'CallExpression' && /^(React\.)?lazy$/.test(src(d.init.callee)) ? d.init.arguments[0] : null
      const body = call?.type === 'ArrowFunctionExpression' ? unparen(call.body) : null
      const imp = body?.type === 'ImportExpression' ? body : body?.type === 'CallExpression' && body.callee.type === 'MemberExpression' && body.callee.property.name === 'then' && body.callee.object.type === 'ImportExpression' ? body.callee.object : null
      if (d.id.type === 'Identifier' && imp?.source.type === 'Literal') {
        // (`.then((m) => ({ default: m.Chart }))`: the named export)
        const picked = imp === body ? null : /default\s*:\s*\w+\.(\w+)/.exec(src(body.arguments[0] ?? body))?.[1]
        if (imp === body || picked) {
          count('React.lazy', true, n.start)
          return `import ${picked ? `{ ${picked === d.id.name ? picked : `${picked} as ${d.id.name}`} }` : d.id.name} from ${src(imp.source)}` + sameLine(n)
        }
      }
    }
    if (n.type === 'AssignmentPattern' && hookDefaults.has(n)) return `${src(n.left)} = () => ${emit(n.right)}`
    // ---- components and hooks
    // a route guard wrapper whose every use became a guard() in routes.js
    if (n.type === 'FunctionDeclaration' && guards.has(n.id?.name)) return count('route guard wrapper', true, n.start), ''
    // usePrevious — a ref written in an effect and read in the render: the value one render ago.
    // Here nothing renders again: it is the value before the last change, which `watch` hands over (D345)
    if (n.type === 'FunctionDeclaration' && /^use[A-Z]/.test(n.id?.name ?? '') && n.params.length === 1 && n.params[0].type === 'Identifier' && n.body.body.length === 3) {
      const [a, b, c] = n.body.body
      const ref = a.type === 'VariableDeclaration' && a.declarations[0]?.init?.type === 'CallExpression' && /useRef$/.test(src(a.declarations[0].init.callee)) ? a.declarations[0].id.name : null
      const v = n.params[0].name
      const sets = ref && b.type === 'ExpressionStatement' && /useEffect$/.test(src(b.expression.callee ?? b)) && new RegExp(`^\\(\\)\\s*=>\\s*\\{?\\s*\\(?${ref}\\.current\\s*=\\s*${v}\\)?;?\\s*\\}?$`).test(src(b.expression.arguments[0]))
      if (sets && c.type === 'ReturnStatement' && src(c.argument ?? c) === `${ref}.current`) {
        count('custom hook', true, n.start)
        count('previous value (useRef + useEffect)', true, a.start)
        runtimeImports.add('signal').add('watch')
        return `function ${n.id.name}(${v}) {\n  const previous = signal(undefined)\n  ${rt('watch')}(${v}, (_now, before) => previous.set(before))\n  return previous\n}`
      }
    }
    if (n.type === 'FunctionDeclaration' && isComponent(n, n.id?.name)) return component(n)
    if (n.type === 'VariableDeclarator' && (n.init?.type === 'ArrowFunctionExpression' || n.init?.type === 'FunctionExpression') && isComponent(n.init, n.id?.name)) {
      return `${n.id.name}${n.id.typeAnnotation ? src(n.id.typeAnnotation) : ''} = ${component(n.init, [], n.id.name)}`
    }
    // inner functions shadow names
    if ((n.type === 'ArrowFunctionExpression' || n.type === 'FunctionExpression' || n.type === 'FunctionDeclaration') && scope.size) {
      const names = paramNames(n)
      if (n.body?.type === 'BlockStatement') for (const st of n.body.body) if (st.type === 'VariableDeclaration') for (const d of st.declarations) d.id.type === 'Identifier' && names.add(d.id.name)
      if (!names.size) return undefined
      return withShadow(names, () => generic(n))
    }
    // ---- statements inside a component
    if (n.type === 'VariableDeclaration' && scope.size !== undefined && inComponent) {
      const parts = n.declarations.map((/** @type {any} */ d) => [d, hookDecl(d, n.kind)])
      if (parts.every((/** @type {any} */ [, r]) => r === null)) return undefined
      const keep = parts.filter((/** @type {any} */ [, r]) => r === null)
      const made = parts.filter((/** @type {any} */ [, r]) => r !== null).map((/** @type {any} */ [, r]) => r).filter(Boolean)
      return [...made, ...keep.map((/** @type {any} */ [d]) => `${n.kind} ${emit(d)}`)].join('\n  ') + sameLine(n)
    }
    if (n.type === 'ExpressionStatement' && inComponent && n.expression.type === 'CallExpression') {
      const callee = src(n.expression.callee).replace(/^React\./, '')
      const [fn, deps] = n.expression.arguments
      if (callee === 'useEffect' || callee === 'useLayoutEffect') {
        const once = deps?.type === 'ArrayExpression' && deps.elements.length === 0
        count(callee, true, n.start)
        need((once ? 'mount' : 'effect'))
        return `${api(once ? 'mount' : 'effect')}(${emit(fn)})` + sameLine(n)
      }
    }
    // ---- calls
    if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && setters.has(n.callee.name) && !shadowed(n.callee.name)) {
      const v = nm(setters.get(n.callee.name))
      const a = n.arguments[0]
      count('setState call', true, n.start)
      // (a hook is plain JS over the runtime's signals: `set` stores a function it is given — the updater is `update`)
      if (hookMode && (a?.type === 'ArrowFunctionExpression' || a?.type === 'FunctionExpression')) return `${v}.update(${emit(a)})`
      if (C()) return `${v}.set(${a ? emit(a) : 'undefined'})`
      if (a?.type === 'ArrowFunctionExpression' && a.expression && a.params.length === 1 && a.params[0].type === 'Identifier') {
        const p = a.params[0].name
        // x = <body with the parameter as x>
        const body = withShadow(new Set(), () => emit(a.body))
        // (the parameter's name as a property, a key or in a string — `(x) => x.filter((i) => i.x !== id)` —
        // is not the parameter: there the function is kept and called with the value)
        if (new RegExp(`[.'"\`]\\s*${p}\\b|\\b${p}\\s*:`).test(body)) return `(${v} = (${emit(a)})(${v}))`
        return `(${v} = ${body.replace(new RegExp(`\\b${p}\\b`, 'g'), v)})`
      }
      return `(${v} = ${a ? emit(a) : 'undefined'})`
    }
    if (n.type === 'Identifier' && setters.has(n.name) && !shadowed(n.name) && !(par?.type === 'CallExpression' && par.callee === n) && isRead(n, par)) {
      const v = nm(setters.get(n.name))
      // (a parameter of the state's own name is the state no more: `(value) => (value = value)` set nothing)
      const p = v === 'value' ? 'next' : 'value'
      return C() ? `((${p}) => ${v}.set(${p}))` : `((${p}) => (${v} = ${p}))`
    }
    // a component's result computed from state (`return article.match({ some: (a) => <X/> })`,
    // `return children(value)`): a function, so it re-runs when what it reads changes
    if (n.type === 'ReturnStatement' && n.argument && inComponent && !hookMode && !earlyDepth && nearestFunction() === currentComponent) {
      const arg = unparen(n.argument)
      const renderCall = arg.type === 'CallExpression' && /^(props\.)?(children|render\w*)$/.test(src(arg.callee))
      const nested = !producesJSX(arg) && arg.type !== 'ArrowFunctionExpression' && containsJSX(arg)
      if (renderCall || nested) {
        count(renderCall ? 'render prop / children call' : 'computed result', true, n.start)
        return `return () => (${withParent(n, () => emit(n.argument))})`
      }
    }
    // … and in a tuple or an object it returns: `return [on, toggle]` gives the signal `on`
    if (n.type === 'ReturnStatement' && hookMode && nearestFunction() === currentComponent && (n.argument?.type === 'ArrayExpression' || n.argument?.type === 'ObjectExpression')) {
      for (const e of n.argument.type === 'ArrayExpression' ? n.argument.elements : n.argument.properties.map((/** @type {any} */ pr) => (pr.type === 'Property' ? pr.value : null)))
        if (e?.type === 'Identifier' && ['state', 'derived'].includes(scope.get(e.name)?.kind)) bare.add(e)
      // (a shorthand's name is visited as its key)
      if (n.argument.type === 'ObjectExpression') for (const pr of n.argument.properties) if (pr.type === 'Property' && pr.shorthand && bare.has(pr.value)) bare.add(pr.key)
    }
    if (n.type === 'ReturnStatement' && hookMode && nearestFunction() === currentComponent && n.argument?.type === 'MemberExpression' && n.argument.property.name === 'current' && refs.has(n.argument.object.name)) {
      count('a ref read as the hook’s result', false, n.start)
      todos.push(`${src(n.argument)} returned by a hook: a ref's value at setup, once — hold it in a signal the hook returns (or watch(src, (now, before) => …) for a previous value)`)
    }
    // a hook returns its signal (an accessor), not the value
    if (n.type === 'ReturnStatement' && hookMode && n.argument?.type === 'Identifier' && ['state', 'derived'].includes(scope.get(n.argument.name)?.kind)) return `return ${nm(n.argument.name)}`
    // useContext(X) where it is not a declaration's whole value (`const useAuth = () => useContext(Auth)`)
    if (n.type === 'CallExpression' && /^(React\.)?useContext$/.test(src(n.callee)) && n.arguments.length === 1 && !(par?.type === 'VariableDeclarator' && par.init === n && inComponent && !hookMode)) {
      count('useContext', true, n.start)
      // (in a hook that is an arrow — `const useAuth = () => useContext(Auth)` — as in any other)
      const inHook = hookMode || /^use[A-Z]/.test(parents.findLast((/** @type {any} */ x) => x.type === 'VariableDeclarator')?.id?.name ?? '')
      inHook ? runtimeImports.add('inject') : qatImports.add('inject')
      const token = src(n.arguments[0])
      return `(${inHook ? rt('inject') : 'inject'}(${token}) ?? ${token}.default)`
    }
    // useId(): an id of its own
    if (n.type === 'CallExpression' && /^(React\.)?useId$/.test(src(n.callee)) && !n.arguments.length) return count('useId', true, n.start), "`id-${Math.random().toString(36).slice(2, 8)}`"
    // useImperativeHandle(ref, () => handle): what the component exposes to a parent's ref
    if (n.type === 'CallExpression' && /^(React\.)?useImperativeHandle$/.test(src(n.callee)) && /Function/.test(n.arguments[1]?.type ?? '')) {
      const fn = n.arguments[1]
      count('useImperativeHandle', true, n.start)
      qatImports.add('expose')
      return `expose(${fn.body.type === 'BlockStatement' ? `(${emit(fn)})()` : emit(unparen(fn.body))})`
    }
    // useLocation() inline (a page is created per navigation: its location at setup is the one it renders)
    if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name === 'useLocation' && !n.arguments.length) return count('useLocation', true, n.start), 'window.location'
    // a project hook: its arguments become accessors
    if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && project.hooks?.has(n.callee.name) && !shadowed(n.callee.name)) {
      count('custom hook call', true, n.start)
      const kinds = project.hookParams?.get(n.callee.name) ?? []
      return `${n.callee.name}(${n.arguments.map((/** @type {any} */ a, /** @type {any} */ i) => (kinds[i] === 'function' ? withParent(n, () => emit(a)) : `() => ${arrowBody(withParent(n, () => emit(a)))}`)).join(', ')})`
    }
    // searchParams.get('x') → query('x', '')
    if (n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && scope.get(n.callee.object.name)?.kind === 'search' && n.callee.property.name === 'get') {
      count('searchParams.get', true, n.start)
      return `query(${emit(n.arguments[0])}, '')()`
    }
    // mutation members
    if (n.type === 'MemberExpression' && !n.computed && scope.get(n.object.name)?.kind === 'mutation' && !shadowed(n.object.name)) {
      if (n.property.name === 'isPending' || n.property.name === 'isLoading') return T ? `${n.object.name}Pending()` : `${n.object.name}Pending`
      if (n.property.name === 'mutate' || n.property.name === 'mutateAsync') return `${n.object.name}.mutate`
    }
    // ref.current → ref
    if (n.type === 'MemberExpression' && !n.computed && n.property.name === 'current' && n.object.type === 'Identifier' && refs.has(n.object.name) && !shadowed(n.object.name)) return count('ref.current', true, n.start), n.object.name
    // reactive reads (tsx: a call; aliases in both)
    if (n.type === 'Identifier' && scope.has(n.name) && !shadowed(n.name) && isRead(n, par)) {
      const s = scope.get(n.name)
      const shorthand = par?.type === 'Property' && par.shorthand
      if (bare.has(n)) return shorthand && nm(n.name) !== n.name ? `${n.name}: ${nm(n.name)}` : nm(n.name)
      let out
      if (s.kind === 'alias') out = s.raw ? s.expr : C() && s.reactive !== false ? `${s.expr}()` : s.expr
      else if (s.kind === 'state' || s.kind === 'derived' || s.kind === 'query' || s.kind === 'accessor') out = C() || s.kind === 'accessor' ? `${nm(n.name)}()` : nm(n.name)
      else return undefined
      return shorthand ? `${n.name}: ${out}` : out
    }
    if (n.type === 'Identifier' && renames.has(n.name) && !(par?.type === 'MemberExpression' && par.property === n && !par.computed) && !(par?.type === 'Property' && par.key === n && !par.shorthand) && par?.type !== 'JSXAttribute') {
      return par?.type === 'Property' && par.shorthand ? `${n.name}: ${nm(n.name)}` : nm(n.name)
    }
    // a component body: what its JSX provides goes first
    if (n === bodyOf) {
      bodyOf = null
      const mark = bodyMark
      // React's early return (`if (!user) return <Login />`) re-runs with the render; in Qat setup runs
      // once, so from the first early return on, the body is the component's result: a function,
      // re-run when what it reads changes (the statements before it stay setup)
      const stmts = n.body
      const early = hookMode ? -1 : stmts.findIndex((/** @type {any} */ st) => st.type === 'IfStatement' && hasReturn(st))
      let text
      if (early < 0) text = generic(n)
      else {
        count('early return', true, stmts[early].start)
        const range = (/** @type {any} */ from, /** @type {any} */ to) => {
          let out = ''
          let at = from === 0 ? n.start + 1 : stmts[from - 1].end
          for (let k = from; k < to; k++) {
            out += source.slice(at, stmts[k].start) + withParent(n, () => emit(stmts[k]))
            at = stmts[k].end
          }
          return out
        }
        // (the statements before it first: its hooks are declared there — emitted after the rest,
        // a `setOpen(…)` below the early return was not known for a setter yet, and stayed a call
        // of a function that no longer exists)
        const head = range(0, early)
        earlyDepth++
        let tail
        try {
          tail = range(early, stmts.length)
        } finally {
          earlyDepth--
        }
        const indent = /\n([ \t]*)$/.exec(source.slice(0, stmts[early].start))?.[1] ?? '  '
        text = '{' + head + `\n${indent}return () => {` + tail.replace(/\n/g, '\n  ') + `\n${indent}}` + source.slice(stmts[stmts.length - 1].end, n.end)
      }
      /** @type {any} */ const mine = provides.splice(mark)
      if (!mine.length) return text
      const at = text.lastIndexOf('\n  return')
      return at < 0 ? `{\n  ${mine.join('\n  ')}${text.slice(1)}` : text.slice(0, at) + `\n  ${mine.join('\n  ')}` + text.slice(at)
    }
    // const client = new QueryClient()
    if (n.type === 'VariableDeclaration' && n.declarations.length === 1 && n.declarations[0].init?.type === 'NewExpression' && n.declarations[0].init.callee.name === 'QueryClient') return count('QueryClient', true, n.start), ''
    // ReactDOM.createRoot(el).render(<App />) / ReactDOM.render(<App />, el)
    if (n.type === 'ExpressionStatement' && mainRender?.node === n) {
      count('createRoot().render', true, n.start)
      qatImports.add('render')
      // (in TypeScript, getElementById may be null: React's createRoot took it, Qat's render wants a node)
      const el = lang === 'tsx' && /^document\.(getElementById|querySelector)\(/.test(mainRender.el) && !mainRender.el.endsWith('!') ? mainRender.el + '!' : mainRender.el
      return project.routes ? `render(routes, ${el})` : `render(${mainRender.app}, ${el})`
    }
    // React's types → the DOM's and Qat's
    if (n.type === 'TSTypeReference') {
      const tn = n.typeName
      // (React.X, an X imported from react, and the global JSX.Element)
      const name = tn.type === 'TSQualifiedName' && tn.left.name === 'React' ? tn.right.name : tn.type === 'TSQualifiedName' && tn.left.name === 'JSX' && tn.right.name === 'Element' ? 'JSX.Element' : tn.type === 'Identifier' && reactNames.has(tn.name) ? tn.name : null
      const args = n.typeArguments?.params ?? []
      const mapped = name && reactType(name, args.map((/** @type {any} */ a) => emit(a)))
      if (mapped) {
        count('React type', true, n.start)
        if (/QatNode/.test(mapped)) typeImports.add('QatNode')
        return mapped
      }
    }
    // ---- JSX
    if (n.type === 'JSXFragment') return fragment(n)
    if (n.type === 'JSXElement') return element(n)
    if (n.type === 'JSXExpressionContainer' && (par?.type === 'JSXElement' || par?.type === 'JSXFragment')) return container(n)
    return undefined
  }
  function generic(/** @type {any} */ n) {
    let out = ''
    let at = n.start
    parents.push(n)
    for (const c of children(n)) {
      if (c.start < at) continue
      // (a parameter that goes takes the comma before it: `(props,\n ref,\n)` was `(props,\n ,\n)`, no JavaScript)
      if (c === dropParam) out = (out + source.slice(at, c.start)).replace(/,\s*$/, '')
      else out += source.slice(at, c.start) + emit(c)
      at = c.end
    }
    parents.pop()
    return out + source.slice(at, n.end)
  }

  function isRead(/** @type {any} */ n, /** @type {any} */ par) {
    if (!par) return true
    if (par.type === 'MemberExpression' && par.property === n && !par.computed) return false
    if (par.type === 'Property' && par.key === n && !par.shorthand) return false
    if (par.type === 'VariableDeclarator' && par.id === n) return false
    if (par.type === 'JSXAttribute' || par.type === 'JSXMemberExpression' || par.type === 'JSXNamespacedName') return false
    if ((par.type === 'FunctionDeclaration' || par.type === 'ArrowFunctionExpression' || par.type === 'FunctionExpression') && par.params.includes(n)) return false
    if (par.type === 'ImportSpecifier' || par.type === 'ExportSpecifier') return false
    return true
  }

  let inComponent = false
  let madeComponent = false
  /** @type {any} */ let currentComponent = null
  /** @type {any} */ const nearestFunction = () => [...parents].reverse().find((p) => /Function/.test(p.type)) ?? null
  const containsJSX = (/** @type {any} */ e) => {
    let found = false
    walk(e, (/** @type {any} */ x) => {
      if (found) return false
      if (x.type === 'JSXElement' || x.type === 'JSXFragment') found = true
    })
    return found
  }
  /** @type {any} */ let dropParam = null
  /** @type {{ node: any, lines: string[] } | null} an arrow's expression body that becomes a block, these lines first */
  let wrapBody = null
  let bodyMark = 0
  function component(/** @type {any} */ fn, /** @type {any} */ first = [], name = fn.id?.name) {
    /** @type {any} */ const prev = [scope, inComponent, bodyOf, hookMode, currentComponent]
    currentComponent = fn
    scope = new Map()
    inComponent = true
    bodyOf = fn.body
    hookMode = /^use[A-Z]/.test(name ?? '')
    if (!hookMode) madeComponent = true
    if (hookMode) {
      count('custom hook', true, fn.start)
      const kinds = paramKinds(fn)
      fn.params.forEach((/** @type {any} */ p, /** @type {any} */ i) => {
        if (kinds[i] !== 'value') return
        if (p.type === 'Identifier') scope.set(p.name, { kind: 'accessor' })
        // (a default is an accessor too, as the argument it stands in for: `initial = () => false`)
        else if (p.type === 'AssignmentPattern' && p.left.type === 'Identifier') scope.set(p.left.name, { kind: 'accessor' }), hookDefaults.add(p)
      })
    }
    bodyMark = provides.length
    provides.push(...first)
    try {
      return withShadow(new Set(), () => generic(fn))
    } finally {
      ;[scope, inComponent, bodyOf, hookMode, currentComponent] = prev
    }
  }

  // main.jsx: the render call
  /** @type {any} */ let mainRender = null
  for (const st of ast.body) {
    const e = st.type === 'ExpressionStatement' && st.expression
    if (e?.type !== 'CallExpression' || e.callee.type !== 'MemberExpression' || e.callee.property.name !== 'render') continue
    const target = e.callee.object
    const el = target.type === 'CallExpression' && /createRoot$/.test(src(target.callee)) ? target.arguments[0] : /^(ReactDOM\.)?render$/.test(src(e.callee)) ? e.arguments[1] : null
    let jsx = e.arguments[0]
    while (jsx?.type === 'JSXElement' && /StrictMode$/.test(src(jsx.openingElement.name))) jsx = meaningfulKids(jsx)[0]
    if (el && jsx?.type === 'JSXElement') mainRender = { node: st, el: src(el), app: src(jsx.openingElement.name) }
  }
  function meaningfulKids(/** @type {any} */ el) {
    return el.children.filter((/** @type {any} */ k) => !(k.type === 'JSXText' && !k.value.trim()))
  }
  let routesFound = false
  walk(ast, (/** @type {any} */ n) => void (n.type === 'JSXElement' && /^(Routes|Switch)$/.test(n.openingElement.name.name) && (routesFound = true)))

  function storeDef(/** @type {any} */ st) {
    count('zustand create', true, st.decl.start)
    const sName = 's'
    const fix = (/** @type {string} */ text) => text.replaceAll(`${st.getName}()`, sName)
    const action = (/** @type {any} */ p) => {
      const v = p.value
      const params = v.params.map(src).join(', ')
      // set((s) => ({ k: expr })) / set({ k: v }) → s.k = …
      let body = v.body
      const sets = []
      let other = false
      const stmts = body.type === 'BlockStatement' ? body.body : [{ type: 'ExpressionStatement', expression: body }]
      for (const s of stmts) {
        const e = s.expression
        if (s.type === 'ExpressionStatement' && e?.type === 'CallExpression' && e.callee.name === st.setName) {
          let a = e.arguments[0]
          let param = null
          if (a.type === 'ArrowFunctionExpression') (param = a.params[0]?.name), (a = a.body)
          if (a.type === 'ParenthesizedExpression') a = a.expression
          if (a.type !== 'ObjectExpression') {
            other = true
            continue
          }
          for (const prop of a.properties) {
            let val = fix(source.slice(prop.value.start, prop.value.end))
            if (param && param !== sName) val = val.replace(new RegExp(`\\b${param}\\.`, 'g'), sName + '.')
            sets.push(`${sName}.${prop.key.name} = ${val}`)
          }
        } else other = true
      }
      count('zustand action', !other, p.start)
      if (other) {
        todos.push(`store action ${p.key.name}: rewrite set()/get() as writes to the state (original: ${src(p)})`)
        return `    ${p.key.name}(${sName}${params ? ', ' + params : ''}) {\n      // TODO:qat ${src(v).replace(/\n/g, '\n      // ')}\n    },`
      }
      return `    ${p.key.name}(${sName}${params ? ', ' + params : ''}) {\n      ${sets.join('\n      ')}\n    },`
    }
    const derived = (/** @type {any} */ p) => {
      count('zustand derived', true, p.start)
      const v = p.value
      return `    ${p.key.name}: (${sName}) => ${fix(source.slice(v.body.start, v.body.end))},`
    }
    return `${st.name} = store({\n  name: ${JSON.stringify(st.name)},\n  state: {\n${st.state.map((/** @type {any} */ p) => `    ${src(p)},`).join('\n')}\n  },\n${st.derived.length ? `  derived: {\n${st.derived.map(derived).join('\n')}\n  },\n` : ''}${st.actions.length ? `  actions: {\n${st.actions.map(action).join('\n')}\n  },\n` : ''}})`
  }

  // ---- JSX helpers
  const meaningful = (/** @type {any} */ kids) => kids.filter((/** @type {any} */ k) => !(k.type === 'JSXText' && !k.value.trim()))
  function fragment(/** @type {any} */ n) {
    count('fragment', true, n.start)
    /** @type {any} */ const par = parents[parents.length - 1]
    const atRoot = !par || par.type === 'ReturnStatement' || par.type === 'ArrowFunctionExpression' || par.type === 'ParenthesizedExpression'
    // (.qx: several roots, each apart from the next — two that touch are QX-ADJACENT-ROOTS — and in
    // parentheses where the fragment was a `return`'s or an arrow's own: a root on the next line is
    // another statement)
    // (a comment in braces among the roots: a comment — first of them, its braces were an object's)
    const piece = (/** @type {any} */ c) => (atRoot && !T && c.type === 'JSXExpressionContainer' && c.expression.type === 'JSXEmptyExpression' ? source.slice(c.start + 1, c.end - 1).trim() : withParent(n, () => emit(c)))
    const inner = n.children.map((/** @type {any} */ c, /** @type {number} */ i) => piece(c) + (atRoot && !T && c.type !== 'JSXText' && n.children[i + 1] && n.children[i + 1].type !== 'JSXText' ? '\n' : '')).join('')
    // (`return <>{ok ? children : fallback}</>`: the expression itself — `return {ok ? …}` is no JavaScript)
    const only = meaningful(n.children)
    if (atRoot && !T && only.length === 1 && only[0].type === 'JSXExpressionContainer' && only[0].expression.type !== 'JSXEmptyExpression') {
      const text = withParent(n, () => emit(only[0].expression))
      return par?.type === 'ParenthesizedExpression' ? text : `(${text})`
    }
    // (in parentheses already — the parser keeps none of them in the tree: not a second pair)
    const wrapped = /\(\s*$/.test(source.slice(0, n.start)) && /^\s*\)/.test(source.slice(n.end))
    if (atRoot && !T && par && par.type !== 'ParenthesizedExpression' && !wrapped && only.length > 1) return `(${inner})`
    if (atRoot && T)
      return `[\n${meaningful(n.children)
        .map((/** @type {any} */ c) => withParent(n, () => (c.type === 'JSXText' ? JSON.stringify(c.value.trim()) : c.type === 'JSXExpressionContainer' ? (container(c) ?? emit(c.expression)) : emit(c))))
        .join(',\n')},\n]`
    return inner.trim() ? inner.replace(/^\s*\n/, '\n').replace(/\n\s*$/, '\n') : inner
  }
  /** an expression as an arrow's body: an object literal in parentheses (`() => { a }` is a block) */
  function arrowBody(/** @type {string} */ text) {
    return text.trimStart().startsWith('{') ? `(${text})` : text
  }
  function withParent(/** @type {any} */ p, /** @type {any} */ f) {
    parents.push(p)
    try {
      return f()
    } finally {
      parents.pop()
    }
  }
  const attrName = (/** @type {any} */ a) => (a.name.type === 'JSXNamespacedName' ? `${a.name.namespace.name}:${a.name.name.name}` : a.name.name)

  function element(/** @type {any} */ n) {
    const open = n.openingElement
    const tagName = open.name.type === 'JSXIdentifier' ? open.name.name : src(open.name)
    // a wrapper's content: its children (through nested wrappers); at a .tsx root several are an array
    const inner = () => {
      /** @type {any} */ const par = parents[parents.length - 1]
      // (only a component's result becomes an array; inside a block the children are concatenated)
      const atRoot = par?.type === 'ReturnStatement' || par?.type === 'ParenthesizedExpression' || par?.type === 'ArrowFunctionExpression'
      // (.qx, a wrapper whose whole content is one expression — `<Ctx.Provider>{children}</Ctx.Provider>`:
      // the expression itself; `return {children}` was an object, and the component none, D345)
      if (atRoot && !T && jsxDepth === 0) {
        const only = meaningfulKids(n)
        if (only.length === 1 && only[0].type === 'JSXExpressionContainer' && only[0].expression.type !== 'JSXEmptyExpression') {
          const block = withParent(n, () => container(only[0]))
          if (block == null) return withParent(n, () => emit(only[0].expression))
        }
      }
      if (!atRoot || !T || jsxDepth > 0) return n.children.map((/** @type {any} */ c) => withParent(n, () => emit(c))).join('')
      /** @type {any} */ const kids = []
      const flat = (/** @type {any} */ el) => {
        for (const k of meaningfulKids(el)) {
          const name = k.type === 'JSXElement' && src(k.openingElement.name)
          if (name && WRAPPERS.test(name)) count(`<${name}>`, true, k.start), flat(k)
          else if (name && /\.Provider$/.test(name)) providerOf(k), flat(k)
          else kids.push([el, k])
        }
      }
      flat(n)
      /** @type {any} */ const out = kids.map((/** @type {any} */ [el, k]) => withParent(el, () => (k.type === 'JSXExpressionContainer' ? (container(k) ?? emit(k.expression)) : k.type === 'JSXText' ? JSON.stringify(k.value.trim()) : emit(k))))
      return out.length === 1 ? out[0] : `[\n${out.join(',\n')},\n]`
    }
    // (<Fragment> and <React.Fragment> with no key are `<>`: its children as roots, as that one's)
    if (/^(React\.)?Fragment$/.test(tagName) && !n.openingElement.attributes.length) return fragment(n)
    // wrappers React needs and Qat does not: their children stay
    if (WRAPPERS.test(tagName)) {
      // (HashRouter: Qat's routes are paths — /#/x links become /x, and the entry sends old /#/ URLs to their path)
      count(`<${tagName}>`, true, n.start)
      if (tagName === 'HashRouter') project.hashRouter = true
      return inner()
    }
    // <Ctx.Provider value={…}> → provide(Ctx, …) in the component (an object literal becomes live getters)
    if (/\.Provider$/.test(tagName)) return providerOf(n), inner()
    // <Routes><Route path element={<Page />} /></Routes> → routes.js; here the outlet
    // <Routes> (v6) / <Switch> (v5) → routes.js; here the outlet
    if (tagName === 'Routes' || tagName === 'Switch') {
      const entries = []
      for (const r of routeKids(n)) {
        const rt = r.openingElement.name.name
        const path = attrOf(r, 'index') ? '/' : attrOf(r, 'path')?.value?.value ?? (rt === 'Redirect' ? attrOf(r, 'from')?.value?.value ?? '*' : null)
        // <Route path="*"><Redirect to="/" /></Route>, <Redirect from to />
        const kids = meaningfulKids(r)
        const redirectEl = rt === 'Redirect' ? r : kids.length === 1 && kids[0].type === 'JSXElement' && kids[0].openingElement.name.name === 'Redirect' ? kids[0] : null
        const to = redirectEl && attrOf(redirectEl, 'to')?.value?.value
        const page = !redirectEl && routeElements.get(pageOf(r) ?? '')
        if (path == null || (!page && !to)) {
          count('<Route>', false, r.start)
          todos.push(`route ${path ?? '(no path)'}: add it to routes.js by hand (original: ${src(r).replace(/\s+/g, ' ')})`)
          continue
        }
        // a wrapper of <Route> (an auth check, usually): a guard wrapper (above) becomes guard(); another stays to write
        const wrapper = rt !== 'Route' && rt !== 'Redirect'
        const g = wrapper ? guards.get(rt) : null
        /** @type {any} */ let guard = null
        if (g) {
          // the condition with the use's props in place of the wrapper's: userIsLogged={x} → x
          /** @type {any[]} */ const subs = []
          /** @type {Set<string>} */ const locals = new Set()
          /** @type {any[]} */ const imports = []
          walk(g.cond, (/** @type {any} */ x, /** @type {any} */ pp) => {
            if (x.type !== 'Identifier' || !g.props.has(x.name) || (pp?.type === 'MemberExpression' && pp.property === x && !pp.computed)) return
            const a = attrOf(r, x.name)
            const v = !a ? 'undefined' : !a.value ? 'true' : a.value.type === 'JSXExpressionContainer' ? src(a.value.expression) : src(a.value)
            if (a?.value?.type === 'JSXExpressionContainer')
              walk(a.value.expression, (/** @type {any} */ y, /** @type {any} */ yp) => {
                if (y.type !== 'Identifier' || (yp?.type === 'MemberExpression' && yp.property === y && !yp.computed) || (yp?.type === 'Property' && yp.key === y && !yp.shorthand)) return
                if (imported.has(y.name)) imports.push([y.name, imported.get(y.name)])
                else if (!(y.name in globalThis)) locals.add(y.name)
              })
            subs.push([x.start, x.end, /^[\w$.]+(\(\))?$/.test(v) ? v : `(${v})`])
          })
          // the route renders when the redirect's condition is false: !cond (or cond's operand when it is !x)
          const neg = g.cond.type === 'UnaryExpression' && g.cond.operator === '!'
          const base = neg ? g.cond.argument : g.cond
          let text = src(base)
          for (const [a, b, v] of subs.sort((p, q) => q[0] - p[0])) text = text.slice(0, a - base.start) + v + text.slice(b - base.start)
          guard = { cond: neg ? text : /^[\w$.]+(\(\))?$/.test(text) ? `!${text}` : `!(${text})`, redirect: g.to, imports, locals: [...locals], of: currentComponent?.id?.name ?? 'the layout' }
          count('route guard wrapper', !locals.size, r.start)
        } else {
          count(wrapper ? 'route guard wrapper' : '<Route>', !wrapper, r.start)
          if (wrapper) todos.push(`<${rt}> around ${path}: write its check as guard(() => …, page(…), { redirect }) in routes.js (original: ${src(r.openingElement).replace(/\s+/g, ' ')})`)
        }
        let full = path === '*' ? '*' : ('/' + path).replace(/\/+/g, '/').replace(/(.)\/$/, '$1')
        // react-router v5 without `exact` matches the path's prefix: the rest of it is `/**`
        if (tagName === 'Switch' && !attrOf(r, 'exact') && full !== '*' && full !== '/' && rt !== 'Redirect') full += '/**'
        const entry = to ? { redirect: to } : guard ? { ...page, guard } : page
        // an optional param is two routes
        if (/:\w+\?$/.test(full)) entries.push([full.replace(/\/:\w+\?$/, '') || '/', entry], [full.replace(/\?$/, ''), entry])
        else entries.push([full, entry])
      }
      routesFound = true
      // the component holding the routes is the layout: by its export name
      /** @type {any} */ const name = currentComponent?.id?.name ?? parents.findLast((/** @type {any} */ p) => p.type === 'VariableDeclarator')?.id?.name
      /** @type {any} */ const isDefault = ast.body.some((/** @type {any} */ st) => st.type === 'ExportDefaultDeclaration' && (st.declaration === currentComponent || st.declaration?.name === name))
      project.routes = { layout: file, layoutName: isDefault || !name ? 'default' : name, entries }
      count(`<${tagName}>`, true, n.start)
      return '<qat-outlet />'
    }
    const st = styled.get(tagName)
    const isLink = (tagName === 'Link' || tagName === 'NavLink') && true
    let tag = st ? st.tag : isLink ? 'a' : tagName
    // (a NavLink that only links is an <a>: the router says which link is the current page, D351.
    // One that named a class or a style for it has a stylesheet rule to write: said)
    const navStyled = tagName === 'NavLink' && open.attributes.some((/** @type {any} */ a) => a.type === 'JSXAttribute' && (/^active(ClassName|Style)$/.test(attrName(a)) || (/^(className|style)$/.test(attrName(a)) && a.value?.type === 'JSXExpressionContainer' && /FunctionExpression$/.test(a.value.expression.type))))
    if (isLink) count(tagName, !navStyled, n.start), navStyled && todos.push(`${NAVLINK} (original: ${src(open)})`)
    // {...{ type, value, onChange }} on an element: the attributes themselves (Qat sets them one by one)
    const attributes = open.attributes.flatMap((/** @type {any} */ a) => {
      if (a.type !== 'JSXSpreadAttribute' || a.argument.type !== 'ObjectExpression' || !/^[a-z]/.test(tagName)) return [a]
      if (!a.argument.properties.every((/** @type {any} */ p) => p.type === 'Property' && !p.computed && p.key.type === 'Identifier' && p.kind === 'init')) return [a]
      count('{...{ props }} on an element', true, a.start)
      return a.argument.properties.map((/** @type {any} */ p) => ({ type: 'JSXAttribute', start: p.start, end: p.end, name: { type: 'JSXIdentifier', name: p.key.name }, value: { type: 'JSXExpressionContainer', start: p.value.start, end: p.value.end, expression: p.value, synthetic: true } }))
    })
    /** @type {Record<string, any>} */
    const attrs = {}
    for (const a of attributes) if (a.type === 'JSXAttribute') attrs[attrName(a)] = a.value?.type === 'Literal' ? a.value.value : a.value ? '{}' : true
    const out = []
    const extraClass = []
    const styleVars = []
    // value/checked + onChange → bind:
    const bound = new Set()
    for (const a of attributes) {
      if (a.type !== 'JSXAttribute' || attrName(a) !== 'onChange' || a.value?.type !== 'JSXExpressionContainer') continue
      const fn = a.value.expression
      if (fn.type !== 'ArrowFunctionExpression' || !fn.expression || fn.body.type !== 'CallExpression') continue
      const set = fn.body.callee.name
      const v = setters.get(set)
      const arg = fn.body.arguments[0] ? src(fn.body.arguments[0]) : ''
      const which = /\.target\.checked$/.test(arg) ? 'checked' : /\.target\.value$/.test(arg) ? 'value' : null
      const valAttr = which && attributes.find((/** @type {any} */ b) => b.type === 'JSXAttribute' && attrName(b) === which)
      if (v && valAttr && (valAttr.value.synthetic ? src(valAttr.value.expression) === v : src(valAttr.value) === `{${v}}`)) bound.add(a).add(valAttr), out.push(`bind:${which}={${v}}`), count('value + onChange', true, a.start)
    }
    for (const a of attributes) {
      if (bound.has(a)) continue
      if (a.type === 'JSXSpreadAttribute') {
        out.push(withParent(open, () => emit(a)))
        continue
      }
      let name = attrName(a)
      let value = !a.value ? null : a.value.synthetic ? `{${withParent(a, () => emit(a.value.expression))}}` : withParent(a, () => emit(a.value))
      if (tagName === 'NavLink') {
        // (what only NavLink reads is no attribute of an <a>: `end` and `activeClassName="on"` were
        // written into the page; and a class or style that is a function of `isActive` was the
        // function's own text there — it is called for a link that is not the current page, which
        // is what it is until the note above is done, D351)
        if (/^(end|exact|strict|caseSensitive|activeClassName|activeStyle|isActive)$/.test(name)) continue
        const fn = a.value?.type === 'JSXExpressionContainer' ? unparen(a.value.expression) : null
        if ((name === 'className' || name === 'style') && fn && /^(ArrowFunctionExpression|FunctionExpression)$/.test(fn.type)) value = `{(${withParent(a, () => emit(fn))})({ isActive: false, isPending: false, isTransitioning: false })}`
      }
      // HashRouter's links: /#/x is the path /x
      if (project.hashRouter && (name === 'href' || (name === 'to' && isLink)) && value && /^(["'])\/?#\//.test(value)) value = value.replace(/^(["'])\/?#\//, '$1/')
      if (st) {
        // a prop only the styles read is not an attribute
        const reads = st.interps.some((/** @type {any} */ i) => i.ok && propsUsed(i.fn)?.has(name))
        if (reads && !HTML_ATTRS.has(name)) continue
      }
      // (React's names for what markup spells another way — strokeWidth, ariaLabel, xlinkHref,
      // defaultValue — on an element: the attribute's own name, D345)
      const real = /^[a-z]/.test(tag) && !tag.includes('-') ? reactAttr(name) : null
      if (name === 'className') name = 'class'
      else if (name === 'htmlFor') name = 'for'
      else if (real) (name = real), count('React attribute name', true, a.start)
      else if (name === 'to' && isLink) name = 'href'
      else if (name === 'key' && (keyed.has(n) ? T : rowDepth > 0)) continue
      else if (name === 'dangerouslySetInnerHTML') {
        count('dangerouslySetInnerHTML', true, a.start)
        // (the object's `__html` itself when it is written there; its reads converted like any other, D344)
        const x = unparen(a.value.expression)
        const html = x.type === 'ObjectExpression' ? x.properties.find((/** @type {any} */ pr) => pr.type === 'Property' && !pr.computed && (pr.key.name ?? pr.key.value) === '__html') : null
        out.push(html ? `innerHTML={${emit(html.value)}}` : `innerHTML={(${emit(a.value.expression)}).__html}`)
        continue
      } else if (/^on[A-Z]/.test(name)) {
        // (on an element React's name is Qat's too, `onClick` is `on:click`: kept, 9b B3 — but
        // `onChange` on a text field is React's every-keystroke event, Qat's `on:input`; on a
        // component: a callback prop, kept)
        count('onEvent', true, a.start)
        if ((/^[a-z]/.test(tag) || st) && name === 'onChange' && DOM_EVENTS_ON_CHANGE_INPUT(tag, attrs)) name = 'on:input'
      }
      if (a.name.name === 'className' || a.name.name === 'htmlFor') count(a.name.name, true, a.start)
      // a function prop or child that renders JSX: a render prop (Qat calls it like React does)
      if (!/^[a-z]/.test(tag) && /Function/.test(a.value?.expression?.type ?? '') && producesJSX(a.value.expression.body?.type === 'BlockStatement' ? null : a.value.expression.body)) count('render prop', true, a.start)
      if (name === 'class' && st) {
        extraClass.push(a.value?.type === 'Literal' ? a.value.value : null)
        if (a.value?.type === 'Literal') continue
      }
      out.push(value === null ? name : `${name}=${value}`)
    }
    if (st) {
      for (const i of st.interps) {
        if (!i.ok) {
          styleVars.push(`'${i.var}': undefined /* TODO:qat ${i.text.replace(/\*\//g, '* /')} */`)
          continue
        }
        // the interpolation with each prop replaced by what this element passes
        const p = i.fn.params[0]
        let expr = source.slice(i.fn.body.start, i.fn.body.end)
        const value = (/** @type {any} */ prop) => {
          const a = open.attributes.find((/** @type {any} */ x) => x.type === 'JSXAttribute' && attrName(x) === prop)
          return !a ? 'undefined' : !a.value ? 'true' : a.value.type === 'Literal' ? JSON.stringify(a.value.value) : withParent(a, () => emit(a.value.expression))
        }
        if (p.type === 'Identifier') expr = expr.replace(new RegExp(`\\b${p.name}\\.(\\w+)`, 'g'), (/** @type {any} */ _, /** @type {any} */ k) => `(${value(k)})`)
        else for (const k of propsUsed(i.fn) ?? []) expr = expr.replace(new RegExp(`\\b${k}\\b`, 'g'), `(${value(k)})`)
        styleVars.push(`'${i.var}': ${expr}`)
      }
      const cls = [st.cls, ...extraClass.filter(Boolean)].join(' ')
      out.unshift(`class="${cls}"`)
      // (a JSX attribute name cannot start with --: custom properties go in the style object, one binding each)
      if (styleVars.length) out.push(`style={{ ${styleVars.join(', ')} }}`)
    }
    const opening = `<${tag}${out.length ? ' ' + out.join(' ') : ''}${n.closingElement ? '>' : ' />'}`
    if (!n.closingElement) return opening
    const kids = n.children.map((/** @type {any} */ c) => withParent(n, () => emit(c))).join('')
    return `${opening}${kids}</${tag}>`
  }

  /** <Ctx.Provider value={…}> → provide(Ctx, …) in the component (an object literal becomes live getters) */
  function providerOf(/** @type {any} */ n) {
    const open = n.openingElement
    const ctx = src(open.name).replace(/\.Provider$/, '')
    const v = open.attributes.find((/** @type {any} */ a) => a.type === 'JSXAttribute' && a.name.name === 'value')?.value?.expression
    count('Context.Provider', true, n.start)
    need('provide')
    const value = v?.type === 'ObjectExpression' ? `{ ${v.properties.map((/** @type {any} */ p) => (p.type === 'Property' ? `get ${src(p.key)}() { return ${withParent(v, () => emit(p.value))} }` : emit(p))).join(', ')} }` : v ? emit(v) : 'undefined'
    provides.push(`provide(${ctx}, ${value})`)
  }

  const keyed = new Set()
  function container(/** @type {any} */ n) {
    const e = n.expression
    if (e.type === 'JSXEmptyExpression') return undefined
    const x = unparen(e)
    if ((x.type === 'ArrowFunctionExpression' || x.type === 'FunctionExpression') && containsJSX(x)) count('children as a function', true, n.start)
    if (x.type === 'JSXElement' || x.type === 'JSXFragment' || !producesJSX(x)) return undefined
    return withParent(n, () => jsxExpr(x, n))
  }

  /** @type {(e: any) => any} */
  const unparen = (e) => (e?.type === 'ParenthesizedExpression' ? unparen(e.expression) : e)
  const isMap = (/** @type {any} */ e) => e?.type === 'CallExpression' && e.callee.type === 'MemberExpression' && !e.callee.computed && e.callee.property.name === 'map' && (e.arguments[0]?.type === 'ArrowFunctionExpression' || e.arguments[0]?.type === 'FunctionExpression')
  /** the row a .map callback renders: [statements before the return, the returned expression] */
  function rowParts(/** @type {any} */ fn) {
    if (fn.body.type !== 'BlockStatement') return [[], fn.body]
    const stmts = fn.body.body
    const last = stmts[stmts.length - 1]
    const lets = stmts.slice(0, -1)
    const inlinable = lets.every((/** @type {any} */ st) => st.type === 'VariableDeclaration' && st.kind === 'const' && st.declarations.length === 1 && st.declarations[0].id.type === 'Identifier')
    return last?.type === 'ReturnStatement' && inlinable ? [lets.map((/** @type {any} */ st) => st.declarations[0]), last.argument] : [null, null]
  }
  /** does `e` (in children position) produce JSX — an element, a conditional or list of them? */
  /** @returns {any} */ function producesJSX(/** @type {any} */ e) {
    e = unparen(e)
    if (!e) return false
    if (e.type === 'JSXElement' || e.type === 'JSXFragment') return true
    if (e.type === 'Literal' && e.value === null) return true
    if (e.type === 'LogicalExpression' && e.operator === '&&') return producesJSX(e.right)
    if (e.type === 'ConditionalExpression') return producesJSX(e.consequent) && producesJSX(e.alternate) && !(isNull(e.consequent) && isNull(e.alternate))
    if (isMap(e)) {
      const [lets, ret] = rowParts(e.arguments[0])
      return lets !== null && producesJSX(ret)
    }
    return false
  }
  const isNull = (/** @type {any} */ e) => unparen(e)?.type === 'Literal' && unparen(e).value === null
  /** the Qat form of a JSX-producing expression in children position (blocks / control components) */
  /** @returns {any} */ function jsxExpr(/** @type {any} */ e, /** @type {any} */ at) {
    jsxDepth++
    try {
      return jsxExpr0(e, at)
    } finally {
      jsxDepth--
    }
  }
  /** @returns {any} */ function jsxExpr0(/** @type {any} */ e, /** @type {any} */ at) {
    e = unparen(e)
    if (e.type === 'Literal') return ''
    if (e.type === 'JSXElement' || e.type === 'JSXFragment') return emit(e)
    if (e.type === 'LogicalExpression') {
      count('cond && <jsx>', true, at.start)
      if (T) return qatImports.add('If'), `<If when={${emit(e.left)}}>${jsxExpr(e.right, at)}</If>`
      return `{if (${emit(e.left)})}${jsxExpr(e.right, at)}{/if}`
    }
    if (e.type === 'ConditionalExpression') {
      count('cond ? <jsx> : <jsx>', true, at.start)
      const no = isNull(e.alternate)
      if (T) return qatImports.add('If'), `<If when={${emit(e.test)}}${no ? '' : ` fallback={${jsxExpr(e.alternate, at)}}`}>${jsxExpr(e.consequent, at)}</If>`
      return `{if (${emit(e.test)})}${jsxExpr(e.consequent, at)}${no ? '' : `{else}${jsxExpr(e.alternate, at)}`}{/if}`
    }
    // list.map((item, i) => row)
    const fn = e.arguments[0]
    const [lets, ret] = rowParts(fn)
    const itemP = fn.params[0]
    const indexP = fn.params[1]
    const row0 = unparen(ret)
    const keyAttr = row0?.type === 'JSXElement' ? row0.openingElement.attributes.find((/** @type {any} */ a) => a.type === 'JSXAttribute' && a.name.name === 'key') : null
    const fragmentRow = row0?.type === 'JSXElement' && /^(React\.)?Fragment$/.test(src(row0.openingElement.name))
    // a key on the row element, and a plain item name: a keyed list (.tsx: the item is an accessor)
    // (a key that is the index — `key={i}` — is no key: rows by position, which is {for} without one;
    // written as a key function it named an `i` that function does not have, D345)
    const byIndex = !!keyAttr && indexP?.type === 'Identifier' && keyAttr.value?.type === 'JSXExpressionContainer' && new RegExp(`(^|[^\\w$.])${indexP.name}(?![\\w$])`).test(src(keyAttr.value.expression))
    const keyedRow = !!keyAttr && itemP.type === 'Identifier' && !fragmentRow && !byIndex
    count(keyAttr ? '.map(… key)' : '.map(…)', true, at.start)
    const list = emit(e.callee.object)
    const item = itemP.type === 'Identifier' ? itemP.name : null
    const index = indexP?.type === 'Identifier' ? indexP.name : null
    const saved = new Map([item, index, ...lets.map((/** @type {any} */ d) => d.id.name)].filter(Boolean).map((k) => [k, scope.get(k)]))
    if (T && item) scope.set(item, { kind: keyedRow ? 'state' : 'plain' })
    else if (item) scope.delete(item)
    if (T && index) scope.set(index, { kind: 'state' })
    else if (index) scope.delete(index)
    rowDepth++
    try {
      // consts before the return are inlined into the row (each read once per use)
      for (const d of lets) scope.set(d.id.name, { kind: 'alias', expr: `(${emit(d.init)})`, raw: true })
      let row
      if (fragmentRow) {
        const kids = meaningfulKids(row0).map((/** @type {any} */ k) => withParent(row0, () => (k.type === 'JSXExpressionContainer' ? (container(k) ?? `{${emit(k.expression)}}`) : emit(k))))
        row = T ? `[${kids.join(', ')}]` : kids.join('')
      } else {
        if (keyedRow || byIndex) keyed.add(row0)
        row = jsxExpr(ret, at)
      }
      const pattern = item ?? src(itemP)
      if (T) {
        qatImports.add('For')
        const key = keyedRow ? ` key={(${item}) => ${source.slice(keyAttr.value.expression.start, keyAttr.value.expression.end)}}` : ''
        return `<For each={${list}}${key}>{(${pattern}${indexP ? ', ' + (index ?? src(indexP)) : ''}) => ${row || 'null'}}</For>`
      }
      return indexP ? `{for (const [${index ?? src(indexP)}, ${pattern}] of entries(${list}))}${row}{/for}` : `{for (const ${pattern} of ${list})}${row}{/for}`
    } finally {
      rowDepth--
      for (const [k, v] of saved) v ? scope.set(k, v) : scope.delete(k)
    }
  }
  let rowDepth = 0
  let earlyDepth = 0
  /** does a statement return (not inside a nested function)? */
  const hasReturn = (/** @type {any} */ st) => {
    let found = false
    walk(st, (/** @type {any} */ x) => {
      if (found || /Function/.test(x.type)) return false
      if (x.type === 'ReturnStatement') found = true
    })
    return found
  }
  let jsxDepth = 0

  // ---------------------------------------------------------------- run
  let code = emit(ast)
  const isJSX = hasJSX(source, lang)
  if (!usesReact && !styled.size && !constructs.length) return null
  // imports
  const head = []
  const qxFree = new Set(['state', 'derived', 'effect', 'mount', 'inject', 'provide', 'load', 'watch', 'unmount', 'expose'])
  const fromQat = [...new Set([...(T ? [...qatImports] : [...qatImports].filter((x) => !qxFree.has(x) && x !== 'If' && x !== 'For')), ...[...runtimeImports].map((x) => (rt(x) === x ? x : `${x} as ${rt(x)}`))])]
  if (fromQat.length) head.push(`import { ${fromQat.sort().join(', ')} } from '@qatjs/core'`)
  if (typeImports.size) head.push(`import type { ${[...typeImports].sort().join(', ')} } from '@qatjs/core'`)
  if (routerImports.size) head.push(`import { ${[...routerImports].sort().join(', ')} } from '@qatjs/router'`)
  head.push(...new Set(extraImports))
  let css = null
  if (styled.size) {
    css = [...styled.values()].map((s) => `.${s.cls} {\n  ${s.css.replace(/\n {2}/g, '\n  ')}\n}`).join('\n\n')
    if (T) head.push(`import './${basename(file).replace(/\.\w+$/, '')}.css' with { scope: 'component' }`)
  }
  // lines emptied by removed imports and declarations go; at most one blank line in a row
  code = code.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  // (a note is one line: an original written over several — a <NavLink> with its props — was a comment's first line and then code)
  /** @type {any} */ const notes = [...fileTodos, ...todos].map((t) => `// TODO:qat ${t.replace(/\s*\n\s*/g, ' ')}`)
  const styledNotes = [...styled.values()].filter((s) => s.interps.some((/** @type {any} */ i) => !i.ok)).map((s) => `// TODO:qat original styled template:\n// ${s.original.replace(/\n/g, '\n// ')}`)
  // the new imports, the file's own, then the notes
  const lines = code.split('\n')
  let cut = 0
  for (let i = 0; i < lines.length; i++) if (/^import\b/.test(lines[i])) cut = i + 1
  else if (lines[i].trim() && !/^\s*(\/\/|\*|\/\*)/.test(lines[i]) && cut) break
  const top = [...head, ...lines.slice(0, cut)].filter(Boolean)
  const rest = lines.slice(cut).join('\n').trim()
  code = [...(top.length ? [...top, ''] : []), ...(notes.length || styledNotes.length ? [...notes, ...styledNotes, ''] : []), rest, ''].join('\n')
  if (css && !T) code += `\n<style>\n${css}\n</style>\n`
  // (the output decides: a file whose JSX is gone, main.jsx, is plain JS now)
  // (a file with a converted component needs the component surface even when no JSX is left: `return () => children(x)`)
  const jsxLeft = madeComponent || (isJSX && (T ? hasJSX(code, 'tsx') : hasJSX(qx2tsxSync(code), 'tsx')))
  const ext = jsxLeft ? (T ? '.tsx' : '.qx') : extname(file).replace('x', '')
  // (a .tsx made from JavaScript: TypeScript's strict checks meet code that never had types —
  // useState([]) is never[] there — so the file says so, and is checked once it has them; 14 D M3)
  if (ext === '.tsx' && /\.jsx?$/.test(file)) code = `// @ts-nocheck — migrated from JavaScript (${basename(file)}): add its types, then remove this line\n` + code
  return { code, css: T ? css : null, ext, constructs, todos }
}

// ---------------------------------------------------------------- the project

/** a hook's parameters: 'function' (typed as one, or called in its body) or 'value' (an accessor after migrate) */
export function paramKinds(/** @type {any} */ fn) {
  return fn.params.map((/** @type {any} */ p) => {
    const id = p.type === 'AssignmentPattern' ? p.left : p
    if (id.type !== 'Identifier') return 'value'
    if (id.typeAnnotation?.typeAnnotation?.type === 'TSFunctionType') return 'function'
    let called = false
    walk(fn.body, (/** @type {any} */ n) => void (n.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name === id.name && (called = true)))
    return called ? 'function' : 'value'
  })
}

/**
 * What a hook returns, when it is a tuple or an object written out (`return [on, toggle]`,
 * `return { on, toggle }`): which of its places hold a state or a memo — after migrate a signal,
 * which the caller reads as one (D344). null: anything else (one value, or returns that differ).
 */
export function returnShape(/** @type {any} */ fn) {
  const isContext = (/** @type {any} */ e) => e?.type === 'CallExpression' && /^(React\.)?useContext$/.test(e.callee.type === 'Identifier' ? e.callee.name : e.callee.type === 'MemberExpression' ? `React.${e.callee.property?.name}` : '')
  // (`const useAuth = () => useContext(Auth)`: what was provided — an object of live getters, not a signal)
  if (fn.body?.type !== 'BlockStatement') return isContext(fn.body) ? { type: 'context' } : null
  const signals = new Set()
  /** @type {any[]} */ const returns = []
  const visit = (/** @type {any} */ n, top = true) => {
    if (!n || typeof n.type !== 'string') return
    if (n !== fn && /Function/.test(n.type)) return
    if (n.type === 'VariableDeclarator' && n.init?.type === 'CallExpression') {
      const callee = n.init.callee.type === 'Identifier' ? n.init.callee.name : n.init.callee.type === 'MemberExpression' ? n.init.callee.property?.name : ''
      if ((callee === 'useState' || callee === 'useReducer') && n.id.type === 'ArrayPattern' && n.id.elements[0]?.type === 'Identifier') signals.add(n.id.elements[0].name)
      if (callee === 'useMemo' && n.id.type === 'Identifier') signals.add(n.id.name)
    }
    if (n.type === 'ReturnStatement') returns.push(n.argument)
    for (const k in n) {
      const v = n[k]
      if (Array.isArray(v)) v.forEach((x) => visit(x, false))
      else if (v && typeof v === 'object' && k !== 'parent') visit(v, false)
    }
    void top
  }
  visit(fn)
  if (!returns.length || !returns.every((r) => r?.type === returns[0]?.type)) return null
  const first = returns[0]
  if (returns.every(isContext)) return { type: 'context' }
  if (first?.type === 'ArrayExpression') {
    if (!returns.every((r) => r.elements.length === first.elements.length)) return null
    const kinds = first.elements.map((/** @type {any} */ _e, /** @type {number} */ i) => returns.every((r) => r.elements[i]?.type === 'Identifier' && signals.has(r.elements[i].name)))
    return kinds.some(Boolean) ? { type: 'array', kinds } : null
  }
  if (first?.type === 'ObjectExpression') {
    const keys = new Set()
    for (const pr of first.properties) {
      if (pr.type !== 'Property' || pr.computed || pr.key.type !== 'Identifier') continue
      const k = pr.key.name
      if (returns.every((r) => r.properties.some((/** @type {any} */ q) => q.type === 'Property' && !q.computed && q.key.name === k && q.value.type === 'Identifier' && signals.has(q.value.name)))) keys.add(k)
    }
    return keys.size ? { type: 'object', keys } : null
  }
  return null
}

/** React's types as the DOM's (events) and Qat's (nodes); null: not one it knows */
function reactType(/** @type {any} */ name, /** @type {any} */ [a, b]) {
  /** @type {Record<string, string | null>} */
  const events = { FormEvent: 'Event', SyntheticEvent: 'Event', ChangeEvent: null, MouseEvent: 'MouseEvent', KeyboardEvent: 'KeyboardEvent', FocusEvent: 'FocusEvent', DragEvent: 'DragEvent', ClipboardEvent: 'ClipboardEvent', PointerEvent: 'PointerEvent', TouchEvent: 'TouchEvent', WheelEvent: 'WheelEvent', UIEvent: 'UIEvent', AnimationEvent: 'AnimationEvent', TransitionEvent: 'TransitionEvent', CompositionEvent: 'CompositionEvent' }
  // (a handler sees the element as currentTarget; React's ChangeEvent types target as well. An
  // InputEvent, so that `on:input` — which gets one — and `on:change` both accept the handler)
  if (name === 'ChangeEvent') return a ? `InputEvent & { target: ${a}; currentTarget: ${a} }` : 'Event'
  if (name in events) return a ? `${events[name]} & { currentTarget: ${a} }` : events[name]
  if (/^(ReactNode|ReactElement|ReactChild|ReactFragment|ReactPortal|JSX\.Element)$/.test(name)) return 'QatNode'
  if (name === 'FC' || name === 'FunctionComponent' || name === 'VFC') return `(props: ${a ?? '{}'}) => QatNode`
  if (name === 'PropsWithChildren') return `${a ?? '{}'} & { children?: QatNode }`
  if (name === 'CSSProperties') return 'Record<string, string | number>'
  if (name === 'RefObject' || name === 'MutableRefObject') return `${a ?? 'unknown'} | undefined`
  if (name === 'Dispatch' && a) return `(value: ${a.replace(/^SetStateAction<(.*)>$/, '$1')}) => void`
  if (name === 'SetStateAction' && a) return a
  if (name === 'ComponentProps' || name === 'HTMLAttributes' || name === 'InputHTMLAttributes' || name === 'ButtonHTMLAttributes') return 'Record<string, unknown>'
  void b
  return null
}

/** does `code` contain JSX? (parsed: a generic `<T>` is not JSX) */
function hasJSX(/** @type {string} */ code, /** @type {any} */ lang) {
  let found = false
  try {
    walk(/** @type {any} */ (parseSync('x.' + (lang === 'tsx' ? 'tsx' : 'jsx'), code.replace(/^<style>[\s\S]*?<\/style>\s*$/m, ''), { lang }).program), (/** @type {any} */ n) => {
      if (found) return false
      if (n.type === 'JSXElement' || n.type === 'JSXFragment') found = true
    })
  } catch {}
  return found
}

/** tests stay as they are (they use the React testing tools); migrate reports them */
const isTest = (/** @type {any} */ f) => /\.(test|spec)\.[jt]sx?$|(^|[\\/])(setupTests\.[jt]s|__tests__[\\/])/.test(f)

/**
 * What is still React in a converted file — counted against coverage, so constructs migrate does
 * not know (react-redux hooks, class components, React types…) are not silently left out.
 */
const REACT_PKG = /^(react|react-dom|react-dom\/client|react-redux|react-router|react-router-dom|@reduxjs\/toolkit\/query\/react|@tanstack\/react-query|react-query|styled-components|@emotion\/(react|styled)|react-hook-form|react-helmet(-async)?|@testing-library\/react)$|^react-/
const QAT_NAMES = new Set(['state', 'derived', 'effect', 'mount', 'unmount', 'inject', 'provide', 'load', 'watch', 'If', 'For', 'Switch', 'Case', 'Default', 'Try', 'Show', 'navigate', 'params', 'query', 'store', 'render', 'signal', 'computed', 'onMount', 'onCleanup', 'createLoad'])
/** React's own names that have no automatic conversion: left in the code they are undefined */
const REACT_API = new Set(['Children', 'cloneElement', 'isValidElement', 'createElement', 'createPortal', 'createRef', 'flushSync', 'startTransition', 'PropTypes', 'ReactDOM', 'Profiler', 'findDOMNode'])
export function residual(/** @type {string} */ code, /** @type {any} */ ext, hooks = new Set()) {
  /** @type {any} */ const out = []
  let program
  try {
    const text = ext === '.qx' ? qx2tsxSync(code) : code
    program = /** @type {any} */ (parseSync('x' + (ext === '.qx' ? '.tsx' : ext.replace(/^\.js$/, '.jsx')), text, { lang: ext === '.ts' ? 'ts' : ext === '.js' ? 'jsx' : 'tsx' }).program)
  } catch {
    return out
  }
  const declared = new Set()
  walk(program, (/** @type {any} */ n, /** @type {any} */ par) => {
    if (n.type === 'ImportSpecifier' || n.type === 'ImportDefaultSpecifier' || n.type === 'ImportNamespaceSpecifier') declared.add(n.local.name)
    if ((n.type === 'FunctionDeclaration' || n.type === 'ClassDeclaration' || n.type === 'FunctionExpression') && n.id) declared.add(n.id.name)
    if (n.type === 'VariableDeclarator') walk(n.id, (/** @type {any} */ x) => void (x.type === 'Identifier' && declared.add(x.name)))
    if (n.type === 'TSTypeAliasDeclaration' || n.type === 'TSInterfaceDeclaration' || n.type === 'TSEnumDeclaration') declared.add(n.id.name)
    void par
  })
  const add = (/** @type {any} */ kind) => out.push({ kind, auto: false, line: 0, residual: true })
  walk(program, (/** @type {any} */ n, /** @type {any} */ par) => {
    if (n.type === 'ImportDeclaration' && REACT_PKG.test(n.source.value)) add(`import from ${n.source.value}`)
    if (n.type === 'TSQualifiedName' && n.left.name === 'React') add(`React.${n.right.name} type`)
    if (n.type === 'MemberExpression' && n.object.name === 'React' && !n.computed) add(`React.${n.property.name}`)
    if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && /^use[A-Z]/.test(n.callee.name) && !hooks.has(n.callee.name) && !declared.has(n.callee.name)) add(`hook ${n.callee.name}`)
    if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name === 'lazy' && !declared.has('lazy')) add('lazy() (React.lazy, undefined after migrate: import the component)')
    if (n.type === 'Identifier' && REACT_API.has(n.name) && !declared.has(n.name) && !(par?.type === 'MemberExpression' && par.property === n && !par.computed) && !(par?.type === 'Property' && par.key === n && !par.computed)) add(`${n.name} (React's, undefined after migrate)`)
    if (n.type === 'ClassDeclaration' && n.superClass && /Component$/.test(n.superClass.type === 'MemberExpression' ? n.superClass.property.name : n.superClass.name ?? '')) add('class component')
    if (n.type === 'JSXOpeningElement' && n.name.type === 'JSXIdentifier') {
      const tag = n.name.name
      if (/^[a-z]/.test(tag))
        for (const a of n.attributes) {
          const name = a.type === 'JSXAttribute' && a.name.type === 'JSXIdentifier' ? a.name.name : null
          if (name === 'className' || name === 'htmlFor') add(`JSX ${name} on an element`)
        }
      else if (!declared.has(tag) && !QAT_NAMES.has(tag)) add(`<${tag}> (React component, undefined after migrate)`)
    }
    if (n.type === 'JSXExpressionContainer' && n.expression.type === 'CallExpression' && n.expression.callee.type === 'MemberExpression' && n.expression.callee.property.name === 'map') add('JSX .map()')
    void par
  })
  // (D358) what was converted and is no longer what it was — each compiled, and none was said:
  // a state set while the component is made (React set it while rendering, again at each render:
  // here it runs once), a state given to provide() (its value now: what injects it does not
  // follow), and a state made in the function a component returns (a hook after an early return)
  const note = (/** @type {string} */ kind) => out.push({ kind, auto: false, line: 0, residual: true, note: true })
  const FN = /^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/
  const macro = (/** @type {any} */ x) => x?.type === 'CallExpression' && x.callee.type === 'Identifier' && /^(state|derived)$/.test(x.callee.name)
  /** @param {any} n @param {{ fn: any, states: Set<string>, returned: boolean }[]} stack */
  const visit = (n, stack) => {
    if (!n || typeof n.type !== 'string') return
    const top = stack[stack.length - 1]
    if (n.type === 'VariableDeclarator' && macro(n.init) && n.id.type === 'Identifier' && top) {
      top.states.add(n.id.name)
      if (top.returned) note(`${n.id.name} = ${n.init.callee.name}() in the function the component returns (a hook after an early return, or in a condition): move it above the return`)
    }
    const owner = (/** @type {string} */ name) => stack.findLast((f) => f.states.has(name))
    if (top && (n.type === 'AssignmentExpression' || n.type === 'UpdateExpression')) {
      const t = n.type === 'AssignmentExpression' ? n.left : n.argument
      if (t.type === 'Identifier' && owner(t.name) === top && !top.returned) note(`${t.name} is set while the component is made (React set it while rendering, at every render: here it runs once): make it a derived(), or set it in watch()`)
    }
    if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name === 'provide' && n.arguments[1]?.type === 'Identifier' && owner(n.arguments[1].name))
      note(`provide(…, ${n.arguments[1].name}) gives the value ${n.arguments[1].name} has now, and what injects it does not follow: provide an object that reads it, { get value() { return ${n.arguments[1].name} } }`)
    for (const k in n) {
      const v = n[k]
      if (k === 'type' || !v || typeof v !== 'object') continue
      for (const c of Array.isArray(v) ? v : [v]) {
        if (!c || typeof c.type !== 'string') continue
        if (FN.test(c.type)) visit(c.body, [...stack, { fn: c, states: new Set(), returned: n.type === 'ReturnStatement' && c.type === 'ArrowFunctionExpression' && c.body.type === 'BlockStatement' && stack.length === 1 }])
        else visit(c, stack)
      }
    }
  }
  visit(program, [])
  return out
}
const qx2tsxSync = (/** @type {string} */ code) => qx2tsx(code, { filename: 'x.qx' }).code

/** lines put under a file's imports (and under a `// @ts-nocheck` first line) */
function noteAfterImports(/** @type {string} */ code, /** @type {string[]} */ notes) {
  const lines = code.split('\n')
  let cut = /^\/\/ @ts-nocheck/.test(lines[0]) ? 1 : 0
  for (let i = cut; i < lines.length; i++) if (/^import\b/.test(lines[i])) cut = i + 1
  else if (lines[i].trim() && !/^\s*(\/\/|\*|\/\*)/.test(lines[i])) break
  return [...lines.slice(0, cut), ...(cut ? [''] : []), ...notes, ...lines.slice(cut)].join('\n').replace(/\n{3,}/g, '\n\n')
}

const SOURCE = /\.(jsx|tsx|js|ts)$/
function sources(/** @type {string} */ dir, /** @type {any} */ out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name.startsWith('.')) continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) sources(p, out)
    // (an island's React original, from --keep-unconverted, stays React: a later run leaves it)
    else if (SOURCE.test(name) && !name.endsWith('.d.ts') && !/\.react\.[jt]sx?$/.test(name)) out.push(p)
  }
  return out
}

/** migrate a project in place; returns the report */
/**
 * @param {string} dir
 * @param {{ to?: 'tsx' | 'qx', write?: boolean, keepUnconverted?: boolean }} [options]
 * @returns {import('./types').MigrateReport}
 */
export function migrateProject(dir, { to = 'tsx', write = true, keepUnconverted = false } = {}) {
  dir = resolve(dir)
  const root = existsSync(join(dir, 'src')) ? join(dir, 'src') : dir
  const found = sources(root)
  const tests = found.filter(isTest)
  const files = found.filter((/** @type {any} */ f) => !isTest(f))
  /** @type {any} */
  const project = { stores: new Map(), contexts: new Map(), hooks: new Set(), hookParams: new Map(), hookReturns: new Map() }
  // the project's own hooks (functions named use…) and what kind each parameter is
  for (const f of files) {
    let program
    try {
      program = /** @type {any} */ (parseSync(f.replace(/\.(js|ts)$/, /\.ts$/.test(f) ? '.tsx' : '.jsx'), readFileSync(f, 'utf8'), { lang: /\.tsx?$/.test(f) ? 'tsx' : 'jsx' }).program)
    } catch {
      continue
    }
    walk(program, (/** @type {any} */ n) => {
      const name = n.type === 'FunctionDeclaration' ? n.id?.name : n.type === 'VariableDeclarator' && /Function/.test(n.init?.type ?? '') ? n.id.name : null
      if (!name || !/^use[A-Z]/.test(name)) return
      const fn = n.type === 'FunctionDeclaration' ? n : n.init
      project.hooks.add(name)
      project.hookParams.set(name, paramKinds(fn))
      const shape = returnShape(fn)
      if (shape) project.hookReturns.set(name, shape)
    })
  }
  // pass 1: stores and contexts (other files use them)
  for (const f of files) {
    try {
      const r = convert(readFileSync(f, 'utf8'), { file: f, to, project })
      void r
    } catch {}
    for (const st of project.stores.values()) st.spec ??= f
  }
  const renamed = new Map()
  /** @type {any} */ const results = []
  for (const f of files) {
    let r
    try {
      r = convert(readFileSync(f, 'utf8'), { file: f, to, project: { ...project, stores: new Map([...project.stores].map(([k, v]) => [k, { ...v, spec: v.spec }])) } })
    } catch (e) {
      results.push({ file: f, error: String(/** @type {any} */ (e).message ?? e), constructs: [], todos: [] })
      continue
    }
    const out = r ? f.replace(/\.\w+$/, r.ext) : f
    renamed.set(f, out)
    const res = r ?? { code: readFileSync(f, 'utf8'), constructs: [], todos: [] }
    // what is still React, counted against coverage
    const left = residual(res.code, extname(out), project.hooks)
    // (D358: and what was written and does not compile — a state made where no macro may stand, a
    // body that does not parse: the file had no mark, and `qatjs check` was where it was learned)
    if (r && extname(out) === '.qx' && !left.some((/** @type {any} */ c) => c.note))
      try {
        for (const d of compile(res.code, { filename: out }).diagnostics.filter((d) => d.severity === 'error' && /^QX-(MACRO-PLACEMENT|PARSE)$/.test(d.code)).slice(0, 1))
          left.push({ kind: `the converted component does not compile (${d.code}, line ${d.line}: ${d.message}): what React allowed here Qat does not`, auto: false, line: 0, residual: true, note: true })
      } catch {}
    res.constructs = [...res.constructs, ...left]
    // (and said in the file: counted in the report only, `useSelector` from react-redux stayed with no
    // TODO:qat to find it by — HospitalRun's App.tsx had 4 left and no mark, 14 D)
    if (r && left.length) {
      const kinds = new Map()
      for (const c of left) kinds.set(c.kind, (kinds.get(c.kind) ?? 0) + 1)
      const said = new Set(left.filter((/** @type {any} */ c) => c.note).map((/** @type {any} */ c) => c.kind))
      const notes = [...kinds].map(([k, n]) => (said.has(k) ? k : `${k}${n > 1 ? ` (${n}×)` : ''}: not converted, still React`))
      res.code = noteAfterImports(res.code, notes.map((t) => `// TODO:qat ${t.replace(/\s*\n\s*/g, ' ')}`))
      res.todos = [...res.todos, ...notes]
    }
    results.push({ file: f, out, ...res })
  }
  /** @type {Set<string>} */ const envNames = new Set()
  /** @type {Set<string>} */ const envDefined = new Set()
  // relative imports: the new file names, with extensions (the browser needs them)
  const resolveSpec = (/** @type {any} */ from, /** @type {string} */ spec) => {
    const base = resolve(dirname(from), spec)
    const hit = [base, ...['.jsx', '.tsx', '.js', '.ts'].map((e) => base + e), ...['.jsx', '.tsx', '.js', '.ts'].map((e) => join(base, 'index' + e))].find((p) => renamed.has(p) || (existsSync(p) && statSync(p).isFile()))
    return hit ? renamed.get(hit) ?? hit : null
  }
  for (const r of results) {
    if (!r.code) continue
    r.code = r.code.replace(/(\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)(['"])(\.{1,2}\/[^'"]+)\2/g, (/** @type {any} */ m, /** @type {any} */ pre, /** @type {any} */ q, /** @type {string} */ spec) => {
      if (/\.css$/.test(spec)) return m
      const target = resolveSpec(r.file, spec)
      if (!target) return m
      return `${pre}${q}${specifier(dirname(r.out ?? r.file), target)}${q}`
    })
    // a store import names the store, from the store file
    for (const st of project.stores.values()) r.code = r.code.replace(new RegExp(`import \\{ ${st.name} \\} from ${JSON.stringify(st.spec).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\n?`, 'g'), '')
    // the build's variables: CRA's `process.env.REACT_APP_X` and Vite's `import.meta.env.VITE_X` are
    // Qat's `import.meta.env.PUBLIC_X`; CRA's PUBLIC_URL (no trailing slash) is BASE_URL without its
    // slash. Left, `process` was undefined in the browser (HospitalRun, 14 D)
    const before = r.code
    r.code = r.code
      .replace(/\bprocess\.env\.REACT_APP_([A-Za-z0-9_]+)\b|\bimport\.meta\.env\.VITE_([A-Za-z0-9_]+)\b/g, (/** @type {string} */ _, /** @type {string} */ a, /** @type {string} */ b) => (envNames.add(a ?? b), `import.meta.env.PUBLIC_${a ?? b}`))
      .replace(/\bprocess\.env\.PUBLIC_URL\b/g, "import.meta.env.BASE_URL.replace(/\\/$/, '')")
    if (r.code !== before) r.constructs = [...r.constructs, { kind: 'env variable (process.env.REACT_APP_*, VITE_*, PUBLIC_URL)', auto: true, line: 0 }]
  }
  // (and the .env files' names; a variable no file defines came from the build's environment:
  // it is `runtime` now — supplied where the app is deployed — or the build stops on it, QX-ENV-UNKNOWN)
  for (const name of readdirSync(dir).filter((n) => /^\.env(\..+)?$/.test(n))) {
    const f = join(dir, name)
    const text = readFileSync(f, 'utf8')
    const next = text.replace(/^(\s*(?:export\s+)?)(?:REACT_APP_|VITE_)([A-Za-z0-9_]+)(?=\s*=)/gm, (_, pre, n) => (envDefined.add(n), `${pre}PUBLIC_${n}`))
    for (const m of next.matchAll(/^\s*(?:export\s+)?PUBLIC_([A-Za-z0-9_]+)\s*=/gm)) envDefined.add(m[1])
    if (write && next !== text) writeFileSync(f, next)
  }
  const envRuntime = [...envNames].filter((n) => !envDefined.has(n)).sort()
  if (write && envRuntime.length) {
    const f = join(dir, '.env')
    const text = existsSync(f) ? readFileSync(f, 'utf8') : ''
    writeFileSync(f, `${text}${text && !text.endsWith('\n') ? '\n' : ''}# qatjs migrate: read by the app (REACT_APP_* / VITE_*) and defined in no .env file — they came from the\n# build's environment. \`runtime\`: supplied where the app is deployed (docs/dev.md); or set a value here.\n${envRuntime.map((n) => `PUBLIC_${n}=runtime`).join('\n')}\n`)
  }
  // an output the compiler rejects is not converted: each error counts against coverage
  for (const r of results) {
    if (!r.code || !r.out || !/\.(tsx|qx)$/.test(r.out)) continue
    /** @type {any} */ let ds = []
    try {
      ds = compile(r.code, { filename: r.out, readFile: (p) => results.find((/** @type {any} */ x) => x.css && x.out?.replace(/\.\w+$/, '.css') === p)?.css ?? readFileSync(p, 'utf8') }).diagnostics.filter((d) => d.severity === 'error')
    } catch {}
    r.constructs.push(...ds.map((/** @type {any} */ d) => ({ kind: `compile error ${d.code}`, auto: false, line: d.line, residual: true })))
    r.errors = ds.map((/** @type {any} */ d) => `${d.line}:${d.col} ${d.code} ${d.message}`)
  }
  // <Routes> found: routes.js, with the component that had it as the root layout
  /** @type {any} */ let routesFile = null
  if (project.routes) {
    const at = (/** @type {any} */ f) => specifier(root, f)
    const layout = renamed.get(project.routes.layout) ?? project.routes.layout
    const fileOf = (/** @type {string} */ spec) => at(resolveSpec(project.routes.layout, spec) ?? resolve(dirname(project.routes.layout), spec))
    const pageOf = (/** @type {any} */ e) =>
      e.name === 'default' ? `page(${JSON.stringify(fileOf(e.spec))})` : `page(() => import(${JSON.stringify(fileOf(e.spec))}).then((m) => m.${e.name}))`
    const def = (/** @type {any} */ e) =>
      e.redirect
        ? `page(() => () => null, { load: () => { throw redirect(${JSON.stringify(e.redirect)}) } })`
        : e.guard
          ? `guard(() => ${e.guard.locals.length && keepUnconverted ? `(warnOnce(${JSON.stringify(`qatjs migrate: the guard of this route is not written yet (TODO:qat in routes.js): it lets everyone in`)}), true)` : e.guard.cond}, ${pageOf(e)}, { redirect: ${JSON.stringify(e.guard.redirect)} })`
          : pageOf(e)
    const usesRedirect = project.routes.entries.some((/** @type {any} */ [, e]) => e.redirect)
    const usesGuard = project.routes.entries.some((/** @type {any} */ [, e]) => e.guard)
    // what guard conditions import (from the layout's file)
    const guardImports = new Map()
    for (const [, e] of project.routes.entries)
      for (const [local, im] of e.guard?.imports ?? []) {
        const spec = im.spec.startsWith('.') ? fileOf(im.spec).replace(/\.(tsx|jsx)$/, '.js') : im.spec
        guardImports.set(local, `import ${im.name === 'default' ? local : im.name === '*' ? `* as ${local}` : `{ ${im.name === local ? local : `${im.name} as ${local}`} }`} from ${JSON.stringify(spec)}\n`)
      }
    // (--keep-unconverted: a guard whose value is still to write lets everyone in, and says so once, so the app runs)
    const openGuards = keepUnconverted && project.routes.entries.some((/** @type {any} */ [, e]) => e.guard?.locals.length)
    const warnOnce = openGuards ? `let warned = false\nconst warnOnce = (/** @type {string} */ m) => warned || ((warned = true), console.warn(m))\n` : ''
    // (React rendered the layout at a URL no route matched — its <Routes> empty: the same here, a page
    // that renders nothing, so `/` shows the nav as it did, not a blank page; 14 D M5)
    const has = (/** @type {string} */ p) => project.routes.entries.some((/** @type {any} */ [q]) => q === p)
    const blank = [...(has('/') ? [] : ['/']), ...(has('*') ? [] : ['*'])].map((p) => `\n    ${JSON.stringify(p)}: page(() => () => null), // (the layout alone, as React showed it)`).join('')
    const code = `// Written by qatjs migrate from the routes in ${relativeURL(root, project.routes.layout)}: that component is the layout\n// (its <qat-outlet /> shows the page); each page is a split point.\nimport { ${usesGuard ? 'guard, ' : ''}layout, page, ${usesRedirect ? 'redirect, ' : ''}router } from '@qatjs/router'\n${[...guardImports.values()].join('')}${warnOnce}\nexport default router({\n  '/': layout(${project.routes.layoutName === 'default' ? JSON.stringify(at(layout)) : `() => import(${JSON.stringify(at(layout))}).then((m) => m.${project.routes.layoutName})`}, {\n${project.routes.entries.map((/** @type {any} */ [p, e]) => `${e.guard?.locals.length ? `    // TODO:qat: ${e.guard.locals.join(', ')} ${e.guard.locals.length > 1 ? 'are' : 'is'} ${e.guard.of}'s: read the same value here (a store, a module signal) — a guard runs before any component\n` : ''}    ${JSON.stringify(p)}: ${def(e)},`).join('\n')}${blank}\n  }),\n})\n`
    routesFile = join(root, 'routes.js')
    results.push({ file: routesFile, out: routesFile, code, constructs: [], todos: [], generated: true })
    for (const r of results) if (r.code && /render\(routes, /.test(r.code) && !/import routes from/.test(r.code)) r.code = r.code.replace(/^(import .*\n)*/, (/** @type {any} */ m) => m + `import routes from ${JSON.stringify(at(routesFile).replace(/^\.\/(.*)$/, (x, y) => './' + relativeURL(dirname(r.out), join(root, y))))}\n`)
    // HashRouter: old /#/x links and bookmarks land on the path /x
    if (project.hashRouter) for (const r of results) if (r.code && /render\(routes, /.test(r.code)) r.code = r.code.replace(/^(\s*)render\(routes, /m, "$1if (location.hash.startsWith('#/')) history.replaceState(null, '', location.hash.slice(1)) // (the app used HashRouter)\n$1render(routes, ")
  }
  // --keep-unconverted (D122): a component file that still holds React (or a TODO:qat) stays React —
  // its original, as <name>.react.<ext> — and its migrated name mounts it as an island with the
  // app's React (@qatjs/bridge-react/island). What it imports that migrate changed comes along as
  // React too (their originals, as .react copies); what migrate left alone is shared.
  /** @type {any[]} */ const bridged = []
  /** @type {Set<string>} */ const islandPackages = new Set()
  if (keepUnconverted) {
    const original = new Map(files.map((/** @type {string} */ f) => [f, readFileSync(f, 'utf8')]))
    const resultOf = (/** @type {string} */ f) => results.find((/** @type {any} */ x) => x.file === f && !x.generated)
    // (a module with no React in it — a store, types, services — is the same in both worlds: shared,
    // so an island reads the app's one store, not a copy)
    const changed = (/** @type {string} */ f) => {
      const r = resultOf(f)
      return !!r && r.code != null && r.constructs.length > 0
    }
    const resolveOriginal = (/** @type {string} */ from, /** @type {string} */ spec) => {
      const base = resolve(dirname(from), spec)
      return [base, ...['.tsx', '.ts', '.jsx', '.js'].map((e) => base + e), ...['.tsx', '.ts', '.jsx', '.js'].map((e) => join(base, 'index' + e))].find((p) => original.has(p)) ?? null
    }
    const reactName = (/** @type {string} */ f) => f.replace(/\.(tsx|ts|jsx|js)$/, (m) => '.react' + (m === '.js' && hasJSX(original.get(f) ?? '', /\.tsx?$/.test(f) ? 'tsx' : 'jsx') ? '.jsx' : m))
    const entry = results.find((/** @type {any} */ r) => /render\(/.test(r.code ?? '') && /\bfrom '@qatjs\/core'/.test(r.code ?? '') && !r.generated)?.file
    const layout = project.routes?.layout
    const exportsOf = (/** @type {string} */ f) => {
      const program = /** @type {any} */ (parseSync(f.replace(/\.js$/, '.jsx'), original.get(f), { lang: /\.tsx?$/.test(f) ? 'tsx' : 'jsx' }).program)
      /** @type {{ name: string, local: string }[]} */ const out = []
      for (const st of program.body) {
        if (st.type === 'ExportDefaultDeclaration') out.push({ name: 'default', local: st.declaration.id?.name ?? st.declaration.name ?? 'default' })
        else if (st.type === 'ExportNamedDeclaration' && st.declaration && st.exportKind !== 'type') {
          const d = st.declaration
          if (d.type === 'FunctionDeclaration' || d.type === 'ClassDeclaration') out.push({ name: d.id.name, local: d.id.name })
          else if (d.type === 'VariableDeclaration') for (const v of d.declarations) v.id.type === 'Identifier' && out.push({ name: v.id.name, local: v.id.name })
        } else if (st.type === 'ExportNamedDeclaration' && !st.source && st.exportKind !== 'type') for (const sp of st.specifiers) out.push({ name: sp.exported.name, local: sp.local.name })
      }
      return out
    }
    /** @type {Map<string, string>} */ const copies = new Map() // original file → its React copy's code
    const copy = (/** @type {string} */ f) => {
      if (copies.has(f)) return
      copies.set(f, '')
      let code = original.get(f) ?? ''
      code = code.replace(/(\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)(['"])(\.{1,2}\/[^'"]+)\2/g, (/** @type {string} */ m, /** @type {string} */ pre, /** @type {string} */ q, /** @type {string} */ spec) => {
        const t = resolveOriginal(f, spec)
        if (!t) return m
        const target = changed(t) ? (copy(t), reactName(t)) : (renamed.get(t) ?? t)
        return `${pre}${q}${specifier(dirname(reactName(f)), target)}${q}`
      })
      copies.set(f, (hasJSX(original.get(f) ?? '', /\.tsx?$/.test(f) ? 'tsx' : 'jsx') ? '/** @jsxImportSource react */\n' : '') + code)
    }
    const reactMajor = (() => {
      try {
        const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
        return Number(/(\d+)/.exec(pkg.dependencies?.react ?? pkg.devDependencies?.react ?? '18')?.[1] ?? 18)
      } catch {
        return 18
      }
    })()
    const reactImports = reactMajor >= 18 ? `import { createElement } from 'react'\nimport { createRoot } from 'react-dom/client'\n` : `import { createElement } from 'react'\nimport { render, unmountComponentAtNode } from 'react-dom'\n`
    const reactApi = reactMajor >= 18 ? '{ createElement, createRoot }' : '{ createElement, render, unmountComponentAtNode }'
    for (const r of results) {
      if (r.generated || !r.code || r.file === layout || r.file === entry || !/\.(tsx|jsx|qx)$/.test(r.out ?? '')) continue
      const left = r.code.includes('TODO:qat') || r.constructs.some((/** @type {any} */ c) => !c.auto)
      if (!left) continue
      const exported = exportsOf(r.file)
      const components = exported.filter((x) => /^[A-Z]/.test(x.name === 'default' ? x.local : x.name))
      if (!components.length) continue // (a module of hooks or helpers cannot be an island: it stays converted)
      copy(r.file)
      const rel = specifier(dirname(r.out), reactName(r.file))
      const name = (/** @type {{ name: string, local: string }} */ x) => (x.name === 'default' ? x.local : x.name)
      const lines = [
        `// qatjs migrate --keep-unconverted: ${components.map(name).join(', ')} ${components.length > 1 ? 'are' : 'is'} still React — ${basename(reactName(r.file))} is the original,`,
        `// mounted as an island with this app's React (@qatjs/bridge-react). Convert it later (qatjs migrate --ai, or by hand).`,
        ...r.todos.map((/** @type {string} */ t) => `// TODO:qat ${t.replace(/\s*\n\s*/g, ' ')}`),
        reactImports.trimEnd(),
        `import { island } from '@qatjs/bridge-react/island'`,
        `import { ${exported.map((x) => (x.name === 'default' ? `default as React_${x.local}` : `${x.name} as React_${x.name}`)).join(', ')} } from ${JSON.stringify(rel)}`,
        '',
        ...exported.map((x) => {
          const local = `React_${x.name === 'default' ? x.local : x.name}`
          if (!/^[A-Z]/.test(name(x))) return x.name === 'default' ? `export default ${local}` : `export { ${local} as ${x.name} }`
          return x.name === 'default' ? `export default island(${local}, ${reactApi})` : `export const ${x.name} = island(${local}, ${reactApi})`
        }),
        '',
      ]
      bridged.push({ file: r.file, out: r.out, react: reactName(r.file), constructs: r.constructs.filter((/** @type {any} */ c) => !c.auto).length })
      r.code = lines.join('\n')
      r.errors = []
      r.bridged = true
      // what was left in it now runs as React
      for (const c of r.constructs) if (!c.auto) (c.bridged = true)
    }
    for (const [f, code] of copies) if (code) results.push({ file: f, out: reactName(f), code, constructs: [], todos: [], generated: true, reactCopy: true })
    // the packages the islands import stay in package.json (--write-package)
    for (const code of copies.values()) for (const [, , , spec] of code.matchAll(/(\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)(['"])((?![./])[^'"]+)\2/g)) islandPackages.add(spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0])
  }
  // index.html: the entry's new name
  const html = join(dir, 'index.html')
  // create-react-app: public/index.html has no script (the build injected it): the page moves to
  // the root, %PUBLIC_URL% resolved, with the entry as its module script
  const cra = join(dir, 'public/index.html')
  const craEntry = !existsSync(html) && existsSync(cra) && results.find((/** @type {any} */ r) => !r.generated && /render\(/.test(r.code ?? '') && /\bfrom '@qatjs\/core'/.test(r.code ?? ''))
  if (craEntry) {
    const moved = readFileSync(cra, 'utf8').replace(/%PUBLIC_URL%/g, '').replace(/<\/body>/i, `  <script type="module" src="/${relativeURL(dir, craEntry.out)}"></script>\n  </body>`)
    results.push({ file: cra, out: html, code: moved, constructs: [{ kind: 'create-react-app public/index.html', auto: true, line: 1 }], todos: [], generated: true, moved: true })
  }
  const page = existsSync(html) ? readFileSync(html, 'utf8') : null
  const newPage = page?.replace(/(<script\b[^>]*\bsrc=["'])([^"']+)(["'])/g, (m, a, src, b) => {
    const f = join(dir, src.replace(/^\//, ''))
    return renamed.has(f) ? a + '/' + relativeURL(dir, renamed.get(f)) + b : m
  })
  if (write)
    for (const r of results) {
      if (!r.code || r.error) continue
      writeFileSync(r.out, r.code)
      if (r.out !== r.file && (!r.generated || r.moved)) rmSync(r.file)
      if (r.css) writeFileSync(r.out.replace(/\.\w+$/, '.css'), r.css + '\n')
    }
  if (write && newPage && newPage !== page) writeFileSync(html, newPage)
  // tsconfig.json: JSX is Qat's now (React's islands keep theirs: their files say so), and imports
  // carry extensions; the rest of the project's settings stay
  const tsconfig = join(dir, 'tsconfig.json')
  /** @type {string[]} */ const tsChanged = []
  if (existsSync(tsconfig) && results.some((/** @type {any} */ r) => /\.(tsx|qx)$/.test(r.out ?? ''))) {
    try {
      const text = readFileSync(tsconfig, 'utf8')
      const cfg = parseJSONC(text)
      const o = (cfg.compilerOptions ??= {})
      /** @type {Record<string, unknown>} */
      const want = { jsx: 'preserve', jsxImportSource: '@qatjs/core', module: 'esnext', moduleResolution: 'bundler', allowImportingTsExtensions: true, noEmit: true }
      if (/^es(3|5|2015|2016|2017|2018|2019)$/i.test(o.target ?? '')) want.target = 'es2022'
      // written for TypeScript before 4.4, where a catch variable is `any`: keep it so under 5.4+
      const tsRange = (() => {
        try {
          const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
          return pkg.devDependencies?.typescript ?? pkg.dependencies?.typescript ?? ''
        } catch {
          return ''
        }
      })()
      if (/^[\^~]?(1|2|3)\.|^[\^~]?4\.[0-3]\b/.test(tsRange) && o.strict && o.useUnknownInCatchVariables === undefined) want.useUnknownInCatchVariables = false
      for (const [k, v] of Object.entries(want)) if (o[k] !== v) (o[k] = v), tsChanged.push(k)
      if (tsChanged.length && write) writeFileSync(tsconfig, JSON.stringify(cfg, null, 2) + '\n')
    } catch {}
  }
  const all = results.flatMap((/** @type {any} */ r) => r.constructs)
  const auto = all.filter((/** @type {any} */ c) => c.auto).length
  /** @type {Record<string, any>} */
  const unresolved = {}
  for (const c of all) if (!c.auto && !c.bridged) unresolved[c.kind] = (unresolved[c.kind] ?? 0) + 1
  return {
    to,
    // --keep-unconverted: the files kept as React islands, and the constructs they still hold
    bridged: bridged.map((b) => ({ file: relativeURL(dir, b.file), react: relativeURL(dir, b.react), constructs: b.constructs })),
    bridgedConstructs: all.filter((/** @type {any} */ c) => c.bridged).length,
    islandPackages: [...islandPackages].sort(),
    envRuntime,
    tsconfig: tsChanged,
    tests: tests.map((/** @type {any} */ f) => relativeURL(dir, f)),
    unresolved: Object.entries(unresolved).sort((a, b) => b[1] - a[1]),
    files: results.map((/** @type {any} */ r) => ({ file: relativeURL(dir, r.file), out: r.out && relativeURL(dir, r.out), constructs: r.constructs.length, auto: r.constructs.filter((/** @type {any} */ c) => c.auto).length, todos: r.todos, errors: r.errors ?? [], error: r.error, code: r.code })),
    constructs: all.length,
    auto,
    coverage: all.length ? auto / all.length : 1,
  }
}

// ---------------------------------------------------------------- --audit

/** what each dependency becomes (the §11 dictionary, then the package's own metadata) */
/** @type {Record<string, string>} */
const REPLACED = {
  react: 'qat',
  'react-dom': 'qat (render)',
  'react-router': '@qatjs/router',
  'react-router-dom': '@qatjs/router',
  '@tanstack/react-query': '@qatjs/load',
  'react-query': '@qatjs/load',
  swr: '@qatjs/load',
  zustand: '@qatjs/store',
  'react-redux': '@qatjs/store',
  jotai: 'signals (state / signal)',
  recoil: 'signals (state / signal)',
  'styled-components': '<style> in .qx (class and style:--var bindings)',
  '@emotion/styled': '<style> in .qx (class and style:--var bindings)',
  '@emotion/react': '<style> in .qx',
  'react-hook-form': '@qatjs/form',
  formik: '@qatjs/form',
  'react-helmet': '@qatjs/head',
  'react-helmet-async': '@qatjs/head',
  classnames: 'class:name={…} bindings',
  clsx: 'class:name={…} bindings (or keep: it works as is)',
  'react-transition-group': 'transition: directives',
  'framer-motion': 'transition: directives (simple cases); keep via bridge-react for the rest',
  'prop-types': 'TypeScript prop types (removed)',
  '@vitejs/plugin-react': 'nothing (qat compiles JSX)',
  '@vitejs/plugin-react-swc': 'nothing (qat compiles JSX)',
  '@babel/preset-react': 'nothing (qat compiles JSX)',
  // (tools for React's own rules: named by React, but no component to keep in an island)
  'eslint-plugin-react': 'nothing (its rules are React\'s; qatjs check reads .qx and .tsx)',
  'eslint-plugin-react-hooks': 'nothing (no hooks, no rules of hooks)',
  'eslint-plugin-react-refresh': 'nothing (qatjs dev swaps components itself)',
  webpack: 'qatjs dev / qatjs compress',
  'webpack-cli': 'qatjs dev / qatjs compress',
  'webpack-dev-server': 'qatjs dev / qatjs compress',
  vite: 'qatjs dev / qatjs compress',
  'react-scripts': 'qatjs dev / qatjs compress',
  '@testing-library/react': "@testing-library/dom, on what Qat's render() puts in the page",
}
/** framework-independent, but with a Qat-native alternative worth knowing */
/** @type {Record<string, string>} */
const WORKS_NOTE = { redux: 'framework-independent (store.subscribe); @qatjs/store is the Qat-native alternative', '@reduxjs/toolkit': 'framework-independent (store.subscribe); @qatjs/store is the Qat-native alternative' }
/** what each replacement adds to package.json (--write-package) */
/** @type {Record<string, string>} */
const ADDS = { qat: '@qatjs/core', 'qat (render)': '@qatjs/core', '@qatjs/router': '@qatjs/router', '@qatjs/load': '@qatjs/load', '@qatjs/store': '@qatjs/store', '@qatjs/form': '@qatjs/form', '@qatjs/head': '@qatjs/head', 'qatjs dev / qatjs compress': '@qatjs/toolchain' }
/** @type {Record<string, string>} */
const NONE = { next: 'a React framework (routing, SSR, server components): the app moves, not the package', gatsby: 'a React framework', remix: 'a React framework', '@remix-run/react': 'a React framework', 'react-native': 'native rendering', expo: 'native rendering', '@react-three/fiber': 'a React renderer (keep the scene in a bridge-react island)' }

/**
 * The package an import specifier names: `react-dom/client` → `react-dom`, `@mui/material/Button`
 * → `@mui/material`; null for a relative, absolute, `#imports` or URL (`node:`, `https:`) specifier.
 */
export function packageOf(/** @type {string} */ spec) {
  if (/^(?:[./#]|[a-z][\w+.-]*:)/i.test(spec)) return null
  return /^(@[^/]+\/[^/]+|[^/@][^/]*)/.exec(spec)?.[1] ?? null
}

/**
 * What each package becomes in Qat, from import specifiers or package names (each reduced to its
 * package, once, in first-seen order): the §11 dictionary (REPLACED, WORKS_NOTE, NONE), then the
 * package's own metadata — React among its dependencies or peers means: keep it in a bridge-react
 * island. Pure: `metadata(name)` may return the installed package.json (audit() reads node_modules);
 * without one, the name decides (`@mui/*`, `react-*`, `*-react`, …). The migrate playground runs it
 * on the imports of pasted code.
 * @param {Iterable<string>} specifiers
 * @param {{ metadata?: (name: string) => any }} [options]
 * @returns {{ name: string, verdict: import('./types').AuditRow['verdict'], detail: string }[]}
 */
export function auditImports(specifiers, { metadata = () => null } = {}) {
  const rows = []
  const seen = new Set()
  for (const spec of specifiers) {
    const name = packageOf(spec)
    if (!name || seen.has(name)) continue
    seen.add(name)
    /** @type {import('./types').AuditRow['verdict']} */ let verdict
    let detail
    // @types/x follows x (Qat ships its own types)
    const typesOf = /^@types\/(.+)$/.exec(name)?.[1]?.replace(/^(.+)__(.+)$/, '@$1/$2')
    if (typesOf && (REPLACED[typesOf] || typesOf === 'react-redux')) (verdict = 'replaced by'), (detail = `nothing (${typesOf} is replaced; Qat ships its types)`)
    else if (REPLACED[name]) (verdict = 'replaced by'), (detail = REPLACED[name])
    else if (WORKS_NOTE[name]) (verdict = 'works as is'), (detail = WORKS_NOTE[name])
    else if (NONE[name]) (verdict = 'no equivalent'), (detail = NONE[name])
    else {
      // the package's own metadata, when known: does it need React?
      const meta = metadata(name)
      const needsReact = meta ? 'react' in { ...meta.peerDependencies, ...meta.dependencies } : /^(@mui\/|@chakra-ui\/|@radix-ui\/|@headlessui\/react|antd$|react-|recharts$|@react-)/.test(name) || name.endsWith('-react')
      if (needsReact) (verdict = 'keep via bridge-react'), (detail = 'React components: mount them in a bridge-react island (its own React copy)')
      else (verdict = 'works as is'), (detail = 'framework-independent')
    }
    rows.push({ name, verdict, detail })
  }
  return rows
}

/**
 * @param {string} dir
 * @returns {import('./types').AuditRow[]}
 */
export function audit(dir) {
  dir = resolve(dir)
  // (the app's package.json: the directory's, or the nearest above it — `qatjs migrate src --audit`)
  let at = dir
  while (!existsSync(join(at, 'package.json')) && dirname(at) !== at) at = dirname(at)
  if (!existsSync(join(at, 'package.json'))) throw new Error(`qatjs migrate: no package.json in ${dir} or above it (--audit reads the app's dependencies from it)`)
  const pkg = JSON.parse(readFileSync(join(at, 'package.json'), 'utf8'))
  /** @type {Record<string, string>} */
  const deps = { ...pkg.dependencies, ...pkg.devDependencies }
  // the installed package.json, from the nearest node_modules up
  const metadata = (/** @type {string} */ name) => {
    for (let d = dir; ; d = dirname(d)) {
      const f = join(d, 'node_modules', name, 'package.json')
      if (existsSync(f)) return JSON.parse(readFileSync(f, 'utf8'))
      if (dirname(d) === d) return null
    }
  }
  return auditImports(Object.keys(deps), { metadata }).map(({ name, verdict, detail }) => ({ name, range: deps[name], verdict, detail }))
}

/**
 * Every package a source file imports (static and dynamic imports, re-exports, `require('x')`), in
 * order of appearance: what the migrate playground audits.
 */
export function importsOf(/** @type {string} */ source, /** @type {string} */ file = 'App.tsx') {
  const lang = /\.(tsx|ts)$/.test(file) ? 'tsx' : 'jsx'
  const { program } = /** @type {any} */ (parseSync(file.replace(/\.(js|ts)$/, lang === 'tsx' ? '.tsx' : '.jsx'), source, { lang }))
  /** @type {string[]} */ const out = []
  walk(program, (/** @type {any} */ n) => {
    if ((n.type === 'ImportDeclaration' || n.type === 'ExportAllDeclaration' || n.type === 'ExportNamedDeclaration') && n.source) out.push(n.source.value)
    else if (n.type === 'ImportExpression' && n.source.type === 'Literal' && typeof n.source.value === 'string') out.push(n.source.value)
    else if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name === 'require' && n.arguments[0]?.type === 'Literal' && typeof n.arguments[0].value === 'string') out.push(n.arguments[0].value)
  })
  return out
}

/**
 * package.json from the audit (--write-package): what is replaced goes and its Qat package comes,
 * React islands get @qatjs/bridge-react, the rest stays; scripts move to qatjs dev/compress/preview.
 */
export function writePackage(/** @type {string} */ dir, { version = RANGE, write = true, keepReact = false, keep = /** @type {string[]} */ ([]) } = {}) {
  dir = resolve(dir)
  const file = join(dir, 'package.json')
  const pkg = JSON.parse(readFileSync(file, 'utf8'))
  const rows = audit(dir)
  /** @type {{ removed: string[], added: string[], kept: string[], held: string[], bridgedOn: string[], raised: string[], scripts: Record<string, string>, lint?: Record<string, string> }} */
  const changes = { removed: [], added: [], kept: [], held: [], bridgedOn: [], raised: [], scripts: {} }
  const deps = { ...pkg.dependencies }
  const dev = { ...pkg.devDependencies }
  const add = (/** @type {any} */ name, to = deps, range = version) => {
    if (deps[name] || dev[name]) return
    to[name] = range
    changes.added.push(name)
  }
  // (--keep-unconverted: islands run on the app's React, so React stays, with the bridge; and so
  // for a kept React library — @hospitalrun/components, @mui/material — in a bridge-react island:
  // removed, every island imported a `react` nothing resolved, 14 D HospitalRun)
  if (rows.some((r) => r.verdict === 'keep via bridge-react')) keepReact = true
  const reactKept = (/** @type {string} */ name) => (keepReact && /^(react|react-dom|@types\/react|@types\/react-dom)$/.test(name)) || keep.includes(name) || keep.includes(name.replace(/^@types\//, ''))
  if (keepReact) add('@qatjs/bridge-react')
  for (const r of rows) {
    if (r.verdict === 'replaced by') {
      // (the replacement comes in either way: the migrated code uses it; an island's package stays too)
      const q = ADDS[r.detail]
      if (q === '@qatjs/toolchain') add(q, dev)
      else if (q) add(q)
      if (reactKept(r.name)) {
        changes.kept.push(r.name)
        if (!r.name.startsWith('@types/') && keep.includes(r.name)) changes.held.push(r.name)
        else if (!r.name.startsWith('@types/')) changes.bridgedOn.push(r.name)
        continue
      }
      delete deps[r.name]
      delete dev[r.name]
      changes.removed.push(r.name)
      if (r.name === '@testing-library/react') add('@testing-library/dom', dev, '^10.4.0')
    } else {
      changes.kept.push(r.name)
      if (r.verdict === 'keep via bridge-react') add('@qatjs/bridge-react')
    }
  }
  add('@qatjs/core')
  add('@qatjs/toolchain', dev)
  // (Qat's language tools need TypeScript 5.4 or later)
  for (const t of [deps, dev]) if (t.typescript && /^[\^~]?[1-4]\./.test(t.typescript)) changes.raised.push(`typescript ${t.typescript} → ^6.0.3`), (t.typescript = '^6.0.3')
  // (the classes the React app used with no rule anywhere: React never checked them; here they are
  // warnings until defined — the project's choice, written once, 14 D M3)
  if (pkg.qat?.lint?.['class-unknown'] === undefined) (pkg.qat ??= {}), (pkg.qat.lint = { ...pkg.qat.lint, 'class-unknown': 'warn' }), (changes.lint = { 'class-unknown': 'warn' })
  const scripts = { ...pkg.scripts }
  for (const [k, v] of Object.entries(scripts)) {
    const next = v
      .replace(/\breact-scripts start\b|\bvite(?: dev)?(?=\s|$)(?! build| preview)/, 'qatjs dev')
      .replace(/\breact-scripts build\b|\bvite build\b/, 'qatjs compress')
      .replace(/\bvite preview\b/, 'qatjs preview')
    if (next !== v) (scripts[k] = next), (changes.scripts[k] = next)
  }
  if (/react-scripts (test|eject)/.test(Object.values(scripts).join(' '))) changes.scripts.note = 'react-scripts test / eject have no qat equivalent: tests run with Vitest (happy-dom)'
  const sorted = (/** @type {any} */ o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)))
  const next = { ...pkg, scripts, dependencies: sorted(deps), devDependencies: sorted(dev) }
  if (write) writeFileSync(file, JSON.stringify(next, null, 2) + '\n')
  return { changes, pkg: next }
}

/** `qatjs migrate <dir> [--to tsx|qx] [--audit] [--json] [--dry] [--write-package]`: the CLI */
/**
 * What to say of package.json after a migration without --write-package: nothing when the app's
 * manifest — the nearest one at or above `dir`, which may be a folder of the app (`src/`) — lists
 * `@qatjs/core`; else that it does not, with the command. It read `dir/package.json` alone and
 * looked for a dependency called `qat` (the name before 0.9): after `qatjs migrate src`, in an app
 * that already ran on Qat, it said "it lists no qat" (D375).
 * @param {string} dir
 * @returns {string | null}
 */
export function packageNote(dir) {
  let at = dir
  while (!existsSync(join(at, 'package.json')) && dirname(at) !== at) at = dirname(at)
  const file = join(at, 'package.json')
  /** @type {any} */ let pkg = {}
  try {
    pkg = JSON.parse(readFileSync(file, 'utf8'))
  } catch {}
  if ({ ...pkg.dependencies, ...pkg.devDependencies }['@qatjs/core']) return null
  const where = existsSync(file) ? relative(process.cwd(), file) || 'package.json' : 'package.json'
  return `${where} is as it was: it lists no @qatjs/core, so the app does not run yet — run \`qatjs migrate ${relative(process.cwd(), at) || '.'} --write-package\` (React and its libraries out, @qatjs/core and the @qatjs packages the code imports in)`
}

/**
 * @param {string} dir
 * @param {import('./types').MigrateOptions} [options]
 * @returns {Promise<number>}
 */
export async function migrate(dir, { to = 'tsx', audit: onlyAudit = false, json = false, dry = false, writePackage: pkgToo = false, keepUnconverted = false, ai = false, yes = false, log: log0 = console.log } = {}) {
  const log = log0 ?? (() => {})
  // an Angular app: the Angular converter, the same flags (Phase 10 B2)
  const { isAngular, migrateAngular } = await import('./migrate-angular/cli.js')
  if (isAngular(dir)) return migrateAngular(dir, { audit: onlyAudit, json, dry, writePackage: pkgToo, keepUnconverted, ai, yes, log })
  if (onlyAudit) {
    const rows = audit(dir)
    if (json) log(JSON.stringify(rows, null, 2))
    else {
      const w = Math.max(...rows.map((r) => r.name.length))
      for (const r of rows) log(`${r.name.padEnd(w)}  ${r.verdict.padEnd(21)}  ${r.detail}`)
    }
    return 0
  }
  // --ai on a project migrate already converted goes straight to what is left (its islands'
  // wrappers import React on purpose: converting again would undo them)
  // (tests are left as they are: they may import React's testing tools)
  const own = sources(existsSync(join(resolve(dir), 'src')) ? join(resolve(dir), 'src') : resolve(dir)).filter((/** @type {string} */ f) => !isTest(f))
  const converted = ai && !own.some((/** @type {string} */ f) => {
    const t = readFileSync(f, 'utf8')
    return /\bfrom\s+['"](react|react-dom|react-router-dom)(\/[^'"]*)?['"]/.test(t) && !t.includes('@qatjs/bridge-react/island')
  })
  // (a project whose sources import qat is migrate's own output: run again, it converted 14 more
  // "constructs" and deleted the CSS imports it had written — nothing is converted twice; 14 D M2)
  const qatAlready = !converted && own.filter((/** @type {string} */ f) => /\bfrom\s*['"](qat|@qatjs\/[\w-]+)(\/[^'"]*)?['"]/.test(readFileSync(f, 'utf8')))
  const skip = converted || (qatAlready && qatAlready.length > 0)
  const report = skip ? { to, bridged: [], bridgedConstructs: 0, islandPackages: [], envRuntime: [], tests: [], unresolved: [], files: [], constructs: 0, auto: 0, coverage: 1 } : migrateProject(dir, { to, write: !dry, keepUnconverted })
  if (converted) log('already migrated: the TODO:qat left go to the agent')
  else if (skip && qatAlready) log(`already migrated: ${qatAlready.length} source file${qatAlready.length === 1 ? '' : 's'} import qat (${relative(resolve(dir), qatAlready[0])}${qatAlready.length > 1 ? ', …' : ''}) — nothing converted again; run it on the React sources${pkgToo ? '' : ', or with --write-package for package.json alone'}`)
  else if (json) log(JSON.stringify({ ...report, files: report.files.map(({ code, ...f }) => (void code, f)) }, null, 2))
  else {
    for (const f of report.files) if (f.constructs || f.error) log(`${f.file} → ${f.out ?? f.file}: ${f.error ? 'error: ' + f.error : `${f.auto}/${f.constructs} automatic${f.todos.length ? `, ${f.todos.length} TODO:qat` : ''}`}`)
    log(`${report.auto} of ${report.constructs} React constructs converted automatically (${Math.round(report.coverage * 100)}%), target ${to}${dry ? ' (dry run: nothing written)' : ''}`)
    if (report.tests.length) log(`${report.tests.length} test files left as they are (React testing tools): ${report.tests.slice(0, 3).join(', ')}${report.tests.length > 3 ? ', …' : ''}`)
    if (report.tsconfig?.length) log(`tsconfig.json: ${report.tsconfig.join(', ')} set for Qat`)
    if (report.bridged.length) log(`kept as React islands (--keep-unconverted): ${report.bridged.map((b) => `${b.file} → ${b.react}`).join(', ')} — ${report.bridgedConstructs} construct${report.bridgedConstructs === 1 ? '' : 's'} running as React`)
    if (report.envRuntime?.length) log(`.env: ${report.envRuntime.map((n) => `PUBLIC_${n}`).join(', ')} = runtime (read as REACT_APP_*/VITE_* and defined in no .env file: supply them where the app is deployed, or set them in .env)`)
    if (report.unresolved.length) log('left by hand, by kind:\n' + report.unresolved.slice(0, 10).map(([k, n]) => `  ${String(n).padStart(4)}  ${k}`).join('\n'))
  }
  // (without --write-package, package.json still lists React and no qat: `qatjs dev` would serve an
  // empty import map — said, with the command, 14 D M4)
  if (!pkgToo && !json && !dry && report.files.length) {
    const said = packageNote(resolve(dir))
    if (said) log(said)
  }
  if (pkgToo) {
    // (a package the migrated code still imports — the hand-left `useSelector` from react-redux —
    // stays until the TODO is done: removed, every such file failed to resolve; HospitalRun, 14 D)
    const still = new Set(report.islandPackages)
    for (const f of report.files) if (f.code && !f.error) for (const [, , , spec] of f.code.matchAll(/(\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)(['"])((?![./])[^'"]+)\2/g)) still.add(spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : spec.split('/')[0])
    const { changes } = writePackage(dir, { write: !dry, keepReact: report.bridged.length > 0, keep: [...still] })
    if (json) log(JSON.stringify({ package: changes }, null, 2))
    else log(`package.json${dry ? ' (dry run)' : ''}: removed ${changes.removed.join(', ') || 'nothing'}; added ${changes.added.join(', ') || 'nothing'}${changes.raised.length ? `; raised ${changes.raised.join(', ')}` : ''}${Object.keys(changes.scripts).length ? `; scripts ${Object.entries(changes.scripts).map(([k, v]) => `${k}: ${v}`).join(', ')}` : ''}${changes.lint ? '; qat.lint class-unknown: warn (the classes React used with no rule: warnings until defined)' : ''}${changes.held.length ? `; kept ${changes.held.join(', ')} (the migrated code still imports ${changes.held.length === 1 ? 'it' : 'them'}: the hand-left TODOs; remove once they are done)` : ''}${changes.bridgedOn.length ? `; kept ${changes.bridgedOn.join(', ')} (the React libraries kept run on it, in bridge-react islands)` : ''}`)
  }
  // --ai: what is left goes to the agent connected to `qatjs mcp` (mcp.js), one TODO at a time
  if (ai && !dry) {
    const { proposeAll } = await import('./migrate-ai.js')
    const r = await proposeAll(dir, { yes, log })
    report.proposed = r.proposed
    report.applied = r.applied
  }
  return report.files.some((f) => f.error) ? 1 : 0
}
