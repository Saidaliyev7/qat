// `qat migrate` (main spec §11, additions §3 and §5.3): React → Qat, standard `.tsx` by default
// (the smaller diff), `--to qx` all the way. A codemod over the oxc AST using the React → Qat
// dictionary; what it cannot convert is left as `// TODO:qat` with the original in a comment.
// Every React construct it meets is counted, so the report gives the automatic coverage.
// `--audit` classifies the dependencies instead.
import { existsSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join, relative, resolve } from 'node:path'
import { compile, qx2tsx } from '@qat/compiler'
import { parseSync } from 'oxc-parser'

const HTML_ATTRS = new Set(['disabled', 'type', 'name', 'value', 'id', 'title', 'href', 'checked', 'placeholder', 'required', 'hidden', 'role', 'tabIndex', 'form'])
const DOM_EVENTS_ON_CHANGE_INPUT = (tag, attrs) => (tag === 'input' && !/^(checkbox|radio|file)$/.test(attrs.type ?? '')) || tag === 'textarea'
const WRAPPERS = /^(BrowserRouter|HashRouter|MemoryRouter|QueryClientProvider|StrictMode|React\.StrictMode|HelmetProvider|Fragment|React\.Fragment)$/
const NAVLINK = 'NavLink: an <a href> now; for the active class use the router’s route signal (class:active={…})'
const lowerFirst = (s) => s[0].toLowerCase() + s.slice(1)
const kebab = (s) => s.replace(/[A-Z]/g, (c, i) => (i ? '-' : '') + c.toLowerCase())

/** walk every child node of `n` */
function children(n) {
  const out = []
  for (const k in n) {
    if (k === 'parent' || k === 'type' || k === 'start' || k === 'end' || k === 'range' || k === 'loc') continue
    const v = n[k]
    if (Array.isArray(v)) for (const x of v) x && typeof x === 'object' && typeof x.type === 'string' && out.push(x)
    else if (v && typeof v === 'object' && typeof v.type === 'string') out.push(v)
  }
  return out.sort((a, b) => a.start - b.start)
}
function walk(n, fn, parent = null) {
  if (fn(n, parent) === false) return
  for (const c of children(n)) walk(c, fn, n)
}

/**
 * Convert one file. `project` carries what other files define (zustand stores, contexts, styled
 * components are per file). Returns { code, css, ext, constructs, todos } — or null when the file
 * has nothing React in it.
 */
export function convert(source, { file, to = 'tsx', project = { stores: new Map(), contexts: new Map() } }) {
  const T = to === 'tsx'
  const lang = /\.(tsx|ts)$/.test(file) ? 'tsx' : 'jsx'
  const ast = parseSync(file.replace(/\.(js|ts)$/, lang === 'tsx' ? '.tsx' : '.jsx'), source, { lang, preserveParens: false }).program
  const constructs = []
  const todos = []
  const count = (kind, auto, at) => constructs.push({ kind, auto, line: at == null ? 0 : lineOf(at) })
  const lineOf = (pos) => source.slice(0, pos).split('\n').length
  const src = (n) => source.slice(n.start, n.end)
  const qatImports = new Set()
  const routerImports = new Set()
  const extraImports = []
  const fileTodos = []
  const styled = new Map() // Name → { tag, css, interps, name }
  let usesReact = false
  // user names that collide with Qat's (macros, compile targets, what migrate imports) are renamed
  const TAKEN = new Set(['state', 'derived', 'load', 'effect', 'watch', 'mount', 'unmount', 'idle', 'emits', 'emit', 'expose', 'provide', 'inject', 'raw', 'shallow', 'ref', 'untrack', 'batch', 'defer', 'transition', 'If', 'For', 'navigate', 'params', 'query', 'store', 'render'])
  const renames = new Map()
  walk(ast, (n, par) => {
    const decl = (id) => id?.type === 'Identifier' && TAKEN.has(id.name) && renames.set(id.name, id.name === 'ref' ? 'forwardedRef' : id.name + 'Value')
    // (const navigate = useNavigate() goes: the name is the router's import then)
    if (n.type === 'VariableDeclarator' && !(n.id.name === 'navigate' && /useNavigate$/.test(n.init?.callee?.name ?? ''))) walk(n.id, (x, pp) => void (x.type === 'Identifier' && !(pp?.type === 'Property' && pp.key === x && !pp.shorthand) && decl(x)))
    if ((n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression') && n.params) for (const p of n.params) walk(p, (x, pp) => void (x.type === 'Identifier' && !(pp?.type === 'Property' && pp.key === x && !pp.shorthand) && decl(x)))
    void par
  })
  const nm = (name) => renames.get(name) ?? name
  // a custom hook (a function named use…, not a component) is plain reactive JS: the runtime API,
  // reads are calls, and its parameters are accessors (call sites pass () => value: the closure rule)
  let hookMode = false
  const RUNTIME = { state: 'signal', derived: 'computed', mount: 'onMount', effect: 'effect', inject: 'inject', provide: 'provide', load: 'createLoad' }
  const api = (name) => (hookMode ? RUNTIME[name] ?? name : name)
  const C = () => T || hookMode
  // (a hook's imports are runtime imports in either target)
  const runtimeImports = new Set()
  const need = (name) => (hookMode ? runtimeImports.add(api(name)) : qatImports.add(name))
  // <Route path element={<Page />}>: the page components (their imports become split points in routes.js)
  const routeElements = new Map()
  walk(ast, (n) => {
    if (n.type !== 'JSXElement' || n.openingElement.name.name !== 'Route') return
    const el = n.openingElement.attributes.find((a) => a.type === 'JSXAttribute' && a.name.name === 'element')?.value?.expression
    if (el?.type === 'JSXElement' && el.openingElement.attributes.length === 0 && el.openingElement.name.type === 'JSXIdentifier') routeElements.set(el.openingElement.name.name, null)
  })
  for (const st of ast.body) if (st.type === 'ImportDeclaration') for (const sp of st.specifiers) if (routeElements.has(sp.local.name) && st.source.value.startsWith('.')) routeElements.set(sp.local.name, st.source.value)
  const provides = []
  let bodyOf = null

  // ---------------------------------------------------------------- pre-pass: imports, styled, stores
  const removeImport = new Set()
  for (const st of ast.body) {
    if (st.type !== 'ImportDeclaration') continue
    const from = st.source.value
    if (from === 'react' || from === 'react/jsx-runtime') (usesReact = true), removeImport.add(st), count('import react', true, st.start)
    else if (/^react-router(-dom)?$/.test(from)) removeImport.add(st), count('import react-router', true, st.start)
    else if (/^(@tanstack\/react-query|react-query)$/.test(from)) removeImport.add(st), count('import react-query', true, st.start)
    else if (from === 'styled-components' || from === '@emotion/styled') removeImport.add(st), count('import styled-components', true, st.start)
    else if (from === 'zustand') removeImport.add(st), count('import zustand', true, st.start), extraImports.push(`import { store } from '@qat/store'`)
    else if (from === 'react-dom' || from === 'react-dom/client') removeImport.add(st), count('import react-dom', true, st.start), qatImports.add('render')
  }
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
      const interps = []
      let css = ''
      init.quasi.quasis.forEach((q, i) => {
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

  function propsUsed(fn) {
    const p = fn.params[0]
    const names = new Set()
    if (!p) return names
    if (p.type === 'Identifier') {
      let bad = false
      walk(fn.body, (n, par) => {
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

  function zustandStore(d) {
    const fn = d.init.arguments[0]
    if (fn?.type !== 'ArrowFunctionExpression') return null
    let body = fn.body
    if (body.type === 'ParenthesizedExpression') body = body.expression
    if (body.type !== 'ObjectExpression') return null
    const setName = fn.params[0]?.name
    const getName = fn.params[1]?.name
    const state = []
    const actions = []
    const derived = []
    for (const p of body.properties) {
      const v = p.value
      if (v.type === 'ArrowFunctionExpression' || v.type === 'FunctionExpression') {
        let callsSet = false
        walk(v, (n) => void (n.type === 'CallExpression' && n.callee.name === setName && (callsSet = true)))
        ;(callsSet || v.params.length ? actions : derived).push(p)
      } else state.push(p)
    }
    return { name: lowerFirst(d.id.name.slice(3)), hook: d.id.name, decl: d, setName, getName, state, actions, derived, keys: { state: new Set(state.map((p) => p.key.name)), actions: new Set(actions.map((p) => p.key.name)), derived: new Set(derived.map((p) => p.key.name)) } }
  }

  // ---------------------------------------------------------------- per component: what is reactive
  /** name → { kind, read } — read: how a read of the name is written (T adds `()` where reactive) */
  let scope = new Map()
  /** names shadowed by inner functions while emitting */
  const shadow = []
  const shadowed = (name) => shadow.some((s) => s.has(name))
  const setters = new Map() // setX → x
  const refs = new Set()

  /** the declarations a hook call becomes (or null to keep the statement) */
  function hookDecl(d) {
    const init = d.init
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
    if (callee === 'useNavigate') {
      count('useNavigate', true, init.start)
      routerImports.add('navigate')
      return d.id.name === 'navigate' ? '' : `const ${d.id.name} = navigate`
    }
    if (callee === 'useQuery') {
      const opts = args[0]
      if (opts?.type !== 'ObjectExpression') return null
      const get = (k) => opts.properties.find((p) => p.key?.name === k)?.value
      const fn = get('queryFn')
      if (!fn) return null
      const key = get('queryKey')
      const name = d.id.type === 'Identifier' ? d.id.name : (d.id.properties.find((p) => p.key.name === 'data')?.value.name ?? 'query') + 'Query'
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
      const extra = opts.properties.filter((p) => !['queryKey', 'queryFn'].includes(p.key?.name))
      for (const p of extra) {
        const k = p.key?.name
        const opt = { staleTime: 'stale', retry: 'retry', refetchInterval: 'refetch', refetchOnWindowFocus: 'refetchOnFocus' }[k]
        count(`useQuery ${k}`, !!opt, p.start)
        if (!opt) todos.push(`useQuery option ${k}: no equivalent (original: ${src(p)})`)
      }
      const rest = extra.map((p) => ({ staleTime: 'stale', retry: 'retry', refetchInterval: 'refetch', refetchOnWindowFocus: 'refetchOnFocus' })[p.key?.name] && `${({ staleTime: 'stale', retry: 'retry', refetchInterval: 'refetch', refetchOnWindowFocus: 'refetchOnFocus' })[p.key.name]}: ${emit(p.value)}`).filter(Boolean)
      return `const ${name} = load(${emit(fn)}${key ? `, { key: () => ${emit(key)}${rest.length ? ', ' + rest.join(', ') : ''} }` : rest.length ? `, { ${rest.join(', ')} }` : ''})`
    }
    if (callee === 'useMutation') {
      const opts = args[0]
      if (opts?.type !== 'ObjectExpression' || d.id.type !== 'Identifier') return null
      const get = (k) => opts.properties.find((p) => p.key?.name === k)?.value
      const fn = get('mutationFn')
      if (!fn) return null
      const name = d.id.name
      count('useMutation', true, init.start)
      qatImports.add('state')
      scope.set(name, { kind: 'mutation' })
      scope.set(name + 'Pending', { kind: 'state' })
      const on = (k) => (get(k) ? `(${emit(get(k))})` : null)
      const ok = on('onSuccess')
      const fail = on('onError')
      const set = (v) => (T ? `${name}Pending.set(${v})` : `${name}Pending = ${v}`)
      // (useMutation → an object with mutate() and a pending state)
      return [
        `${T ? 'const' : 'let'} ${name}Pending = state(false)`,
        `const ${name} = {`,
        `  async mutate(vars${T ? '?: any' : ''}) {`,
        `    ${set('true')}`,
        `    try {`,
        `      const result = await (${emit(fn)})(vars);`,
        ok ? `      ${ok}(result, vars);` : null,
        `      return result`,
        fail ? `    } catch (error) {\n      ;${fail}(error, vars)\n      throw error` : null,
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
        return `const ${d.id.type === 'Identifier' ? d.id.name : 'state'} = ${st.name}() // TODO:qat ${src(d)}`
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
    if (project.hooks?.has(callee) && d.id.type === 'Identifier') {
      // what a project hook returns is an accessor (a signal or computed)
      scope.set(d.id.name, { kind: 'accessor' })
      return null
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
  function emit(n) {
    if (!n) return ''
    const r = rule(n)
    return r !== undefined ? r : generic(n)
  }

  function withShadow(names, f) {
    shadow.push(names)
    try {
      return f()
    } finally {
      shadow.pop()
    }
  }
  const paramNames = (fn) => {
    const s = new Set()
    for (const p of fn.params) walk(p, (x, par) => void (x.type === 'Identifier' && !(par?.type === 'Property' && par.key === x && !par.shorthand) && s.add(x.name)))
    return s
  }

  const isComponent = (fn, name) => name && /^([A-Z]|use[A-Z])/.test(name) && fn.body?.type === 'BlockStatement'
  let parents = []

  function rule(n) {
    const par = parents[parents.length - 1]
    if (n === dropParam) return ''
    // ---- imports / top level
    if (removeImport.has(n)) return ''
    if (n.type === 'ImportDeclaration' && n.source.value.startsWith('.')) {
      // a zustand hook import becomes the store
      const used = n.specifiers.filter((s) => !(routeElements.get(s.local.name) && routesFound) && !(mainRender && s.local.name === mainRender.app && project.routes))
      if (!used.length) return ''
      const specs = used.map((s) => {
        const st = project.stores.get(s.local.name)
        return st ? st.name : src(s)
      })
      n = { ...n, specifiers: used }
      return `import ${n.specifiers.length && n.specifiers[0].type === 'ImportDefaultSpecifier' ? specs[0] + (specs.length > 1 ? `, { ${specs.slice(1).join(', ')} }` : '') : `{ ${specs.join(', ')} }`} from ${JSON.stringify(n.source.value)}${n.attributes?.length ? ' ' + source.slice(n.source.end, n.end).trim().replace(/;$/, '') : ''}`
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
      count('forwardRef', false, n.start)
      todos.push(`forwardRef: a parent’s ref gets what this component expose()s, not an element — expose({ focus: () => forwardedRef.focus() }) what it needs (original: ${src(n).split('\n')[0]} …)`)
      if (fn?.params?.[1]) {
        dropParam = fn.params[1]
        refs.add(fn.params[1].name)
      }
      const out = fn && (fn.type === 'FunctionExpression' || fn.type === 'ArrowFunctionExpression') && fn.body.type === 'BlockStatement' ? component(fn, fn.params[1] ? [`let ${nm(fn.params[1].name)}${T ? ': any' : ''}`] : []) : emit(fn)
      return out
    }
    // ---- components and hooks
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
      const parts = n.declarations.map((d) => [d, hookDecl(d)])
      if (parts.every(([, r]) => r === null)) return undefined
      const keep = parts.filter(([, r]) => r === null)
      const made = parts.filter(([, r]) => r !== null).map(([, r]) => r).filter(Boolean)
      return [...made, ...keep.map(([d]) => `${n.kind} ${emit(d)}`)].join('\n  ')
    }
    if (n.type === 'ExpressionStatement' && inComponent && n.expression.type === 'CallExpression') {
      const callee = src(n.expression.callee).replace(/^React\./, '')
      const [fn, deps] = n.expression.arguments
      if (callee === 'useEffect' || callee === 'useLayoutEffect') {
        const once = deps?.type === 'ArrayExpression' && deps.elements.length === 0
        count(callee, true, n.start)
        need((once ? 'mount' : 'effect'))
        return `${api(once ? 'mount' : 'effect')}(${emit(fn)})`
      }
    }
    // ---- calls
    if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && setters.has(n.callee.name) && !shadowed(n.callee.name)) {
      const v = nm(setters.get(n.callee.name))
      const a = n.arguments[0]
      count('setState call', true, n.start)
      if (C()) return `${v}.set(${a ? emit(a) : 'undefined'})`
      if (a?.type === 'ArrowFunctionExpression' && a.expression && a.params.length === 1 && a.params[0].type === 'Identifier') {
        const p = a.params[0].name
        // x = <body with the parameter as x>
        const body = withShadow(new Set(), () => emit(a.body))
        return `(${v} = ${body.replace(new RegExp(`\\b${p}\\b`, 'g'), v)})`
      }
      return `(${v} = ${a ? emit(a) : 'undefined'})`
    }
    if (n.type === 'Identifier' && setters.has(n.name) && !shadowed(n.name) && !(par?.type === 'CallExpression' && par.callee === n) && isRead(n, par)) {
      const v = nm(setters.get(n.name))
      return C() ? `((value) => ${v}.set(value))` : `((value) => (${v} = value))`
    }
    // a hook returns its signal (an accessor), not the value
    if (n.type === 'ReturnStatement' && hookMode && n.argument?.type === 'Identifier' && ['state', 'derived'].includes(scope.get(n.argument.name)?.kind)) return `return ${nm(n.argument.name)}`
    // a project hook: its arguments become accessors
    if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && project.hooks?.has(n.callee.name) && !shadowed(n.callee.name)) {
      count('custom hook call', true, n.start)
      return `${n.callee.name}(${n.arguments.map((a) => (a.type === 'ArrowFunctionExpression' || a.type === 'FunctionExpression' ? emit(a) : `() => ${withParent(n, () => emit(a))}`)).join(', ')})`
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
      const text = generic(n)
      const mine = provides.splice(mark)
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
      return project.routes ? `render(routes, ${mainRender.el})` : `render(${mainRender.app}, ${mainRender.el})`
    }
    // ---- JSX
    if (n.type === 'JSXFragment') return fragment(n)
    if (n.type === 'JSXElement') return element(n)
    if (n.type === 'JSXExpressionContainer' && (par?.type === 'JSXElement' || par?.type === 'JSXFragment')) return container(n)
    return undefined
  }
  function generic(n) {
    let out = ''
    let at = n.start
    parents.push(n)
    for (const c of children(n)) {
      if (c.start < at) continue
      out += source.slice(at, c.start) + emit(c)
      at = c.end
    }
    parents.pop()
    return out + source.slice(at, n.end)
  }

  function isRead(n, par) {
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
  let dropParam = null
  let bodyMark = 0
  function component(fn, first = [], name = fn.id?.name) {
    const prev = [scope, inComponent, bodyOf, hookMode]
    scope = new Map()
    inComponent = true
    bodyOf = fn.body
    hookMode = /^use[A-Z]/.test(name ?? '')
    if (hookMode) {
      count('custom hook', true, fn.start)
      for (const p of fn.params) if (p.type === 'Identifier') scope.set(p.name, { kind: 'accessor' })
    }
    bodyMark = provides.length
    provides.push(...first)
    try {
      return withShadow(new Set(), () => generic(fn))
    } finally {
      ;[scope, inComponent, bodyOf, hookMode] = prev
    }
  }

  // main.jsx: the render call
  let mainRender = null
  for (const st of ast.body) {
    const e = st.type === 'ExpressionStatement' && st.expression
    if (e?.type !== 'CallExpression' || e.callee.type !== 'MemberExpression' || e.callee.property.name !== 'render') continue
    const target = e.callee.object
    const el = target.type === 'CallExpression' && /createRoot$/.test(src(target.callee)) ? target.arguments[0] : /^(ReactDOM\.)?render$/.test(src(e.callee)) ? e.arguments[1] : null
    let jsx = e.arguments[0]
    while (jsx?.type === 'JSXElement' && /StrictMode$/.test(src(jsx.openingElement.name))) jsx = meaningfulKids(jsx)[0]
    if (el && jsx?.type === 'JSXElement') mainRender = { node: st, el: src(el), app: src(jsx.openingElement.name) }
  }
  function meaningfulKids(el) {
    return el.children.filter((k) => !(k.type === 'JSXText' && !k.value.trim()))
  }
  let routesFound = false
  walk(ast, (n) => void (n.type === 'JSXElement' && n.openingElement.name.name === 'Routes' && (routesFound = true)))

  function storeDef(st) {
    count('zustand create', true, st.decl.start)
    const sName = 's'
    const fix = (text) => text.replaceAll(`${st.getName}()`, sName)
    const action = (p) => {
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
    const derived = (p) => {
      count('zustand derived', true, p.start)
      const v = p.value
      return `    ${p.key.name}: (${sName}) => ${fix(source.slice(v.body.start, v.body.end))},`
    }
    return `${st.name} = store({\n  name: ${JSON.stringify(st.name)},\n  state: {\n${st.state.map((p) => `    ${src(p)},`).join('\n')}\n  },\n${st.derived.length ? `  derived: {\n${st.derived.map(derived).join('\n')}\n  },\n` : ''}${st.actions.length ? `  actions: {\n${st.actions.map(action).join('\n')}\n  },\n` : ''}})`
  }

  // ---- JSX helpers
  const meaningful = (kids) => kids.filter((k) => !(k.type === 'JSXText' && !k.value.trim()))
  function fragment(n) {
    count('fragment', true, n.start)
    const par = parents[parents.length - 1]
    const inner = n.children.map((c) => withParent(n, () => emit(c))).join('')
    const atRoot = !par || par.type === 'ReturnStatement' || par.type === 'ArrowFunctionExpression' || par.type === 'ParenthesizedExpression'
    if (atRoot && T)
      return `[\n${meaningful(n.children)
        .map((c) => withParent(n, () => (c.type === 'JSXText' ? JSON.stringify(c.value.trim()) : c.type === 'JSXExpressionContainer' ? (container(c) ?? emit(c.expression)) : emit(c))))
        .join(',\n')},\n]`
    return inner.trim() ? inner.replace(/^\s*\n/, '\n').replace(/\n\s*$/, '\n') : inner
  }
  function withParent(p, f) {
    parents.push(p)
    try {
      return f()
    } finally {
      parents.pop()
    }
  }
  const attrName = (a) => (a.name.type === 'JSXNamespacedName' ? `${a.name.namespace.name}:${a.name.name.name}` : a.name.name)

  function element(n) {
    const open = n.openingElement
    const tagName = open.name.type === 'JSXIdentifier' ? open.name.name : src(open.name)
    // a wrapper's content: its children (through nested wrappers); at a .tsx root several are an array
    const inner = () => {
      const par = parents[parents.length - 1]
      if (par?.type === 'JSXElement' || par?.type === 'JSXFragment' || !T) return n.children.map((c) => withParent(n, () => emit(c))).join('')
      const kids = []
      const flat = (el) => {
        for (const k of meaningfulKids(el)) {
          const name = k.type === 'JSXElement' && src(k.openingElement.name)
          if (name && WRAPPERS.test(name)) count(`<${name}>`, true, k.start), flat(k)
          else if (name && /\.Provider$/.test(name)) providerOf(k), flat(k)
          else kids.push([el, k])
        }
      }
      flat(n)
      const out = kids.map(([el, k]) => withParent(el, () => (k.type === 'JSXExpressionContainer' ? (container(k) ?? emit(k.expression)) : k.type === 'JSXText' ? JSON.stringify(k.value.trim()) : emit(k))))
      return out.length === 1 ? out[0] : `[\n${out.join(',\n')},\n]`
    }
    // wrappers React needs and Qat does not: their children stay
    if (WRAPPERS.test(tagName)) {
      count(`<${tagName}>`, true, n.start)
      return inner()
    }
    // <Ctx.Provider value={…}> → provide(Ctx, …) in the component (an object literal becomes live getters)
    if (/\.Provider$/.test(tagName)) return providerOf(n), inner()
    // <Routes><Route path element={<Page />} /></Routes> → routes.js; here the outlet
    if (tagName === 'Routes') {
      const entries = []
      const visit = (el, prefix) => {
        for (const r of meaningfulKids(el)) {
          if (r.type !== 'JSXElement' || r.openingElement.name.name !== 'Route') continue
          const at = (k) => r.openingElement.attributes.find((a) => a.type === 'JSXAttribute' && a.name.name === k)
          const path = at('index') ? prefix || '/' : at('path')?.value?.value
          const elem = at('element')?.value?.expression
          const page = elem?.type === 'JSXElement' && routeElements.get(elem.openingElement.name.name)
          if (path == null || !page || meaningfulKids(r).length) {
            count('<Route>', false, r.start)
            todos.push(`route ${path ?? '(no path)'}: add it to routes.js by hand (original: ${src(r).replace(/\s+/g, ' ')})`)
            continue
          }
          count('<Route>', true, r.start)
          const full = path === '*' ? '*' : ('/' + [prefix, path].join('/')).replace(/\/+/g, '/').replace(/(.)\/$/, '$1')
          // an optional param is two routes
          if (/:\w+\?$/.test(full)) entries.push([full.replace(/\/:\w+\?$/, '') || '/', page], [full.replace(/\?$/, ''), page])
          else entries.push([full, page])
        }
      }
      visit(n, '')
      routesFound = true
      project.routes = { layout: file, entries }
      count('<Routes>', true, n.start)
      return '<qat-outlet />'
    }
    const st = styled.get(tagName)
    const isLink = (tagName === 'Link' || tagName === 'NavLink') && true
    let tag = st ? st.tag : isLink ? 'a' : tagName
    if (isLink) count(tagName, tagName === 'Link', n.start), tagName === 'NavLink' && todos.push(`${NAVLINK} (original: ${src(open)})`)
    const attrs = {}
    for (const a of open.attributes) if (a.type === 'JSXAttribute') attrs[attrName(a)] = a.value?.type === 'Literal' ? a.value.value : a.value ? '{}' : true
    const out = []
    const extraClass = []
    const styleVars = []
    // value/checked + onChange → bind:
    const bound = new Set()
    for (const a of open.attributes) {
      if (a.type !== 'JSXAttribute' || attrName(a) !== 'onChange' || a.value?.type !== 'JSXExpressionContainer') continue
      const fn = a.value.expression
      if (fn.type !== 'ArrowFunctionExpression' || !fn.expression || fn.body.type !== 'CallExpression') continue
      const set = fn.body.callee.name
      const v = setters.get(set)
      const arg = fn.body.arguments[0] ? src(fn.body.arguments[0]) : ''
      const which = /\.target\.checked$/.test(arg) ? 'checked' : /\.target\.value$/.test(arg) ? 'value' : null
      const valAttr = which && open.attributes.find((b) => b.type === 'JSXAttribute' && attrName(b) === which)
      if (v && valAttr && src(valAttr.value) === `{${v}}`) bound.add(a).add(valAttr), out.push(`bind:${which}={${v}}`), count('value + onChange', true, a.start)
    }
    for (const a of open.attributes) {
      if (bound.has(a)) continue
      if (a.type === 'JSXSpreadAttribute') {
        out.push(withParent(open, () => emit(a)))
        continue
      }
      let name = attrName(a)
      const value = a.value ? withParent(a, () => emit(a.value)) : null
      if (st) {
        // a prop only the styles read is not an attribute
        const reads = st.interps.some((i) => i.ok && propsUsed(i.fn)?.has(name))
        if (reads && !HTML_ATTRS.has(name)) continue
      }
      if (name === 'className') name = 'class'
      else if (name === 'htmlFor') name = 'for'
      else if (name === 'to' && isLink) name = 'href'
      else if (name === 'key' && keyed.has(n)) continue
      else if (name === 'dangerouslySetInnerHTML') {
        count('dangerouslySetInnerHTML', true, a.start)
        out.push(`innerHTML={${src(a.value.expression)}.__html}`)
        continue
      } else if (/^on[A-Z]/.test(name)) {
        const ev = name === 'onChange' && DOM_EVENTS_ON_CHANGE_INPUT(tag, attrs) ? 'input' : name === 'onDoubleClick' ? 'dblclick' : name.slice(2).toLowerCase()
        // (on an element: an event; on a component: a callback prop, kept)
        count('onEvent', true, a.start)
        name = /^[a-z]/.test(tag) || st ? `on:${ev}` : name
      }
      if (a.name.name === 'className' || a.name.name === 'htmlFor') count(a.name.name, true, a.start)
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
        const value = (prop) => {
          const a = open.attributes.find((x) => x.type === 'JSXAttribute' && attrName(x) === prop)
          return !a ? 'undefined' : !a.value ? 'true' : a.value.type === 'Literal' ? JSON.stringify(a.value.value) : withParent(a, () => emit(a.value.expression))
        }
        if (p.type === 'Identifier') expr = expr.replace(new RegExp(`\\b${p.name}\\.(\\w+)`, 'g'), (_, k) => `(${value(k)})`)
        else for (const k of propsUsed(i.fn)) expr = expr.replace(new RegExp(`\\b${k}\\b`, 'g'), `(${value(k)})`)
        styleVars.push(`'${i.var}': ${expr}`)
      }
      const cls = [st.cls, ...extraClass.filter(Boolean)].join(' ')
      out.unshift(`class="${cls}"`)
      // (a JSX attribute name cannot start with --: custom properties go in the style object, one binding each)
      if (styleVars.length) out.push(`style={{ ${styleVars.join(', ')} }}`)
    }
    const opening = `<${tag}${out.length ? ' ' + out.join(' ') : ''}${n.closingElement ? '>' : ' />'}`
    if (!n.closingElement) return opening
    const kids = n.children.map((c) => withParent(n, () => emit(c))).join('')
    return `${opening}${kids}</${tag}>`
  }

  /** <Ctx.Provider value={…}> → provide(Ctx, …) in the component (an object literal becomes live getters) */
  function providerOf(n) {
    const open = n.openingElement
    const ctx = src(open.name).replace(/\.Provider$/, '')
    const v = open.attributes.find((a) => a.type === 'JSXAttribute' && a.name.name === 'value')?.value?.expression
    count('Context.Provider', true, n.start)
    need('provide')
    const value = v?.type === 'ObjectExpression' ? `{ ${v.properties.map((p) => (p.type === 'Property' ? `get ${src(p.key)}() { return ${withParent(v, () => emit(p.value))} }` : emit(p))).join(', ')} }` : v ? emit(v) : 'undefined'
    provides.push(`provide(${ctx}, ${value})`)
  }

  const keyed = new Set()
  function container(n) {
    const e = n.expression
    if (e.type === 'JSXEmptyExpression') return undefined
    const jsxish = (x) => x && (x.type === 'JSXElement' || x.type === 'JSXFragment' || (x.type === 'Literal' && x.value === null))
    const body = (x) => (x.type === 'Literal' ? '' : emit(x))
    // {a && <B/>}
    if (e.type === 'LogicalExpression' && e.operator === '&&' && jsxish(e.right)) {
      count('cond && <jsx>', true, n.start)
      if (T) return qatImports.add('If'), `<If when={${emit(e.left)}}>${body(e.right)}</If>`
      return `{if (${emit(e.left)})}${body(e.right)}{/if}`
    }
    // {c ? <A/> : <B/>}
    if (e.type === 'ConditionalExpression' && jsxish(e.consequent) && jsxish(e.alternate)) {
      count('cond ? <jsx> : <jsx>', true, n.start)
      if (T) return qatImports.add('If'), `<If when={${emit(e.test)}}${e.alternate.type === 'Literal' ? '' : ` fallback={${body(e.alternate)}}`}>${body(e.consequent)}</If>`
      return `{if (${emit(e.test)})}${body(e.consequent)}${e.alternate.type === 'Literal' ? '' : `{else}${body(e.alternate)}`}{/if}`
    }
    // {list.map((x, i) => <li key={…}>…</li>)}
    if (e.type === 'CallExpression' && e.callee.type === 'MemberExpression' && e.callee.property.name === 'map' && e.arguments[0]?.type === 'ArrowFunctionExpression') {
      const fn = e.arguments[0]
      const stmts = fn.expression ? [] : fn.body.body
      const last = stmts[stmts.length - 1]
      // consts before the return are inlined into the row (each read once per use)
      const lets = stmts.slice(0, -1)
      const inlinable = lets.every((x) => x.type === 'VariableDeclaration' && x.kind === 'const' && x.declarations.length === 1 && x.declarations[0].id.type === 'Identifier')
      const ret = fn.expression ? fn.body : last?.type === 'ReturnStatement' && inlinable ? last.argument : null
      if (ret?.type === 'JSXElement' && fn.params[0]?.type === 'Identifier') {
        count('.map(… key)', true, n.start)
        const item = fn.params[0].name
        const index = fn.params[1]?.name
        const keyAttr = ret.openingElement.attributes.find((a) => a.type === 'JSXAttribute' && a.name.name === 'key')
        const list = emit(e.callee.object)
        const fragmentRow = /^(React\.)?Fragment$/.test(src(ret.openingElement.name))
        const rowOf = () => {
          const aliases = lets.map((x) => x.declarations[0])
          for (const d of aliases) scope.set(d.id.name, { kind: 'alias', expr: `(${emit(d.init)})`, raw: true })
          try {
            if (!fragmentRow) return emit(ret)
            const kids = meaningfulKids(ret)
            if (T) return `[${kids.map((k) => withParent(ret, () => emit(k))).join(', ')}]`
            // (.qx: a row of several elements is not keyed)
            return kids.map((k) => withParent(ret, () => emit(k))).join('')
          } finally {
            for (const d of aliases) scope.delete(d.id.name)
          }
        }
        if (T) {
          qatImports.add('For')
          if (keyAttr) keyed.add(ret)
          // a keyed row is an accessor: reads of the item become item()
          const saved = [scope.get(item), index && scope.get(index)]
          scope.set(item, { kind: keyAttr ? 'state' : 'plain' })
          if (index) scope.set(index, { kind: 'state' })
          const row = rowOf()
          saved[0] ? scope.set(item, saved[0]) : scope.delete(item)
          if (index) saved[1] ? scope.set(index, saved[1]) : scope.delete(index)
          const key = keyAttr ? ` key={(${item}) => ${source.slice(keyAttr.value.expression.start, keyAttr.value.expression.end)}}` : ''
          return `<For each={${list}}${key}>{(${item}${index ? ', ' + index : ''}) => ${row}}</For>`
        }
        const row = withShadow(new Set(), () => rowOf())
        return index ? `{for (const [${index}, ${item}] of entries(${list}))}${row}{/for}` : `{for (const ${item} of ${list})}${row}{/for}`
      }
      count('.map(…)', false, n.start)
      todos.push(`line ${lineOf(n.start)}: a .map() whose callback is not a single keyed element: write it as ${T ? '<For>' : '{for}'}`)
      return undefined
    }
    return undefined
  }

  // ---------------------------------------------------------------- run
  let code = emit(ast)
  const isJSX = hasJSX(source, lang)
  if (!usesReact && !styled.size && !constructs.length) return null
  // imports
  const head = []
  const qxFree = new Set(['state', 'derived', 'effect', 'mount', 'inject', 'provide', 'load', 'watch', 'unmount'])
  const fromQat = [...new Set([...(T ? [...qatImports] : [...qatImports].filter((x) => !qxFree.has(x) && x !== 'If' && x !== 'For')), ...runtimeImports])]
  if (fromQat.length) head.push(`import { ${fromQat.sort().join(', ')} } from 'qat'`)
  if (routerImports.size) head.push(`import { ${[...routerImports].sort().join(', ')} } from '@qat/router'`)
  head.push(...new Set(extraImports))
  let css = null
  if (styled.size) {
    css = [...styled.values()].map((s) => `.${s.cls} {\n  ${s.css.replace(/\n {2}/g, '\n  ')}\n}`).join('\n\n')
    if (T) head.push(`import './${basename(file).replace(/\.\w+$/, '')}.css' with { scope: 'component' }`)
  }
  // lines emptied by removed imports and declarations go; at most one blank line in a row
  code = code.replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim()
  const notes = [...fileTodos, ...todos].map((t) => `// TODO:qat ${t}`)
  const styledNotes = [...styled.values()].filter((s) => s.interps.some((i) => !i.ok)).map((s) => `// TODO:qat original styled template:\n// ${s.original.replace(/\n/g, '\n// ')}`)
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
  const jsxLeft = (styled.size && !T) || hasJSX(code, lang)
  const ext = jsxLeft ? (T ? '.tsx' : '.qx') : extname(file).replace('x', '')
  return { code, css: T ? css : null, ext, constructs, todos }
}

// ---------------------------------------------------------------- the project

/** does `code` contain JSX? (parsed: a generic `<T>` is not JSX) */
function hasJSX(code, lang) {
  let found = false
  try {
    walk(parseSync('x.' + (lang === 'tsx' ? 'tsx' : 'jsx'), code.replace(/^<style>[\s\S]*?<\/style>\s*$/m, ''), { lang }).program, (n) => {
      if (found) return false
      if (n.type === 'JSXElement' || n.type === 'JSXFragment') found = true
    })
  } catch {}
  return found
}

/** tests stay as they are (they use the React testing tools); migrate reports them */
const isTest = (f) => /\.(test|spec)\.[jt]sx?$|(^|[\\/])(setupTests\.[jt]s|__tests__[\\/])/.test(f)

/**
 * What is still React in a converted file — counted against coverage, so constructs migrate does
 * not know (react-redux hooks, class components, React types…) are not silently left out.
 */
const REACT_PKG = /^(react|react-dom|react-dom\/client|react-redux|react-router|react-router-dom|@reduxjs\/toolkit\/query\/react|@tanstack\/react-query|react-query|styled-components|@emotion\/(react|styled)|react-hook-form|react-helmet(-async)?|@testing-library\/react)$|^react-/
const QAT_NAMES = new Set(['state', 'derived', 'effect', 'mount', 'unmount', 'inject', 'provide', 'load', 'watch', 'If', 'For', 'Switch', 'Case', 'Default', 'Try', 'Show', 'navigate', 'params', 'query', 'store', 'render', 'signal', 'computed', 'onMount', 'onCleanup', 'createLoad'])
export function residual(code, ext, hooks = new Set()) {
  const out = []
  let program
  try {
    const text = ext === '.qx' ? qx2tsxSync(code) : code
    program = parseSync('x' + (ext === '.qx' ? '.tsx' : ext.replace(/^\.js$/, '.jsx')), text, { lang: ext === '.ts' ? 'ts' : ext === '.js' ? 'jsx' : 'tsx' }).program
  } catch {
    return out
  }
  const declared = new Set()
  walk(program, (n, par) => {
    if (n.type === 'ImportSpecifier' || n.type === 'ImportDefaultSpecifier' || n.type === 'ImportNamespaceSpecifier') declared.add(n.local.name)
    if ((n.type === 'FunctionDeclaration' || n.type === 'ClassDeclaration' || n.type === 'FunctionExpression') && n.id) declared.add(n.id.name)
    if (n.type === 'VariableDeclarator') walk(n.id, (x) => void (x.type === 'Identifier' && declared.add(x.name)))
    if (n.type === 'TSTypeAliasDeclaration' || n.type === 'TSInterfaceDeclaration' || n.type === 'TSEnumDeclaration') declared.add(n.id.name)
    void par
  })
  const add = (kind) => out.push({ kind, auto: false, line: 0, residual: true })
  walk(program, (n, par) => {
    if (n.type === 'ImportDeclaration' && REACT_PKG.test(n.source.value)) add(`import from ${n.source.value}`)
    if (n.type === 'TSQualifiedName' && n.left.name === 'React') add(`React.${n.right.name} type`)
    if (n.type === 'MemberExpression' && n.object.name === 'React' && !n.computed) add(`React.${n.property.name}`)
    if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && /^use[A-Z]/.test(n.callee.name) && !hooks.has(n.callee.name) && !declared.has(n.callee.name)) add(`hook ${n.callee.name}`)
    if (n.type === 'ClassDeclaration' && n.superClass && /Component$/.test(n.superClass.type === 'MemberExpression' ? n.superClass.property.name : n.superClass.name ?? '')) add('class component')
    if (n.type === 'JSXOpeningElement' && n.name.type === 'JSXIdentifier') {
      const tag = n.name.name
      if (/^[a-z]/.test(tag))
        for (const a of n.attributes) {
          const name = a.type === 'JSXAttribute' && a.name.type === 'JSXIdentifier' ? a.name.name : null
          if (name === 'className' || name === 'htmlFor' || (name && /^on[A-Z]/.test(name))) add(`JSX ${/^on[A-Z]/.test(name) ? 'onEvent' : name} on an element`)
        }
      else if (!declared.has(tag) && !QAT_NAMES.has(tag)) add(`<${tag}> (React component, undefined after migrate)`)
    }
    if (n.type === 'JSXExpressionContainer' && n.expression.type === 'CallExpression' && n.expression.callee.type === 'MemberExpression' && n.expression.callee.property.name === 'map') add('JSX .map()')
    void par
  })
  return out
}
const qx2tsxSync = (code) => qx2tsx(code, { filename: 'x.qx' }).code

const SOURCE = /\.(jsx|tsx|js|ts)$/
function sources(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name.startsWith('.')) continue
    const p = join(dir, name)
    if (statSync(p).isDirectory()) sources(p, out)
    else if (SOURCE.test(name) && !name.endsWith('.d.ts')) out.push(p)
  }
  return out
}

/** migrate a project in place; returns the report */
export function migrateProject(dir, { to = 'tsx', write = true } = {}) {
  dir = resolve(dir)
  const root = existsSync(join(dir, 'src')) ? join(dir, 'src') : dir
  const found = sources(root)
  const tests = found.filter(isTest)
  const files = found.filter((f) => !isTest(f))
  const project = { stores: new Map(), contexts: new Map(), hooks: new Set() }
  // the project's own hooks (functions named use…)
  for (const f of files) {
    const text = readFileSync(f, 'utf8')
    for (const m of text.matchAll(/(?:export\s+)?(?:function\s+(use[A-Z]\w*)|const\s+(use[A-Z]\w*)\s*=\s*(?:\([^)]*\)|\w+)\s*=>)/g)) if (!/\bcreate\(/.test(text.slice(m.index, m.index + 200))) project.hooks.add(m[1] ?? m[2])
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
  const results = []
  for (const f of files) {
    let r
    try {
      r = convert(readFileSync(f, 'utf8'), { file: f, to, project: { ...project, stores: new Map([...project.stores].map(([k, v]) => [k, { ...v, spec: v.spec }])) } })
    } catch (e) {
      results.push({ file: f, error: String(e.message ?? e), constructs: [], todos: [] })
      continue
    }
    const out = r ? f.replace(/\.\w+$/, r.ext) : f
    renamed.set(f, out)
    const res = r ?? { code: readFileSync(f, 'utf8'), constructs: [], todos: [] }
    // what is still React, counted against coverage
    res.constructs = [...res.constructs, ...residual(res.code, extname(out), project.hooks)]
    results.push({ file: f, out, ...res })
  }
  // relative imports: the new file names, with extensions (the browser needs them)
  const resolveSpec = (from, spec) => {
    const base = resolve(dirname(from), spec)
    const hit = [base, ...['.jsx', '.tsx', '.js', '.ts'].map((e) => base + e), ...['.jsx', '.tsx', '.js', '.ts'].map((e) => join(base, 'index' + e))].find((p) => renamed.has(p) || (existsSync(p) && statSync(p).isFile()))
    return hit ? renamed.get(hit) ?? hit : null
  }
  for (const r of results) {
    if (!r.code) continue
    r.code = r.code.replace(/(\bfrom\s*|\bimport\s*\(\s*|\bimport\s*)(['"])(\.{1,2}\/[^'"]+)\2/g, (m, pre, q, spec) => {
      if (/\.css$/.test(spec)) return m
      const target = resolveSpec(r.file, spec)
      if (!target) return m
      let rel = relative(dirname(r.out ?? r.file), target)
      if (!rel.startsWith('.')) rel = './' + rel
      return `${pre}${q}${rel}${q}`
    })
    // a store import names the store, from the store file
    for (const st of project.stores.values()) r.code = r.code.replace(new RegExp(`import \\{ ${st.name} \\} from ${JSON.stringify(st.spec).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\n?`, 'g'), '')
  }
  // an output the compiler rejects is not converted: each error counts against coverage
  for (const r of results) {
    if (!r.code || !r.out || !/\.(tsx|qx)$/.test(r.out)) continue
    let ds = []
    try {
      ds = compile(r.code, { filename: r.out, readFile: (p) => (results.find((x) => x.out === p)?.css ?? readFileSync(p, 'utf8')) }).diagnostics.filter((d) => d.severity === 'error')
    } catch {}
    r.constructs.push(...ds.map((d) => ({ kind: `compile error ${d.code}`, auto: false, line: d.line, residual: true })))
    r.errors = ds.map((d) => `${d.line}:${d.col} ${d.code} ${d.message}`)
  }
  // <Routes> found: routes.js, with the component that had it as the root layout
  let routesFile = null
  if (project.routes) {
    const at = (f) => {
      let rel = relative(root, f)
      return rel.startsWith('.') ? rel : './' + rel
    }
    const layout = renamed.get(project.routes.layout) ?? project.routes.layout
    const pages = project.routes.entries.map(([path, spec]) => [path, at(resolveSpec(project.routes.layout, spec) ?? resolve(dirname(project.routes.layout), spec))])
    const code = `// Written by qat migrate from <Routes> in ${relative(root, project.routes.layout)}: that component is the layout\n// (its <qat-outlet /> shows the page); each page is a split point.\nimport { layout, page, router } from '@qat/router'\n\nexport default router({\n  '/': layout(${JSON.stringify(at(layout))}, {\n${pages.map(([p, f]) => `    ${JSON.stringify(p)}: page(${JSON.stringify(f)}),`).join('\n')}\n  }),\n})\n`
    routesFile = join(root, 'routes.js')
    results.push({ file: routesFile, out: routesFile, code, constructs: [], todos: [], generated: true })
    for (const r of results) if (r.code && /render\(routes, /.test(r.code) && !/import routes from/.test(r.code)) r.code = r.code.replace(/^(import .*\n)*/, (m) => m + `import routes from ${JSON.stringify(at(routesFile).replace(/^\.\/(.*)$/, (x, y) => './' + relative(dirname(r.out), join(root, y))))}\n`)
  }
  // index.html: the entry's new name
  const html = join(dir, 'index.html')
  const page = existsSync(html) ? readFileSync(html, 'utf8') : null
  const newPage = page?.replace(/(<script\b[^>]*\bsrc=["'])([^"']+)(["'])/g, (m, a, src, b) => {
    const f = join(dir, src.replace(/^\//, ''))
    return renamed.has(f) ? a + '/' + relative(dir, renamed.get(f)) + b : m
  })
  if (write)
    for (const r of results) {
      if (!r.code || r.error) continue
      writeFileSync(r.out, r.code)
      if (r.out !== r.file && !r.generated) rmSync(r.file)
      if (r.css) writeFileSync(r.out.replace(/\.\w+$/, '.css'), r.css + '\n')
    }
  if (write && newPage && newPage !== page) writeFileSync(html, newPage)
  const all = results.flatMap((r) => r.constructs)
  const auto = all.filter((c) => c.auto).length
  const unresolved = {}
  for (const c of all) if (!c.auto) unresolved[c.kind] = (unresolved[c.kind] ?? 0) + 1
  return {
    to,
    tests: tests.map((f) => relative(dir, f)),
    unresolved: Object.entries(unresolved).sort((a, b) => b[1] - a[1]),
    files: results.map((r) => ({ file: relative(dir, r.file), out: r.out && relative(dir, r.out), constructs: r.constructs.length, auto: r.constructs.filter((c) => c.auto).length, todos: r.todos, errors: r.errors ?? [], error: r.error, code: r.code })),
    constructs: all.length,
    auto,
    coverage: all.length ? auto / all.length : 1,
  }
}

// ---------------------------------------------------------------- --audit

/** what each dependency becomes (the §11 dictionary, then the package's own metadata) */
const REPLACED = {
  react: 'qat',
  'react-dom': 'qat (render)',
  'react-router': '@qat/router',
  'react-router-dom': '@qat/router',
  '@tanstack/react-query': '@qat/load',
  'react-query': '@qat/load',
  swr: '@qat/load',
  zustand: '@qat/store',
  redux: '@qat/store',
  'react-redux': '@qat/store',
  '@reduxjs/toolkit': '@qat/store',
  jotai: 'signals (state / signal)',
  recoil: 'signals (state / signal)',
  'styled-components': '<style> in .qx (class and style:--var bindings)',
  '@emotion/styled': '<style> in .qx (class and style:--var bindings)',
  '@emotion/react': '<style> in .qx',
  'react-hook-form': '@qat/form',
  formik: '@qat/form',
  'react-helmet': '@qat/head',
  'react-helmet-async': '@qat/head',
  classnames: 'class:name={…} bindings',
  clsx: 'class:name={…} bindings (or keep: it works as is)',
  'react-transition-group': 'transition: directives',
  'framer-motion': 'transition: directives (simple cases); keep via bridge-react for the rest',
  'prop-types': 'TypeScript prop types (removed)',
  '@vitejs/plugin-react': 'nothing (qat compiles JSX)',
  vite: 'qat dev / qat compress',
  'react-scripts': 'qat dev / qat compress',
}
const NONE = { next: 'a React framework (routing, SSR, server components): the app moves, not the package', gatsby: 'a React framework', remix: 'a React framework', '@remix-run/react': 'a React framework', 'react-native': 'native rendering', expo: 'native rendering', '@react-three/fiber': 'a React renderer (keep the scene in a bridge-react island)' }

export function audit(dir) {
  dir = resolve(dir)
  const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  const rows = []
  for (const [name, range] of Object.entries({ ...pkg.dependencies, ...pkg.devDependencies })) {
    let verdict
    let detail
    if (REPLACED[name]) (verdict = 'replaced by'), (detail = REPLACED[name])
    else if (NONE[name]) (verdict = 'no equivalent'), (detail = NONE[name])
    else {
      // the package's own metadata, when installed: does it need React?
      let meta = null
      for (let d = dir; ; d = dirname(d)) {
        const f = join(d, 'node_modules', name, 'package.json')
        if (existsSync(f)) {
          meta = JSON.parse(readFileSync(f, 'utf8'))
          break
        }
        if (dirname(d) === d) break
      }
      const needsReact = meta ? 'react' in { ...meta.peerDependencies, ...meta.dependencies } : /^(@mui\/|@chakra-ui\/|@radix-ui\/|@headlessui\/react|antd$|react-|recharts$|@react-)/.test(name) || name.endsWith('-react')
      if (needsReact) (verdict = 'keep via bridge-react'), (detail = 'React components: mount them in a bridge-react island (its own React copy)')
      else (verdict = 'works as is'), (detail = 'framework-independent')
    }
    rows.push({ name, range, verdict, detail })
  }
  return rows
}

/** `qat migrate <dir> [--to tsx|qx] [--audit] [--json] [--dry]`: the CLI */
export async function migrate(dir, { to = 'tsx', audit: onlyAudit = false, json = false, dry = false, log = console.log } = {}) {
  if (onlyAudit) {
    const rows = audit(dir)
    if (json) log(JSON.stringify(rows, null, 2))
    else {
      const w = Math.max(...rows.map((r) => r.name.length))
      for (const r of rows) log(`${r.name.padEnd(w)}  ${r.verdict.padEnd(21)}  ${r.detail}`)
    }
    return 0
  }
  const report = migrateProject(dir, { to, write: !dry })
  if (json) log(JSON.stringify({ ...report, files: report.files.map(({ code, ...f }) => (void code, f)) }, null, 2))
  else {
    for (const f of report.files) if (f.constructs || f.error) log(`${f.file} → ${f.out ?? f.file}: ${f.error ? 'error: ' + f.error : `${f.auto}/${f.constructs} automatic${f.todos.length ? `, ${f.todos.length} TODO:qat` : ''}`}`)
    log(`${report.auto} of ${report.constructs} React constructs converted automatically (${Math.round(report.coverage * 100)}%), target ${to}${dry ? ' (dry run: nothing written)' : ''}`)
    if (report.tests.length) log(`${report.tests.length} test files left as they are (React testing tools): ${report.tests.slice(0, 3).join(', ')}${report.tests.length > 3 ? ', …' : ''}`)
    if (report.unresolved.length) log('left by hand, by kind:\n' + report.unresolved.slice(0, 10).map(([k, n]) => `  ${String(n).padStart(4)}  ${k}`).join('\n'))
  }
  return report.files.some((f) => f.error) ? 1 : 0
}
