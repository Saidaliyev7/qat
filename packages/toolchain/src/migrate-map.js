// `qatjs migrate --map` (9c B5, additions §6.4): before converting, the React app's state flow as a
// graph — Contexts with their providers and consumers, hook state, store slices (Redux) with their
// readers, and props as they are passed down — and the Qat-shaped proposals it leads to:
//
//   - Contexts that share their consumers → one `store()`
//   - a prop handed down through components that only pass it on → `provide`/`inject`
//   - a `useReducer` read only in its component, a slice read by one component → component `state`
//
// Each proposal links its files and says whether it is `safe` (no behavior changes): `--apply-map`
// performs those, on the React source, before migrate converts it. The report is Markdown with a
// Mermaid graph, or JSON (`schema: 1`). Static reading only: nothing of the app runs.
//
//   qatjs migrate <dir> --map [--json]        the map
//   qatjs migrate <dir> --apply-map [--to qx]  the safe proposals, then the conversion
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { parseSync } from 'oxc-parser'

const SOURCE = /\.(tsx?|jsx?)$/
const TEST = /(\.(test|spec)\.|__tests__|__mocks__|setupTests|\.d\.ts$|\.stories\.)/
const posix = (/** @type {string} */ p) => p.split(sep).join('/')
const pascal = (/** @type {string} */ n) => /^[A-Z]/.test(n)

/**
 * @typedef {{ file: string, name: string, start: number, end: number, params: any, body: { start: number, end: number, block: boolean }, propLocal: Map<string, string>, defaults: Set<string>, propsObject: string | null, used: Set<string>, forwards: Forward[], consumes: Set<string>, provides: Set<string>, selects: Set<string>, reducers: Reducer[], states: string[], renders: Set<string> }} Comp
 * @typedef {{ prop: string, child: string, as: string, attr: { start: number, end: number }, shorthand: boolean, element: { start: number, end: number }, key: { start: number, end: number } | null }} Forward
 * @typedef {{ state: string, dispatch: string | null, local: boolean, at: number }} Reducer
 * @typedef {{ id: string, kind: 'store' | 'provide-inject' | 'state', safe: boolean, title: string, files: string[], detail: any }} Proposal
 */

/** the app's source files (src/ when there is one), tests left out */
function sources(/** @type {string} */ root) {
  const base = existsSync(join(root, 'src')) ? join(root, 'src') : root
  /** @type {string[]} */ const out = []
  const walk = (/** @type {string} */ d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name.startsWith('.') || e.name === 'dist' || e.name === 'build') continue
      const p = join(d, e.name)
      if (e.isDirectory()) walk(p)
      else if (SOURCE.test(e.name) && !TEST.test(p)) out.push(p)
    }
  }
  walk(base)
  return out.sort()
}

/** `spec` imported from `from`, as a file of the app (relative, or under src/ — create-react-app's baseUrl), or null */
function resolveFile(/** @type {string} */ from, /** @type {string} */ spec, /** @type {string} */ src) {
  if (!spec.startsWith('.') && !/^[\w@~-]/.test(spec)) return null
  const base = spec.startsWith('.') ? resolve(dirname(from), spec) : join(src, spec.replace(/^[~@]\//, ''))
  for (const c of [base, ...['.tsx', '.ts', '.jsx', '.js'].map((x) => base + x), ...['.tsx', '.ts', '.jsx', '.js'].map((x) => join(base, 'index' + x))]) if (existsSync(c) && statSync(c).isFile()) return c
  return null
}

/** depth-first walk over an oxc AST */
function walk(/** @type {any} */ n, /** @type {(n: any, parent: any) => boolean | void} */ f, /** @type {any} */ parent = null) {
  if (!n || typeof n !== 'object') return
  if (Array.isArray(n)) return n.forEach((x) => walk(x, f, parent))
  if (typeof n.type === 'string' && f(n, parent) === false) return
  for (const k in n) if (k !== 'parent' && n[k] && typeof n[k] === 'object') walk(n[k], f, typeof n.type === 'string' ? n : parent)
}

/** the function a component is: `function X()`, `const X = () =>`, inside memo()/forwardRef() */
const fnOf = (/** @type {any} */ init) => {
  for (let i = 0; init && i < 3; i++) {
    if (init.type === 'ArrowFunctionExpression' || init.type === 'FunctionExpression') return init
    if (init.type === 'CallExpression' && /^(React\.)?(memo|forwardRef|observer)$/.test(calleeName(init.callee))) init = init.arguments[0]
    else return null
  }
  return null
}
/** @type {(c: any) => string} */
const calleeName = (c) => (c?.type === 'Identifier' ? c.name : c?.type === 'MemberExpression' && !c.computed ? `${calleeName(c.object)}.${c.property.name}` : '')
const hasJSX = (/** @type {any} */ fn) => {
  let found = false
  walk(fn.body, (n) => {
    if (found) return false
    if (n.type === 'JSXElement' || n.type === 'JSXFragment') found = true
    // (a nested function's JSX is its own)
    if (n !== fn && (n.type === 'FunctionDeclaration' || n.type === 'FunctionExpression' || n.type === 'ArrowFunctionExpression') && n !== fn.body) return n.type === 'ArrowFunctionExpression' ? undefined : false
  })
  return found
}

/**
 * The app's state flow.
 * @param {string} dir
 */
export function mapProject(dir) {
  const root = resolve(dir)
  const srcRoot = existsSync(join(root, 'src')) ? join(root, 'src') : root
  const files = sources(root)
  /** custom hooks (`useX`): what they read — Contexts, slices — and the hooks they call, by id */
  /** @type {Map<string, { consumes: Set<string>, selects: Set<string>, calls: Set<string>, fn: any, file: string }>} */ const hooks = new Map()
  /** @type {Map<string, Comp>} */ const comps = new Map()
  /** @type {Map<string, { file: string, name: string }>} */ const contexts = new Map()
  /** @type {Map<string, { file: string, name: string }>} */ const slices = new Map()
  /** per file: local name → { file, name } it imports (name 'default' for a default import) */
  /** @type {Map<string, Map<string, { file: string, name: string }>>} */ const imports = new Map()
  /** per file: its default export's local name */
  /** @type {Map<string, string>} */ const defaults = new Map()
  /** @type {Map<string, any>} */ const asts = new Map()
  const rel = (/** @type {string} */ f) => posix(relative(root, f))

  // pass 1: declarations
  for (const file of files) {
    const text = readFileSync(file, 'utf8')
    let program
    try {
      program = parseSync(file, text, { lang: /\.tsx$/.test(file) ? 'tsx' : /\.ts$/.test(file) ? 'ts' : 'jsx', sourceType: 'module' }).program
    } catch {
      continue
    }
    asts.set(file, { program, text })
    /** @type {Map<string, { file: string, name: string }>} */ const im = new Map()
    imports.set(file, im)
    for (const st of program.body) {
      if (st.type === 'ImportDeclaration') {
        const target = resolveFile(file, st.source.value, srcRoot)
        if (target) for (const sp of /** @type {any[]} */ (st.specifiers ?? [])) im.set(sp.local.name, { file: target, name: sp.type === 'ImportDefaultSpecifier' ? 'default' : (sp.imported?.name ?? sp.imported?.value ?? '*') })
      }
      if (st.type === 'ExportDefaultDeclaration') {
        const d = /** @type {any} */ (st.declaration)
        if (d?.type === 'Identifier') defaults.set(file, d.name)
        else if (d?.id?.name) defaults.set(file, d.id.name)
        else if (d?.type === 'CallExpression' && d.arguments[0]?.type === 'Identifier') defaults.set(file, d.arguments[0].name)
      }
    }
    walk(program, (n) => {
      // custom hooks
      if (n.type === 'FunctionDeclaration' && n.id && /^use[A-Z]/.test(n.id.name)) hooks.set(`${rel(file)}#${n.id.name}`, { consumes: new Set(), selects: new Set(), calls: new Set(), fn: n, file })
      if (n.type === 'VariableDeclarator' && n.id?.type === 'Identifier' && /^use[A-Z]/.test(n.id.name) && (n.init?.type === 'ArrowFunctionExpression' || n.init?.type === 'FunctionExpression')) hooks.set(`${rel(file)}#${n.id.name}`, { consumes: new Set(), selects: new Set(), calls: new Set(), fn: n.init, file })
      // components
      if (n.type === 'FunctionDeclaration' && n.id && pascal(n.id.name) && hasJSX(n)) addComp(file, n.id.name, n)
      if (n.type === 'VariableDeclarator' && n.id?.type === 'Identifier' && pascal(n.id.name)) {
        const fn = fnOf(n.init)
        if (fn && hasJSX(fn)) addComp(file, n.id.name, fn)
        // createContext
        if (n.init?.type === 'CallExpression' && /^(React\.)?createContext$/.test(calleeName(n.init.callee))) contexts.set(`${rel(file)}#${n.id.name}`, { file: rel(file), name: n.id.name })
      }
      // Redux Toolkit slices: createSlice({ name: 'cart' })
      if (n.type === 'CallExpression' && calleeName(n.callee) === 'createSlice' && n.arguments[0]?.type === 'ObjectExpression') {
        const name = n.arguments[0].properties.find((/** @type {any} */ p) => p.key?.name === 'name')?.value?.value
        if (typeof name === 'string') slices.set(name, { file: rel(file), name })
      }
    })
  }
  function addComp(/** @type {string} */ file, /** @type {string} */ name, /** @type {any} */ fn) {
    const id = `${rel(file)}#${name}`
    if (comps.has(id)) return
    const p = fn.params[0]
    /** @type {Map<string, string>} */ const propLocal = new Map()
    /** the props its pattern gives a default: a Context has none (D351) */
    /** @type {Set<string>} */ const defaults = new Set()
    if (p?.type === 'ObjectPattern' || p?.left?.type === 'ObjectPattern')
      for (const pr of (p.type === 'ObjectPattern' ? p : p.left).properties)
        if (pr.type === 'Property' && pr.key?.type === 'Identifier') {
          propLocal.set(pr.value?.type === 'AssignmentPattern' ? pr.value.left.name : (pr.value?.name ?? pr.key.name), pr.key.name)
          if (pr.value?.type === 'AssignmentPattern') defaults.add(pr.key.name)
        }
    comps.set(id, { file: rel(file), name, start: fn.start, end: fn.end, params: p ?? null, body: { start: fn.body.start, end: fn.body.end, block: fn.body.type === 'BlockStatement' }, propLocal, defaults, propsObject: p?.type === 'Identifier' ? p.name : null, used: new Set(), forwards: [], consumes: new Set(), provides: new Set(), selects: new Set(), reducers: [], states: [], renders: new Set() })
  }

  /** the context, component or slice a local name of `file` stands for */
  const resolveName = (/** @type {string} */ file, /** @type {string} */ local) => {
    const im = imports.get(file)?.get(local)
    if (!im) return `${rel(file)}#${local}`
    const name = im.name === 'default' ? (defaults.get(im.file) ?? 'default') : im.name
    return `${rel(im.file)}#${name}`
  }

  /** what a call reads: useContext(X), a selector, a custom hook */
  const reads = (/** @type {string} */ file, /** @type {any} */ n, /** @type {{ consumes: Set<string>, selects: Set<string>, calls?: Set<string> }} */ into) => {
    if (n.type !== 'CallExpression') return
    const callee = calleeName(n.callee).replace(/^React\./, '')
    if (callee === 'useContext' && n.arguments[0]?.type === 'Identifier') into.consumes.add(resolveName(file, n.arguments[0].name))
    else if ((/Selector$/.test(callee) || /^use(App)?(Store|State)$/.test(callee)) && n.arguments[0] && /Function/.test(n.arguments[0].type))
      walk(n.arguments[0], (m) => {
        // (state => state.cart.items, ({ cart }) => cart: the slice is the selector's first member)
        if (m.type === 'MemberExpression' && m.object.type === 'Identifier' && !m.computed && slices.has(m.property.name)) into.selects.add(m.property.name)
        if (m.type === 'Property' && m.key?.type === 'Identifier' && slices.has(m.key.name)) into.selects.add(m.key.name)
      })
    else if (/^use[A-Z]/.test(callee) && n.callee.type === 'Identifier') into.calls?.add(resolveName(file, n.callee.name))
  }
  for (const h of hooks.values()) walk(h.fn.body, (n) => reads(h.file, n, h))
  /** a hook's reads, through the hooks it calls */
  const closure = (/** @type {string} */ id, /** @type {Set<string>} */ seen = new Set()) => {
    const h = hooks.get(id)
    if (!h || seen.has(id)) return { consumes: new Set(), selects: new Set() }
    seen.add(id)
    const out = { consumes: new Set(h.consumes), selects: new Set(h.selects) }
    for (const c of h.calls) {
      const r = closure(c, seen)
      for (const x of r.consumes) out.consumes.add(x)
      for (const x of r.selects) out.selects.add(x)
    }
    return out
  }

  // pass 2: what each component does
  for (const c of comps.values()) {
    const file = join(root, c.file)
    const { program } = asts.get(file)
    /** @type {any} */ let fn = null
    walk(program, (n) => {
      if (fn) return false
      if (n.start === c.start && n.end === c.end) fn = n
    })
    if (!fn) continue
    /** identifiers in a forwarding attribute (`q={p}`): not a use */
    const forwarding = new Set()
    walk(fn.body, (n, parent) => {
      if (n.type === 'CallExpression') {
        /** @type {Set<string>} */ const calls = new Set()
        reads(file, n, { consumes: c.consumes, selects: c.selects, calls })
        for (const h of calls) {
          const r = closure(h)
          for (const x of r.consumes) c.consumes.add(x)
          for (const x of r.selects) c.selects.add(x)
        }
      }
      if (n.type === 'VariableDeclarator' && n.init?.type === 'CallExpression' && n.id.type === 'ArrayPattern') {
        const callee = calleeName(n.init.callee).replace(/^React\./, '')
        if (callee === 'useState' && n.id.elements[0]?.type === 'Identifier') c.states.push(n.id.elements[0].name)
        if (callee === 'useReducer' && n.id.elements[0]?.type === 'Identifier') c.reducers.push({ state: n.id.elements[0].name, dispatch: n.id.elements[1]?.name ?? null, local: true, at: n.start })
      }
      if (n.type === 'JSXOpeningElement') {
        const tag = n.name
        if (tag.type === 'JSXMemberExpression' && tag.property.name === 'Provider' && tag.object.type === 'JSXIdentifier') c.provides.add(resolveName(file, tag.object.name))
        if (tag.type === 'JSXIdentifier' && pascal(tag.name)) {
          const child = resolveName(file, tag.name)
          c.renders.add(child)
          const k = n.attributes.find((/** @type {any} */ a) => a.type === 'JSXAttribute' && a.name.name === 'key')
          const key = k ? { start: k.start, end: k.end } : null
          for (const a of n.attributes) {
            if (a.type !== 'JSXAttribute' || a.name.type !== 'JSXIdentifier' || a.value?.type !== 'JSXExpressionContainer' || a === k) continue
            const e = a.value.expression
            const local = e.type === 'Identifier' ? e.name : null
            const prop = local && c.propLocal.has(local) ? c.propLocal.get(local) : e.type === 'MemberExpression' && e.object.type === 'Identifier' && e.object.name === c.propsObject && !e.computed ? e.property.name : null
            if (prop) {
              forwarding.add(e)
              c.forwards.push({ prop, child, as: a.name.name, attr: { start: a.start, end: a.end }, shorthand: local === a.name.name, element: { start: parent?.start ?? n.start, end: parent?.end ?? n.end }, key })
            } else c.forwards.push({ prop: '', child, as: a.name.name, attr: { start: a.start, end: a.end }, shorthand: false, element: { start: parent?.start ?? n.start, end: parent?.end ?? n.end }, key })
          }
        }
      }
    })
    // the props it uses itself (not only passed on); a reducer passed out of it is not local
    walk(fn.body, (n, parent) => {
      if (n.type === 'Identifier' && c.propLocal.has(n.name) && !forwarding.has(n) && !(parent?.type === 'Property' && parent.key === n && !parent.computed) && !(parent?.type === 'MemberExpression' && parent.property === n && !parent.computed)) c.used.add(/** @type {string} */ (c.propLocal.get(n.name)))
      if (n.type === 'MemberExpression' && n.object.type === 'Identifier' && n.object.name === c.propsObject && !n.computed && !forwarding.has(n)) c.used.add(n.property.name)
      // (to a component, not an element's own handler: `<button onClick={() => dispatch('up')}>` stays local)
      if (n.type === 'JSXOpeningElement' && !(n.name.type === 'JSXIdentifier' && /^[a-z]/.test(n.name.name)))
        for (const a of n.attributes) walk(a, (m) => {
          for (const r of c.reducers) if (m.type === 'Identifier' && (m.name === r.state || m.name === r.dispatch)) r.local = false
        })
    })
  }
  return { root, comps, contexts, slices, proposals: propose(comps, contexts, slices) }
}

/** the proposals the flow leads to */
function propose(/** @type {Map<string, Comp>} */ comps, /** @type {Map<string, { file: string, name: string }>} */ contexts, /** @type {Map<string, { file: string, name: string }>} */ slices) {
  /** @type {Proposal[]} */ const out = []
  // 1. Contexts that share their consumers → one store()
  const consumers = new Map([...contexts.keys()].map((k) => [k, new Set([...comps.values()].filter((c) => c.consumes.has(k)).map((c) => `${c.file}#${c.name}`))]))
  // (or that one component provides together: a state Context and its dispatch Context are one store)
  const providers = new Map([...contexts.keys()].map((k) => [k, [...comps.values()].filter((c) => c.provides.has(k)).map((c) => `${c.file}#${c.name}`).sort().join(',')]))
  const ids = [...consumers.keys()].filter((k) => (consumers.get(k)?.size ?? 0) >= 2 || providers.get(k))
  const group = new Map(ids.map((k) => [k, k]))
  /** @type {(k: string) => string} */
  const find = (k) => (group.get(k) === k ? k : (group.set(k, find(/** @type {string} */ (group.get(k)))), /** @type {string} */ (group.get(k))))
  for (let i = 0; i < ids.length; i++)
    for (let j = i + 1; j < ids.length; j++) {
      const a = /** @type {Set<string>} */ (consumers.get(ids[i]))
      const b = /** @type {Set<string>} */ (consumers.get(ids[j]))
      const both = [...a].filter((x) => b.has(x)).length
      if ((a.size >= 2 && b.size >= 2 && both / new Set([...a, ...b]).size >= 0.5) || (providers.get(ids[i]) && providers.get(ids[i]) === providers.get(ids[j]))) group.set(find(ids[i]), find(ids[j]))
    }
  /** @type {Map<string, string[]>} */ const groups = new Map()
  for (const k of ids) groups.set(find(k), [...(groups.get(find(k)) ?? []), k])
  for (const members of groups.values()) {
    if (members.length < 2) continue
    const shared = [...new Set(members.flatMap((m) => [.../** @type {Set<string>} */ (consumers.get(m))]))]
    const together = members.every((m) => providers.get(m) && providers.get(m) === providers.get(members[0]))
    out.push({ id: `store:${members.map((m) => m.split('#')[1]).join('+')}`, kind: 'store', safe: false, title: `These ${members.length} Contexts (${members.map((m) => m.split('#')[1]).join(', ')}) ${together ? 'are provided together' : 'share their consumers'} → one \`store()\``, files: [...new Set([...members.map((m) => m.split('#')[0]), ...shared.map((s) => s.split('#')[0])])], detail: { contexts: members, consumers: shared } })
  }
  // 2. a prop passed down through components that only pass it on → provide/inject
  for (const origin of comps.values())
    for (const f of origin.forwards) {
      if (f.prop) continue // (an origin passes a value of its own)
      const chain = [{ comp: `${origin.file}#${origin.name}`, as: f.as, forward: f }]
      let at = comps.get(f.child)
      let name = f.as
      const seen = new Set([chain[0].comp])
      while (at && !seen.has(`${at.file}#${at.name}`)) {
        const id = `${at.file}#${at.name}`
        seen.add(id)
        const next = at.forwards.filter((x) => x.prop === name)
        if (at.used.has(name) || next.length !== 1) {
          chain.push({ comp: id, as: name, forward: /** @type {any} */ (null) })
          break
        }
        chain.push({ comp: id, as: name, forward: next[0] })
        name = next[0].as
        at = comps.get(next[0].child)
      }
      const leaf = chain[chain.length - 1]
      const crossing = chain.length - 1
      if (crossing < 3 || !comps.get(leaf.comp)?.used.has(leaf.as)) continue
      // safe: the same name all the way, each forward `q={q}`, destructured props with no default
      // for it (a Context has none: `{ user = guest }` would read undefined), and each component
      // in between rendered by its predecessor alone (no other caller loses the prop)
      const between = chain.slice(1)
      const callers = (/** @type {string} */ id) => [...comps.values()].filter((c) => c.renders.has(id)).length
      const safe =
        between.every((s) => s.as === f.as && comps.get(s.comp)?.propLocal.size && !comps.get(s.comp)?.defaults.has(s.as)) &&
        chain.slice(1, -1).every((s) => s.forward?.shorthand) &&
        between.every((s) => callers(s.comp) === 1)
      // (one proposal per path below the origin: origins that start the same path are listed together)
      const path = chain.slice(1).map((s) => s.comp).join('>')
      const same = out.find((p) => p.kind === 'provide-inject' && p.detail.prop === f.as && p.detail.path === path)
      const originId = chain[0].comp
      if (same) {
        if (!same.detail.origins.includes(originId)) same.detail.origins.push(originId), (same.safe = false), (same.title = `\`${f.as}\` crosses ${crossing} levels from ${[...new Set(same.detail.origins.map((/** @type {string} */ o) => o.split('#')[1]))].join(', ')} (${chain.slice(1).map((s) => s.comp.split('#')[1]).join(' → ')}) → \`provide\`/\`inject\``), same.files.push(...[originId.split('#')[0]].filter((x) => !same.files.includes(x)))
        continue
      }
      out.push({ id: `inject:${f.as}@${origin.name}`, kind: 'provide-inject', safe, title: `\`${f.as}\` crosses ${crossing} levels (${chain.map((s) => s.comp.split('#')[1]).join(' → ')}) → \`provide\`/\`inject\``, files: [...new Set(chain.map((s) => s.comp.split('#')[0]))], detail: { prop: f.as, chain: chain.map((s) => s.comp), crossing, path, origins: [originId] } })
    }
  // 3. state read in one place → component state
  for (const c of comps.values())
    for (const r of c.reducers)
      if (r.local) out.push({ id: `state:${c.name}.${r.state}`, kind: 'state', safe: true, title: `\`useReducer\` in ${c.name} is read only there → component \`state\` (the reducer stays a plain function)`, files: [c.file], detail: { component: `${c.file}#${c.name}`, state: r.state } })
  for (const [name, s] of slices) {
    const readers = [...comps.values()].filter((c) => c.selects.has(name))
    if (readers.length === 1) out.push({ id: `state:slice.${name}`, kind: 'state', safe: false, title: `The \`${name}\` slice is read by ${readers[0].name} alone → component \`state\` (its actions may be dispatched elsewhere: review)`, files: [s.file, readers[0].file], detail: { slice: name, reader: `${readers[0].file}#${readers[0].name}` } })
  }
  return out
}

/** the map as Markdown, with a Mermaid graph of the flow */
export function mapMarkdown(/** @type {ReturnType<typeof mapProject>} */ m) {
  const L = [`# State flow of ${posix(m.root).replace(/^.*\//, '')}`, '', `${m.comps.size} components, ${m.contexts.size} Contexts, ${m.slices.size} store slices. Proposals: ${m.proposals.length} (${m.proposals.filter((p) => p.safe).length} safe: \`qatjs migrate --apply-map\`).`, '']
  for (const p of m.proposals) L.push(`- ${p.safe ? '**safe** ' : ''}${p.title} — ${p.files.map((f) => `[${f}](${f})`).join(', ')}`)
  const node = (/** @type {string} */ id) => id.replace(/[^A-Za-z0-9_]/g, '_')
  L.push('', '```mermaid', 'graph LR')
  for (const [id, c] of m.contexts) L.push(`  ${node(id)}{{"${c.name}"}}`)
  for (const [name] of m.slices) L.push(`  ${node('slice_' + name)}[("${name}")]`)
  for (const c of m.comps.values()) {
    const id = `${c.file}#${c.name}`
    if (!c.consumes.size && !c.provides.size && !c.selects.size && !m.proposals.some((p) => p.detail.chain?.includes(id))) continue
    L.push(`  ${node(id)}["${c.name}"]`)
    for (const x of c.provides) L.push(`  ${node(id)} -- provides --> ${node(x)}`)
    for (const x of c.consumes) L.push(`  ${node(x)} -. reads .-> ${node(id)}`)
    for (const s of c.selects) L.push(`  ${node('slice_' + s)} -. reads .-> ${node(id)}`)
  }
  for (const p of m.proposals) if (p.detail.chain) for (let i = 1; i < p.detail.chain.length; i++) L.push(`  ${node(p.detail.chain[i - 1])} -- ${p.detail.prop} --> ${node(p.detail.chain[i])}`)
  L.push('```', '')
  return L.join('\n')
}

/** the map as JSON */
export function mapJSON(/** @type {ReturnType<typeof mapProject>} */ m) {
  return {
    schema: 1,
    components: [...m.comps.values()].map((c) => ({ id: `${c.file}#${c.name}`, consumes: [...c.consumes], provides: [...c.provides], selects: [...c.selects], states: c.states, reducers: c.reducers.map((r) => r.state) })),
    contexts: [...m.contexts.keys()],
    slices: [...m.slices.keys()],
    proposals: m.proposals,
  }
}

/**
 * The safe proposals, on the React source (before migrate converts it): a prop passed down becomes
 * a Context the origin provides and the leaf reads (migrate turns them into provide/inject); a
 * local useReducer is left to migrate, which makes it component state. Returns what it changed.
 * @param {ReturnType<typeof mapProject>} m
 */
export function applyMap(m) {
  /** @type {string[]} */ const applied = []
  /** @type {string[]} */ const created = []
  // what the safe proposals ask, gathered first: several may touch one element, one pattern, one file
  /** @type {Map<string, Set<string>>} */ const dropProps = new Map()
  /** @type {Map<string, { start: number, end: number }[]>} */ const dropAttrs = new Map()
  /** @type {Map<string, { file: string, start: number, end: number, providers: { ctx: string, value: string }[], key: string }>} */ const wraps = new Map()
  /** @type {Map<string, { prop: string, ctx: string }[]>} */ const reads = new Map()
  /** @type {Map<string, Set<string>>} */ const imports = new Map()
  const push = (/** @type {Map<string, any[]>} */ map, /** @type {string} */ k, /** @type {any} */ v) => map.set(k, [...(map.get(k) ?? []), v])
  const srcDir = join(m.root, existsSync(join(m.root, 'src')) ? 'src' : '')
  for (const p of m.proposals.filter((x) => x.safe)) {
    applied.push(p.id)
    if (p.kind !== 'provide-inject') continue // (state: migrate's own conversion)
    const { prop, chain } = p.detail
    const ctx = `${prop[0].toUpperCase()}${prop.slice(1)}Context`
    const ctxFile = join(srcDir, 'qat-map', `${ctx}.ts`)
    if (!existsSync(ctxFile)) {
      mkdirSync(dirname(ctxFile), { recursive: true })
      writeFileSync(ctxFile, `// A Context made by \`qatjs migrate --apply-map\` for \`${prop}\`, which was passed down through ${chain.length - 2} components that only passed it on.\nimport { createContext } from 'react'\n\nexport const ${ctx} = createContext<any>(undefined)\n`)
      created.push(posix(relative(m.root, ctxFile)))
    }
    const need = (/** @type {string} */ file) => {
      let spec = posix(relative(dirname(join(m.root, file)), ctxFile)).replace(/\.ts$/, '')
      if (!spec.startsWith('.')) spec = './' + spec
      imports.set(file, new Set([...(imports.get(file) ?? []), `import { ${ctx} } from '${spec}'`]))
    }
    const [originId, ...rest] = chain
    const origin = /** @type {Comp} */ (m.comps.get(originId))
    const text = readFileSync(join(m.root, origin.file), 'utf8')
    // the origin: the attribute goes, the child is wrapped in the provider — at every place the
    // origin renders it (the child takes the prop nowhere now); a `key` is the wrapper's, which
    // is the list's item from here on
    for (const f of origin.forwards.filter((x) => !x.prop && x.as === prop && x.child === chain[1])) {
      const value = /\{([\s\S]*)\}$/.exec(text.slice(f.attr.start, f.attr.end))?.[1] ?? 'undefined'
      const key = `${origin.file}@${f.element.start}`
      const w = wraps.get(key)
      if (w) w.providers.push({ ctx, value })
      else {
        wraps.set(key, { file: origin.file, start: f.element.start, end: f.element.end, providers: [{ ctx, value }], key: f.key ? text.slice(f.key.start, f.key.end) + ' ' : '' })
        if (f.key) push(dropAttrs, origin.file, f.key)
      }
      push(dropAttrs, origin.file, f.attr)
    }
    need(origin.file)
    rest.forEach((/** @type {string} */ id, /** @type {number} */ i) => {
      const c = /** @type {Comp} */ (m.comps.get(id))
      dropProps.set(id, new Set([...(dropProps.get(id) ?? []), prop]))
      if (i < rest.length - 1) push(dropAttrs, c.file, /** @type {Forward} */ (c.forwards.find((x) => x.prop === prop)).attr)
      else push(reads, id, { prop, ctx }), need(c.file)
    })
  }
  /** @type {Map<string, { start: number, end: number, text: string }[]>} */ const edits = new Map()
  const edit = (/** @type {string} */ file, /** @type {number} */ start, /** @type {number} */ end, /** @type {string} */ text) => push(edits, file, { start, end, text })
  const textOf = (/** @type {string} */ file) => readFileSync(join(m.root, file), 'utf8')
  // an attribute goes; alone on its line, with its line
  for (const [file, list] of dropAttrs) {
    const text = textOf(file)
    for (const a of list) {
      const ls = text.lastIndexOf('\n', a.start - 1) + 1
      const le = text.indexOf('\n', a.end)
      if (/^\s*$/.test(text.slice(ls, a.start)) && /^\s*$/.test(text.slice(a.end, le < 0 ? undefined : le))) edit(file, ls, le < 0 ? text.length : le + 1, '')
      else edit(file, a.start - (/\s/.test(text[a.start - 1]) ? 1 : 0), a.end, '')
    }
  }
  // a destructuring pattern: written again without the props that go
  for (const [id, props] of dropProps) {
    const c = /** @type {Comp} */ (m.comps.get(id))
    const text = textOf(c.file)
    const pat = c.params?.type === 'ObjectPattern' ? c.params : c.params?.left
    if (!pat?.properties.length) continue
    const kept = pat.properties.filter((/** @type {any} */ x) => !props.has(x.key?.name)).map((/** @type {any} */ x) => text.slice(x.start, x.end))
    const first = pat.properties[0]
    const last = pat.properties[pat.properties.length - 1]
    // (as it was written: one line, or one prop a line)
    const sep = pat.properties.length > 1 ? text.slice(pat.properties[0].end, pat.properties[1].start) : ', '
    edit(c.file, first.start, last.end, kept.join(sep))
  }
  // the leaf: each prop read from its Context, at the top of its body
  for (const [id, list] of reads) {
    const c = /** @type {Comp} */ (m.comps.get(id))
    const text = textOf(c.file)
    // (React by its name or as a namespace; else `useContext` as the file imports it — the word
    // in a comment, or `React.useContext` under another name, is no import)
    const react = /import\s+(\*\s+as\s+)?React\b/.test(text) ? 'React.' : ''
    if (!react && !/import\s*(?:\w+\s*,\s*)?\{[^}]*\buseContext\b(?!\s+as\b)[^}]*\}\s*from\s*['"]react['"]/.test(text)) imports.set(c.file, new Set([...(imports.get(c.file) ?? []), "import { useContext } from 'react'"]))
    const lines = list.map((r) => `\n  const ${r.prop} = ${react}useContext(${r.ctx})`).join('')
    if (c.body.block) {
      const at = c.body.start + 1
      edit(c.file, at, at, lines + (text[at] === '\n' ? '' : '\n '))
    } else {
      // a component that is its markup (`({ user }) => <b>…</b>`): a body for the read
      edit(c.file, c.body.start, c.body.start, `{${lines}\n  return `)
      edit(c.file, c.body.end, c.body.end, '\n}')
    }
  }
  // a wrapped element: its providers, nested in order
  for (const w of wraps.values()) {
    edit(w.file, w.start, w.start, w.providers.map((x, i) => `<${x.ctx}.Provider ${i ? '' : w.key}value={${x.value}}>`).join(''))
    edit(w.file, w.end, w.end, [...w.providers].reverse().map((x) => `</${x.ctx}.Provider>`).join(''))
  }
  for (const [file, set] of imports) edit(file, 0, 0, [...set].join('\n') + '\n')
  for (const [file, list] of edits) {
    const abs = join(m.root, file)
    let text = readFileSync(abs, 'utf8')
    // (from the end; at one offset, a removal before an insertion, then insertions as listed)
    for (const e of list.map((e, i) => ({ ...e, i })).sort((a, b) => b.start - a.start || b.end - a.end || b.i - a.i)) text = text.slice(0, e.start) + e.text + text.slice(e.end)
    writeFileSync(abs, text)
  }
  return { applied, created, files: [...edits.keys()] }
}
