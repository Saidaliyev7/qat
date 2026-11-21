// `qatjs migrate`, before anything else (D346): a React class component written as the function
// component it is — its state as `useState`s, `componentDidMount`/`componentWillUnmount` as one
// `useEffect(…, [])`, its methods as functions, `this.props.x` as a prop — and `X.defaultProps`
// written into the props pattern. The converter then meets React it already knows. A class this
// cannot say exactly (componentDidUpdate, a context type, `this` passed on, setState with a
// callback) is left as it was: said by the converter, as before.
import { parseSync } from 'oxc-parser'

/** @typedef {{ start: number, end: number, text: string }} Edit */

function kids(/** @type {any} */ n) {
  const out = []
  for (const k in n) {
    if (k === 'type' || k === 'start' || k === 'end') continue
    const v = n[k]
    if (Array.isArray(v)) for (const x of v) x && typeof x === 'object' && typeof x.type === 'string' && out.push(x)
    else if (v && typeof v === 'object' && typeof v.type === 'string') out.push(v)
  }
  return out
}
function walk(/** @type {any} */ n, /** @type {(n: any, parent: any) => void | false} */ fn, /** @type {any} */ parent = null) {
  if (fn(n, parent) === false) return
  for (const c of kids(n)) walk(c, fn, n)
}
const apply = (/** @type {string} */ text, /** @type {Edit[]} */ edits, base = 0) =>
  [...edits].sort((a, b) => b.start - a.start || b.end - a.end).reduce((t, e) => t.slice(0, e.start - base) + e.text + t.slice(e.end - base), text)
const cap = (/** @type {string} */ s) => s[0].toUpperCase() + s.slice(1)
const isThis = (/** @type {any} */ n, /** @type {string} */ prop) => n?.type === 'MemberExpression' && !n.computed && n.object.type === 'ThisExpression' && n.property.name === prop
const keyOf = (/** @type {any} */ p) => (p.type === 'Property' && !p.computed && !p.shorthand === !p.shorthand && (p.key.type === 'Identifier' ? p.key.name : null)) || null

/**
 * @param {string} source @param {'tsx' | 'jsx'} lang @param {string} file
 * @returns {{ code: string, classes: number, defaults: number }}
 */
export function classesToFunctions(source, lang, file) {
  if (!/\bextends\s+(React\.)?(Pure)?Component\b|\.defaultProps\s*=/.test(source)) return { code: source, classes: 0, defaults: 0 }
  let ast
  try {
    ast = /** @type {any} */ (parseSync(file.replace(/\.(js|ts)$/, lang === 'tsx' ? '.tsx' : '.jsx'), source, { lang }).program)
  } catch {
    return { code: source, classes: 0, defaults: 0 }
  }
  const src = (/** @type {any} */ n) => source.slice(n.start, n.end)
  /** @type {Edit[]} */ const edits = []
  /** the hooks the written functions use */ const hooks = new Set()
  let classes = 0
  for (const st of ast.body) {
    const decl = st.type === 'ExportDefaultDeclaration' || st.type === 'ExportNamedDeclaration' ? st.declaration : st
    if (decl?.type !== 'ClassDeclaration' || !decl.id || !/^(React\.)?(Pure)?Component$/.test(decl.superClass ? src(decl.superClass) : '')) continue
    const out = oneClass(decl, source, lang === 'tsx', hooks)
    if (!out) continue
    edits.push({ start: decl.start, end: decl.end, text: out })
    classes++
  }
  let code = apply(source, edits)
  if (classes) {
    const have = new Set([...code.matchAll(/import\s*(?:\w+\s*,\s*)?\{([^}]*)\}\s*from\s*['"]react['"]/g)].flatMap((m) => m[1].split(',').map((s) => s.trim().split(/\s+as\s+/).pop())))
    const need = [...hooks].filter((h) => !have.has(h))
    if (need.length) code = `import { ${need.join(', ')} } from 'react'\n` + code
  }
  const d = defaultProps(code, lang, file)
  return { code: d.code, classes, defaults: d.count }
}

/** one class as a function component's text, or null when it cannot be said exactly */
function oneClass(/** @type {any} */ cls, /** @type {string} */ source, /** @type {boolean} */ ts, /** @type {Set<string>} */ hooks) {
  const src = (/** @type {any} */ n) => source.slice(n.start, n.end)
  /** @type {Map<string, string>} state key → its initial value's text */ const state = new Map()
  /** @type {Map<string, string>} */ const refs = new Map() // createRef fields → useRef(null)
  /** @type {Map<string, string>} */ const vars = new Map() // other instance fields → useRef(init), read as .current
  /** @type {{ name: string, fn: any, isAsync: boolean }[]} */ const methods = []
  /** @type {string[]} */ const statics = []
  let render = null
  let mount = null
  let unmount = null
  const stateInit = (/** @type {any} */ obj) => {
    if (obj?.type !== 'ObjectExpression') return false
    for (const p of obj.properties) {
      const k = keyOf(p)
      if (!k) return false
      state.set(k, src(p.value))
    }
    return true
  }
  const isCreateRef = (/** @type {any} */ e) => e?.type === 'CallExpression' && /^(React\.)?createRef$/.test(src(e.callee))
  for (const m of cls.body.body) {
    const name = m.key?.type === 'Identifier' && !m.computed ? m.key.name : null
    if (!name) return null
    if (m.type === 'PropertyDefinition') {
      if (m.static) {
        if (name === 'propTypes' || name === 'displayName') continue
        if (name === 'defaultProps' && m.value) {
          statics.push(`${cls.id.name}.defaultProps = ${src(m.value)}`)
          continue
        }
        return null
      }
      if (name === 'state') {
        if (!stateInit(m.value)) return null
      } else if (m.value && /Function/.test(m.value.type)) methods.push({ name, fn: m.value, isAsync: !!m.value.async })
      else if (isCreateRef(m.value)) refs.set(name, 'null')
      else vars.set(name, m.value ? src(m.value) : 'undefined')
      continue
    }
    if (m.type !== 'MethodDefinition' || m.kind === 'get' || m.kind === 'set' || m.static) return null
    if (name === 'constructor') {
      for (const s of m.value.body.body) {
        const e = s.type === 'ExpressionStatement' ? s.expression : null
        if (e?.type === 'CallExpression' && e.callee.type === 'Super') continue
        if (e?.type === 'AssignmentExpression' && e.operator === '=' && isThis(e.left, 'state') && stateInit(e.right)) continue
        // this.x = this.x.bind(this): nothing to bind
        if (e?.type === 'AssignmentExpression' && e.left.type === 'MemberExpression' && e.left.object.type === 'ThisExpression' && /^this\.\w+\.bind\(this\)$/.test(src(e.right))) continue
        if (e?.type === 'AssignmentExpression' && e.left.type === 'MemberExpression' && e.left.object.type === 'ThisExpression' && !e.left.computed) {
          if (isCreateRef(e.right)) refs.set(e.left.property.name, 'null')
          else if (/^(Literal|ArrayExpression|ObjectExpression|Identifier|UnaryExpression)$/.test(e.right.type)) vars.set(e.left.property.name, src(e.right))
          else return null
          continue
        }
        return null
      }
    } else if (name === 'render') render = m.value
    else if (name === 'componentDidMount') mount = m.value
    else if (name === 'componentWillUnmount') unmount = m.value
    else if (name === 'shouldComponentUpdate') continue
    else if (/^(component|getSnapshot|getDerived|UNSAFE_)/.test(name)) return null
    else methods.push({ name, fn: m.value, isAsync: !!m.value.async })
  }
  if (!render || render.params.length) return null
  const methodNames = new Set(methods.map((m) => m.name))
  // the props: every `this.props.x` and `const { x } = this.props` as one pattern — unless
  // `this.props` goes somewhere whole, then the function takes `props`
  const propNames = new Set()
  let whole = false
  /** @type {any[]} */ const fns = [render, mount, unmount, ...methods.map((m) => m.fn)].filter(Boolean)
  for (const fn of fns)
    walk(fn.body, (n, par) => {
      if (!isThis(n, 'props')) return
      if (par?.type === 'MemberExpression' && par.object === n && !par.computed) propNames.add(par.property.name)
      else if (par?.type === 'VariableDeclarator' && par.init === n && par.id.type === 'ObjectPattern' && par.id.properties.every((/** @type {any} */ p) => p.type === 'Property' && !p.computed && p.key.type === 'Identifier' && p.value.type === 'Identifier' && p.value.name === p.key.name))
        par.id.properties.forEach((/** @type {any} */ p) => propNames.add(p.key.name))
      else whole = true
    })
  const taken = new Set([...state.keys(), ...refs.keys(), ...vars.keys(), ...methodNames])
  if (!whole && [...propNames].some((p) => taken.has(p))) whole = true
  /** rewrite one function's body; null: something in it cannot be said */
  const body = (/** @type {any} */ fn) => {
    /** @type {Edit[]} */ const edits = []
    let ok = true
    // (a parameter or a local of a state's or a prop's name would hide it)
    const locals = new Set()
    walk(fn, (n) => {
      if (n.type === 'Identifier' && /Function|VariableDeclarator|CatchClause/.test('')) return
      if (/Function/.test(n.type)) for (const p of n.params ?? []) walk(p, (x) => void (x.type === 'Identifier' && locals.add(x.name)))
      if (n.type === 'VariableDeclarator' && !(isThis(n.init, 'state') || isThis(n.init, 'props'))) walk(n.id, (x) => void (x.type === 'Identifier' && locals.add(x.name)))
    })
    if ([...locals].some((l) => state.has(l) || (!whole && propNames.has(l)) || refs.has(l) || vars.has(l) || methodNames.has(l))) return null
    walk(fn.body, (n, par) => {
      if (!ok) return false
      // a declaration that only takes state or props apart: gone (the names are there already)
      if (n.type === 'VariableDeclaration' && n.declarations.length === 1) {
        const d = n.declarations[0]
        const plain = d.id.type === 'ObjectPattern' && d.id.properties.every((/** @type {any} */ p) => p.type === 'Property' && !p.computed && p.key.type === 'Identifier' && p.value.type === 'Identifier' && p.value.name === p.key.name)
        if (isThis(d.init, 'state')) {
          if (!plain || !d.id.properties.every((/** @type {any} */ p) => state.has(p.key.name))) return void (ok = false)
          edits.push({ start: n.start, end: n.end, text: '' })
          return false
        }
        if (isThis(d.init, 'props') && plain && !whole) {
          edits.push({ start: n.start, end: n.end, text: '' })
          return false
        }
      }
      if (n.type === 'CallExpression' && isThis(n.callee, 'setState')) {
        const [a, cb] = n.arguments
        if (cb || !a) return void (ok = false)
        /** @type {string[]} */ const sets = []
        if (a.type === 'ObjectExpression') {
          for (const p of a.properties) {
            const k = keyOf(p)
            if (!k || !state.has(k)) return void (ok = false)
            sets.push(`set${cap(k)}(${inner(p.value)})`)
          }
        } else if (a.type === 'ArrowFunctionExpression' && a.params.length >= 1 && a.params[0].type === 'Identifier') {
          let obj = a.body
          while (obj.type === 'ParenthesizedExpression') obj = obj.expression
          if (obj.type !== 'ObjectExpression') return void (ok = false)
          const prev = a.params[0].name
          for (const p of obj.properties) {
            const k = keyOf(p)
            if (!k || !state.has(k)) return void (ok = false)
            const text = inner(p.value)
            const reads = [...text.matchAll(new RegExp(`\\b${prev}\\.(\\w+)`, 'g'))].map((m) => m[1])
            if (new RegExp(`\\b${prev}\\b(?!\\.)`).test(text)) return void (ok = false)
            // (its own previous value: an updater; another key's: the value there is)
            const value = text.replace(new RegExp(`\\b${prev}\\.(\\w+)`, 'g'), '$1')
            sets.push(reads.length && reads.every((r) => r === k) ? `set${cap(k)}((${k}) => ${value})` : `set${cap(k)}(${value})`)
          }
        } else return void (ok = false)
        if (!ok) return false
        edits.push({ start: n.start, end: n.end, text: par?.type === 'ExpressionStatement' ? sets.join('; ') : sets.length === 1 ? sets[0] : `(${sets.join(', ')})` })
        return false
      }
      if (n.type === 'MemberExpression' && !n.computed && n.object.type === 'ThisExpression') {
        const k = n.property.name
        if (k === 'props') {
          if (!whole && par?.type === 'MemberExpression' && par.object === n && !par.computed) return void edits.push({ start: par.start, end: par.end, text: par.property.name }), false
          edits.push({ start: n.start, end: n.end, text: 'props' })
        } else if (k === 'state') {
          if (par?.type === 'MemberExpression' && par.object === n && !par.computed && state.has(par.property.name)) {
            // (a write to this.state.x is not React's way; left to the reader)
            edits.push({ start: par.start, end: par.end, text: par.property.name })
          } else edits.push({ start: n.start, end: n.end, text: `({ ${[...state.keys()].join(', ')} })` })
        } else if (refs.has(k) || methodNames.has(k)) edits.push({ start: n.start, end: n.end, text: k })
        else if (vars.has(k)) edits.push({ start: n.start, end: n.end, text: `${k}.current` })
        else ok = false
        return false
      }
      if (n.type === 'ThisExpression') return void (ok = false)
      // (a function with its own `this`)
      if (n.type === 'FunctionExpression' || n.type === 'FunctionDeclaration') {
        let uses = false
        walk(n.body, (x) => (x.type === 'ThisExpression' ? ((uses = true), false) : undefined))
        if (uses) ok = false
        return false
      }
    })
    if (!ok) return null
    // (member edits inside a replaced range are dropped: the outer edit's text was written through inner())
    const top = edits.filter((e) => !edits.some((o) => o !== e && o.start <= e.start && o.end >= e.end && (o.start < e.start || o.end > e.end)))
    return apply(source.slice(fn.body.start, fn.body.end), top, fn.body.start)
    /** the text of `node` with its own `this.…` rewritten (for values put into a setState's replacement) */
    function inner(/** @type {any} */ node) {
      /** @type {Edit[]} */ const es = []
      walk(node, (x, xp) => {
        if (x.type === 'MemberExpression' && !x.computed && x.object.type === 'ThisExpression') {
          const k = x.property.name
          if (k === 'state' && xp?.type === 'MemberExpression' && xp.object === x && state.has(xp.property.name)) es.push({ start: xp.start, end: xp.end, text: xp.property.name })
          else if (k === 'props' && !whole && xp?.type === 'MemberExpression' && xp.object === x) es.push({ start: xp.start, end: xp.end, text: xp.property.name })
          else if (k === 'props') es.push({ start: x.start, end: x.end, text: 'props' })
          else if (refs.has(k) || methodNames.has(k)) es.push({ start: x.start, end: x.end, text: k })
          else if (vars.has(k)) es.push({ start: x.start, end: x.end, text: `${k}.current` })
          else ok = false
          return false
        }
        if (x.type === 'ThisExpression') ok = false
      })
      const top2 = es.filter((e) => !es.some((o) => o !== e && o.start <= e.start && o.end >= e.end && (o.start < e.start || o.end > e.end)))
      return apply(source.slice(node.start, node.end), top2, node.start)
    }
  }
  const lines = []
  const any = ts ? ': any' : ''
  for (const [k, init] of state) hooks.add('useState'), lines.push(`const [${k}, set${cap(k)}] = useState(${init})`)
  for (const [k] of refs) hooks.add('useRef'), lines.push(`const ${k} = useRef(null)`)
  for (const [k, init] of vars) hooks.add('useRef'), lines.push(`const ${k} = useRef(${init})`)
  for (const m of methods) {
    const b = body(m.fn)
    if (b === null) return null
    const params = m.fn.params.map((/** @type {any} */ p) => src(p)).join(', ')
    lines.push(`const ${m.name} = ${m.isAsync ? 'async ' : ''}(${params}) => ${m.fn.body.type === 'BlockStatement' ? b : `(${b})`}`)
  }
  if (mount || unmount) {
    const mb = mount ? body(mount) : '{}'
    const ub = unmount ? body(unmount) : null
    if (mb === null || (unmount && ub === null)) return null
    hooks.add('useEffect')
    lines.push(ub ? `useEffect(() => {\n    ${mb.slice(1, -1).trim()}\n    return () => ${ub}\n  }, [])` : `useEffect(() => ${mb}, [])`)
  }
  const rb = body(render)
  if (rb === null) return null
  const param = whole ? `props${any}` : propNames.size ? `{ ${[...propNames].join(', ')} }${any}` : ''
  const fn = `function ${cls.id.name}(${param}) {\n  ${lines.join('\n  ')}${lines.length ? '\n  ' : ''}${rb.slice(1, -1).trim()}\n}`
  return fn + (statics.length ? '\n' + statics.join('\n') : '')
}

/**
 * `X.defaultProps = { a: 1 }` into X's props pattern, `({ a = 1, b })`: where X is a function of
 * this file whose first parameter is a pattern that names every one of those props (or can take
 * them: no rest element hides one). Anything else stays, for the converter to say.
 */
function defaultProps(/** @type {string} */ source, /** @type {'tsx' | 'jsx'} */ lang, /** @type {string} */ file) {
  if (!/\.defaultProps\s*=/.test(source)) return { code: source, count: 0 }
  let ast
  try {
    ast = /** @type {any} */ (parseSync(file.replace(/\.(js|ts)$/, lang === 'tsx' ? '.tsx' : '.jsx'), source, { lang }).program)
  } catch {
    return { code: source, count: 0 }
  }
  const src = (/** @type {any} */ n) => source.slice(n.start, n.end)
  /** @type {Map<string, any>} */ const fns = new Map()
  const unwrap = (/** @type {any} */ e) => {
    // memo(function X…) / forwardRef((props, ref) => …)
    while (e?.type === 'CallExpression' && /^(React\.)?(memo|forwardRef)$/.test(src(e.callee)) && e.arguments[0]) e = e.arguments[0]
    return e && /Function/.test(e.type) ? e : null
  }
  for (const st of ast.body) {
    const d = st.type === 'ExportDefaultDeclaration' || st.type === 'ExportNamedDeclaration' ? st.declaration : st
    if (d?.type === 'FunctionDeclaration' && d.id) fns.set(d.id.name, d)
    if (d?.type === 'VariableDeclaration') for (const v of d.declarations) if (v.id.type === 'Identifier' && unwrap(v.init)) fns.set(v.id.name, unwrap(v.init))
  }
  /** @type {Edit[]} */ const edits = []
  let count = 0
  for (const st of ast.body) {
    const e = st.type === 'ExpressionStatement' ? st.expression : null
    if (e?.type !== 'AssignmentExpression' || e.left.type !== 'MemberExpression' || e.left.computed || e.left.property.name !== 'defaultProps' || e.left.object.type !== 'Identifier' || e.right.type !== 'ObjectExpression') continue
    const fn = fns.get(e.left.object.name)
    const pattern = fn?.params[0]
    /** @type {[string, string][]} */ const defaults = []
    let ok = !!fn && (!pattern || pattern.type === 'ObjectPattern')
    for (const p of ok ? e.right.properties : []) {
      const k = keyOf(p)
      if (!k) ok = false
      else defaults.push([k, src(p.value)])
    }
    if (!ok) continue
    if (!pattern) {
      if (fn.params.length) continue
      // function X() → function X({ a = 1 }): nothing read them before, but the defaults are theirs
      continue
    }
    const rest = pattern.properties.some((/** @type {any} */ p) => p.type === 'RestElement')
    /** @type {Edit[]} */ const own = []
    for (const [k, value] of defaults) {
      const p = pattern.properties.find((/** @type {any} */ q) => q.type === 'Property' && !q.computed && q.key.type === 'Identifier' && q.key.name === k)
      if (!p) {
        // (a prop the pattern does not name: with a rest element it is in the rest, where a default cannot reach)
        if (rest) ok = false
        else {
          const last = pattern.properties[pattern.properties.length - 1]
          own.push(last ? { start: last.end, end: last.end, text: `, ${k} = ${value}` } : { start: pattern.start + 1, end: pattern.start + 1, text: ` ${k} = ${value} ` })
        }
      } else if (p.value.type === 'AssignmentPattern') continue // (its own default wins, as in React)
      else if (p.value.type === 'Identifier') own.push({ start: p.value.end, end: p.value.end, text: ` = ${value}` })
      else ok = false
    }
    if (!ok) continue
    edits.push(...own, { start: st.start, end: st.end, text: '' })
    count++
  }
  return { code: apply(source, edits), count }
}
