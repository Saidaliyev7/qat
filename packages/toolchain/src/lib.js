// `qatjs compress --lib` (Phase 7b): a package of components, built for other apps — Qat apps import
// the components, any other app (React, Vue, plain HTML) uses the Custom Elements its `define()`
// calls register.
//
//   dist/index.js              ESM from src/index.{ts,js} (chunks under dist/chunks/), with source maps;
//                              dependencies and peerDependencies stay imports; each component's <style>
//                              registers itself (@qatjs/core/style), so there is no stylesheet to link
//   dist/index.d.ts            the declarations (dist/types/, from `qatjs dts`'s emitter)
//   dist/custom-elements.json  the Custom Elements Manifest (schema 2.1.0), from every `define()`:
//                              tag, class, attributes and properties from the component's props
//                              (types and defaults from its signature), events from its emits<…>()
//
// No config: the entry is src/index, the externals are package.json's dependencies.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

export const CEM_SCHEMA = 'https://unpkg.com/custom-elements-manifest@2.1.0/schema.json'

const posix = (/** @type {string} */ p) => p.replaceAll('\\', '/')
const kebab = (/** @type {string} */ s) => s.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())
const COMPONENT = /\.(qx|tsx|jsx)$|\.qx\.(ts|js)$/

/** the source files of a package (src/, without tests and declarations) */
function sourcesOf(/** @type {string} */ dir, /** @type {string[]} */ out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) e.name !== 'node_modules' && !e.name.startsWith('.') && sourcesOf(p, out)
    else if (/\.(qx|tsx|jsx|m?[jt]s)$/.test(e.name) && !/\.d\.ts$|\.(test|spec)\.[jt]sx?$/.test(e.name)) out.push(p)
  }
  return out
}

/** from `open` (an opening bracket) to its closing one, skipping strings and nested brackets */
function balanced(/** @type {string} */ text, /** @type {number} */ open) {
  const pairs = /** @type {Record<string, string>} */ ({ '(': ')', '{': '}', '<': '>', '[': ']' })
  const stack = [pairs[text[open]]]
  for (let i = open + 1; i < text.length; i++) {
    const c = text[i]
    // (a comment is not code: `/** the trigger's name */` opens no string)
    if (c === '/' && text[i + 1] === '*') i = text.indexOf('*/', i + 2) < 0 ? text.length : text.indexOf('*/', i + 2) + 1
    else if (c === '/' && text[i + 1] === '/') i = text.indexOf('\n', i) < 0 ? text.length : text.indexOf('\n', i)
    else if (c === '"' || c === "'" || c === '`') {
      for (i++; i < text.length && text[i] !== c; i++) if (text[i] === '\\') i++
    } else if (c === '=' && text[i + 1] === '>') i++ // (an arrow's `>` inside `<…>` is not a bracket)
    else if (pairs[c]) stack.push(pairs[c])
    else if (c === stack[stack.length - 1]) {
      stack.pop()
      if (!stack.length) return i
    }
  }
  return -1
}

/** the TypeScript of a type's members: `{ a?: number; b: string }` → [{ name, type, optional }] */
async function members(/** @type {string} */ typeText) {
  const { parseSync } = await import('oxc-parser')
  const code = `type __T = ${typeText}`
  const { program } = parseSync('t.ts', code, { lang: 'ts' })
  const t = /** @type {any} */ (program.body[0])?.typeAnnotation
  if (t?.type !== 'TSTypeLiteral') return null
  return /** @type {{ name: string, optional: boolean, node: any, type: string, description: string, code: string }[]} */ (
    t.members
    .filter((/** @type {any} */ m) => m.type === 'TSPropertySignature' && !m.computed)
    .map((/** @type {any} */ m) => ({ name: m.key.name ?? m.key.value, optional: !!m.optional, node: m.typeAnnotation?.typeAnnotation, type: m.typeAnnotation ? code.slice(m.typeAnnotation.typeAnnotation.start, m.typeAnnotation.typeAnnotation.end) : 'unknown', description: docAbove(code, m.start), code }))
  )
}

/** `interface Name {…}` or `type Name = {…}` declared in a file, as a type literal's text */
function localType(/** @type {string} */ source, /** @type {string} */ name) {
  const m = new RegExp(`\\b(?:interface\\s+${name}\\s*(?:extends[^{]*)?|type\\s+${name}\\s*=\\s*)\\{`).exec(source)
  if (!m) return null
  const open = m.index + m[0].length - 1
  const close = balanced(source, open)
  return close < 0 ? null : source.slice(open, close + 1)
}

/** the JSDoc right above `at` (only blanks and `export`/`default` between), as plain text */
function docAbove(/** @type {string} */ source, /** @type {number} */ at) {
  const before = source.slice(0, at)
  const open = before.lastIndexOf('/**')
  const close = before.indexOf('*/', open)
  if (open < 0 || close < 0 || !/^\s*(?:export\s+(?:default\s+)?)?$/.test(before.slice(close + 2))) return ''
  return before
    .slice(open + 3, close)
    .split('\n')
    .map((l) => l.replace(/^\s*\* ?/, '').trim())
    .filter((l) => l && !l.startsWith('@'))
    .join(' ')
}

/** a type an attribute can carry (a string, number or boolean, or a union of them and literals) */
const ATTRIBUTE = /^(?:string|number|boolean|undefined|null|'[^']*'|"[^"]*"|-?\d+(?:\.\d+)?)(?:\s*\|\s*(?:string|number|boolean|undefined|null|'[^']*'|"[^"]*"|-?\d+(?:\.\d+)?))*$/

/**
 * A component's props (name, type, default, description) and events (name, detail type), read from
 * its signature and its `emits<…>()` in the source (`.qx` signatures are plain TypeScript).
 * @param {string} source
 * @param {string} name the function's name
 * @param {{ props: string[], emits: Map<string, boolean> | null } | null} meta the compiler's
 */
export async function componentInterface(source, name, meta) {
  const { parseSync } = await import('oxc-parser')
  const head = new RegExp(`\\bfunction\\s+${name}\\s*(<[^(]*>)?\\s*\\(`).exec(source)
  /** @type {{ name: string, type: string | null, default: string | null, optional: boolean, description: string }[]} */
  let props = (meta?.props ?? []).map((p) => ({ name: p, type: null, default: null, optional: true, description: '' }))
  let description = ''
  /** @type {{ name: string, description: string }[]} */
  let slots = []
  if (head) {
    description = docAbove(source, head.index)
    const open = head.index + head[0].length - 1
    const close = balanced(source, open)
    const params = close > 0 ? source.slice(open + 1, close) : ''
    const code = `function f(${params}) {}`
    let param = null
    try {
      param = /** @type {any} */ (parseSync('f.ts', code, { lang: 'ts' }).program.body[0])?.params?.[0]
    } catch {}
    if (param) {
      const pattern = param.type === 'AssignmentPattern' ? param.left : param
      const ann = pattern.typeAnnotation?.typeAnnotation
      // (an intersection, `FieldProps & { value?: string } & Events<…>`, part by part: a local type's
      // members and a type literal's; anything else — Events<…> — adds no prop)
      const parts = !ann ? [] : ann.type === 'TSIntersectionType' ? ann.types : [ann]
      const texts = parts.map((/** @type {any} */ t) => (t.type === 'TSTypeReference' ? localType(source, code.slice(t.typeName.start, t.typeName.end)) : t.type === 'TSTypeLiteral' ? code.slice(t.start, t.end) : null)).filter(Boolean)
      const typed = (await Promise.all(texts.map(async (/** @type {string} */ t) => (await members(t)) ?? []))).flat()
      /** @type {Map<string, string>} */
      const defaults = new Map()
      if (pattern.type === 'ObjectPattern')
        for (const p of pattern.properties) if (p.type === 'Property' && p.value.type === 'AssignmentPattern') defaults.set(p.key.name ?? p.key.value, code.slice(p.value.right.start, p.value.right.end))
      const names = meta?.props?.length ? meta.props : typed.map((t) => t.name)
      slots = await slotsOf(source, close, names, typed)
      props = names
        .filter((n) => n !== 'children' && n !== 'slots')
        .map((n) => {
          const t = typed.find((t) => t.name === n)
          return { name: n, type: t?.type ?? null, default: defaults.get(n) ?? null, optional: t ? t.optional : true, description: t?.description ?? '' }
        })
    }
  }
  /** @type {{ name: string, detail: string }[]} */
  let events = [...(meta?.emits?.keys() ?? [])].map((e) => ({ name: e, detail: 'unknown' }))
  // (this component's emits<…>: in its own body, when the file has several)
  const from = head ? head.index : 0
  const bodyOpen = head ? source.indexOf('{', balanced(source, head.index + head[0].length - 1)) : -1
  const bodyEnd = bodyOpen < 0 ? source.length : balanced(source, bodyOpen)
  const rel = source.slice(from, bodyEnd < 0 ? source.length : bodyEnd).search(/\bemits\s*</)
  const at = rel < 0 ? -1 : from + rel
  if (at >= 0) {
    const open = source.indexOf('<', at)
    const close = balanced(source, open)
    const typed = close > 0 ? await members(source.slice(open + 1, close)) : null
    if (typed)
      events = typed.map((t) => {
        // a tuple of arguments: one → its type is the detail; none → undefined; several → the array
        const n = t.node
        if (n?.type !== 'TSTupleType') return { name: t.name, detail: t.type }
        const els = n.elementTypes.map((/** @type {any} */ e) => (e.type === 'TSNamedTupleMember' ? e.elementType : e))
        return { name: t.name, detail: els.length === 0 ? 'undefined' : els.length === 1 ? t.code.slice(els[0].start, els[0].end) : `[${els.map((/** @type {any} */ e) => t.code.slice(e.start, e.end)).join(', ')}]` }
      })
  }
  return { description, props, events, slots }
}

/**
 * An element's slots, from the component's body: `children` is the unnamed one, `slots.name` (or
 * `slots: { name }` destructured) each named one, and with `shadow: true` its `<slot name>`s; a
 * description from the props type (`children`'s, or the members of `slots`'s type literal).
 * @param {string} source @param {number} close the parameters' closing paren
 * @param {string[]} names the props @param {{ name: string, node: any, code: string, description: string }[]} typed
 */
async function slotsOf(source, close, names, typed) {
  const open = source.indexOf('{', close)
  const end = open < 0 ? -1 : balanced(source, open)
  const body = source.slice(close, end < 0 ? source.length : end + 1)
  const named = new Set([...body.matchAll(/\bslots\??\.([A-Za-z_$][\w$]*)/g)].map((m) => m[1]))
  for (const m of body.matchAll(/\bslots\s*:\s*\{([^}]*)\}/g)) for (const n of m[1].split(',')) if (/^\s*[A-Za-z_$]/.test(n)) named.add(n.trim().split(/[\s:=]/)[0])
  for (const m of source.slice(close).matchAll(/<slot\b[^>]*\bname=["']([\w-]+)["']/g)) named.add(m[1])
  const unnamed = names.includes('children') || /\bprops\.children\b/.test(body) || /<slot(?![\w-])(?![^>]*\bname=)/.test(body)
  const slotType = typed.find((t) => t.name === 'slots')
  const described = slotType?.node?.type === 'TSTypeLiteral' ? ((await members(slotType.code.slice(slotType.node.start, slotType.node.end))) ?? []) : []
  return [
    ...(unnamed ? [{ name: '', description: typed.find((t) => t.name === 'children')?.description ?? '' }] : []),
    ...[...named].map((n) => ({ name: n, description: described.find((d) => d.name === n)?.description ?? '' })),
  ]
}

/** every `define('tag', Comp, opts?)` in a file */
const DEFINE = /\bdefine\(\s*(['"`])([a-z][\w.-]*-[\w.-]*)\1\s*,\s*([A-Za-z_$][\w$]*)\s*(?:,\s*(\{[^}]*\}))?\s*\)/g

/**
 * The Custom Elements Manifest of a package: one module per file that calls `define()`.
 * @param {string} root
 * @param {(file: string) => any} compiled a file's compile result (for .qx/.tsx) or null
 */
export async function customElementsManifest(root, compiled) {
  const { parseSync } = await import('oxc-parser')
  /** @type {any[]} */
  const modules = []
  const files = existsSync(join(root, 'src')) ? sourcesOf(join(root, 'src')) : []
  /** a file's components and imports, by its compile meta (components) or its parse (plain modules) */
  const info = (/** @type {string} */ file) => {
    const source = readFileSync(file, 'utf8')
    if (COMPONENT.test(file)) {
      const r = compiled(file)
      return { source, components: r?.meta.components ?? [], imports: r?.meta.imports ?? [] }
    }
    const { program } = parseSync(file, source, { lang: /\.m?ts$/.test(file) ? 'ts' : 'js' })
    const imports = program.body
      .filter((/** @type {any} */ n) => n.type === 'ImportDeclaration')
      .map((/** @type {any} */ n) => ({ source: n.source.value, specifiers: n.specifiers.map((/** @type {any} */ s) => ({ local: s.local.name, imported: s.type === 'ImportDefaultSpecifier' ? 'default' : s.type === 'ImportNamespaceSpecifier' ? '*' : (s.imported.name ?? s.imported.value) })) }))
    return { source, components: [], imports }
  }
  for (const file of files) {
    const { source, imports } = info(file)
    const defines = [...source.matchAll(DEFINE)]
    if (!defines.length) continue
    /** @type {any[]} */
    const declarations = []
    /** @type {any[]} */
    const exports = []
    for (const [, , tag, local, opts] of defines) {
      // the component: declared in this file, or imported from a file of the package
      let where = file
      let fn = local
      let meta = info(file).components.find((/** @type {any} */ c) => c.name === local) ?? null
      if (!meta) {
        const imp = imports.find((/** @type {any} */ i) => i.specifiers.some((/** @type {any} */ s) => s.local === local))
        const spec = imp?.specifiers.find((/** @type {any} */ s) => s.local === local)
        if (imp && /^\.\.?\//.test(imp.source)) {
          const target = resolve(dirname(file), imp.source)
          const found = [target, target + '.qx', target + '.tsx', target + '.ts', target + '.js'].find((f) => existsSync(f) && !f.endsWith('/'))
          if (found) {
            where = found
            const comps = info(found).components
            meta = comps.find((/** @type {any} */ c) => c.exported === spec.imported) ?? null
            fn = meta?.name ?? spec.imported
          }
        }
      }
      const s = readFileSync(where, 'utf8')
      const api = await componentInterface(s, fn, meta)
      for (const p of api.props) p.type ??= inferred(p.default)
      const className = fn === 'default' ? tag.replace(/(^|-)(\w)/g, (_, __, c) => c.toUpperCase()) : fn
      declarations.push({
        kind: 'class',
        name: className,
        tagName: tag,
        customElement: true,
        ...(api.description ? { description: api.description } : {}),
        superclass: { name: 'HTMLElement' },
        ...(opts && /\bshadow\s*:\s*true/.test(opts) ? { shadow: true } : {}),
        // (an attribute is a string: a prop typed as an array or an object is a property only)
        attributes: api.props.filter((p) => !p.type || ATTRIBUTE.test(p.type)).map((p) => ({ name: kebab(p.name), fieldName: p.name, ...(p.description ? { description: p.description } : {}), ...(p.type ? { type: { text: p.type } } : {}), ...(p.default ? { default: p.default } : {}) })),
        members: api.props.map((p) => ({ kind: 'field', name: p.name, ...(p.description ? { description: p.description } : {}), ...(p.type ? { type: { text: p.type } } : {}), ...(p.default ? { default: p.default } : {}), ...(!p.optional && !p.default ? { required: true } : {}) })),
        events: api.events.map((e) => ({ name: e.name, type: { text: `CustomEvent<${e.detail}>` } })),
        ...(api.slots.length ? { slots: api.slots.map((x) => ({ name: x.name, ...(x.description ? { description: x.description } : {}) })) } : {}),
        ...(where !== file ? { source: { href: posix(relative(root, where)) } } : {}),
      })
      exports.push({ kind: 'custom-element-definition', name: tag, declaration: { name: className, module: posix(relative(root, file)) } })
    }
    modules.push({ kind: 'javascript-module', path: posix(relative(root, file)), declarations, exports })
  }
  return { $schema: CEM_SCHEMA, schemaVersion: '2.1.0', readme: '', modules }
}

/** a literal default's type, as TypeScript infers it (`0` → number), for an untyped prop */
const inferred = (/** @type {string | null} */ d) => (d == null ? null : /^-?\d/.test(d) ? 'number' : /^['"`]/.test(d) ? 'string' : /^(true|false)$/.test(d) ? 'boolean' : null)

/**
 * The Custom Elements Manifest of a federated remote (`qatjs federate`, B5): a Qat remote's
 * `define()` calls; a React or Angular remote's exposes, each the element the shell's bridge
 * defines (`<remote-expose>`, @qatjs/bridge-react's tagOf), its props and events as qat.federate.js
 * declares them, typed (and described) from the expose's source when there is one.
 * @param {string} root @param {any} cfg readFederation's @param {(file: string) => any} compiled
 */
export async function federationElements(root, cfg, compiled) {
  const manifest = await customElementsManifest(root, compiled)
  if (cfg.framework === 'qat') return manifest
  const kebabPath = (/** @type {string} */ p) => p.replace(/^\.\//, '').replace(/[A-Z]/g, (c, i) => (i ? '-' : '') + c.toLowerCase()).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
  for (const [key, e] of Object.entries(cfg.exposes ?? {})) {
    const decl = typeof e === 'string' ? { file: e } : e
    const tag = `${cfg.name}-${kebabPath(key)}`
    const className = tag.replace(/(^|-)(\w)/g, (_, __, c) => c.toUpperCase())
    // (the expose's source, when the remote has it: a React component's signature; an Angular build has none)
    const file = cfg.framework === 'react' ? join(root, decl.file) : null
    const source = file && existsSync(file) ? readFileSync(file, 'utf8') : null
    const fn = source && /\bexport\s+default\s+function\s+([A-Za-z_$][\w$]*)/.exec(source)?.[1]
    const api = source && fn ? await componentInterface(source, fn, { props: decl.props ?? [], emits: null }) : null
    const props = (decl.props ?? []).map((/** @type {string} */ n) => {
      const p = api?.props.find((x) => x.name === n)
      const type = p?.type ?? inferred(p?.default ?? null)
      // (`required`: typed without `?` and given no default — beyond the standard manifest, for qatjs federate check, D371)
      return { name: n, ...(p?.description ? { description: p.description } : {}), ...(type ? { type: { text: type } } : {}), ...(p?.default ? { default: p.default } : {}), ...(p && !p.optional && !p.default ? { required: true } : {}) }
    })
    manifest.modules.push({
      kind: 'javascript-module',
      path: posix(decl.file).replace(/^\.\//, ''),
      declarations: [
        {
          kind: 'class',
          name: className,
          tagName: tag,
          customElement: true,
          description: (api?.description ? api.description + ' ' : '') + `The ${key} expose of the ${cfg.name} remote (${cfg.framework}), defined in a Qat shell by @qatjs/bridge-${cfg.framework}.`,
          superclass: { name: 'HTMLElement' },
          attributes: props.filter((/** @type {any} */ p) => !p.type || ATTRIBUTE.test(p.type.text)).map((/** @type {any} */ p) => ({ name: kebab(p.name), fieldName: p.name, ...(p.description ? { description: p.description } : {}), ...(p.type ? { type: p.type } : {}), ...(p.default ? { default: p.default } : {}) })),
          members: props.map((/** @type {any} */ p) => ({ kind: 'field', ...p })),
          events: (decl.events ?? []).map((/** @type {string} */ n) => ({ name: n, type: { text: 'CustomEvent<unknown>' } })),
        },
      ],
      exports: [{ kind: 'custom-element-definition', name: tag, declaration: { name: className, module: posix(decl.file).replace(/^\.\//, '') } }],
    })
  }
  return manifest
}

/**
 * @param {{ root?: string, out?: string, sourcemap?: boolean | 'hidden', log?: ((s: string) => void) | null }} [o]
 */
export async function compressLib({ root = process.cwd(), out = 'dist', sourcemap = true, log = console.log } = {}) {
  const t0 = performance.now()
  root = resolve(root)
  const outDir = resolve(root, out)
  const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  const entry = ['src/index.ts', 'src/index.js', 'src/index.mjs', 'src/index.tsx'].map((f) => join(root, f)).find(existsSync)
  if (!entry) throw new Error(`qatjs compress --lib: ${root} has no src/index.ts or src/index.js (the library's entry)`)
  const deps = [...Object.keys(pkg.dependencies ?? {}), ...Object.keys(pkg.peerDependencies ?? {})]
  const external = (/** @type {string} */ id) => deps.some((d) => id === d || id.startsWith(d + '/'))
  const { compile } = await import('@qatjs/compiler')
  /** @type {Map<string, any>} */
  const compiledFiles = new Map()
  const compiled = (/** @type {string} */ file) => {
    if (!compiledFiles.has(file)) compiledFiles.set(file, compile(readFileSync(file, 'utf8'), { filename: file }))
    return compiledFiles.get(file)
  }
  /** @type {string[]} */
  const errors = []
  const plugin = {
    name: 'qat:lib',
    load(/** @type {string} */ id) {
      const file = id.split('?')[0]
      if (!existsSync(file) || file.includes('node_modules')) return null
      if (COMPONENT.test(file)) {
        // (its <style> registers itself: the consumer links no stylesheet)
        const r = compiled(file)
        for (const d of r.diagnostics.filter((/** @type {any} */ d) => d.severity === 'error')) errors.push(`${relative(root, file).replaceAll('\\', '/')}:${d.line}:${d.col} ${d.code} ${d.message}`)
        return { code: r.code || 'export {}', moduleType: 'js' }
      }
      if (/\.m?ts$/.test(file)) return { code: readFileSync(file, 'utf8'), moduleType: 'ts' }
      return null
    },
  }
  rmSync(outDir, { recursive: true, force: true })
  const { rolldown } = await import('rolldown')
  const { globPlugin } = await import('./glob.js')
  const bundle = await rolldown({ input: { index: entry }, cwd: root, external, plugins: [plugin, globPlugin({ root })], platform: 'browser', logLevel: 'silent' })
  if (errors.length) throw new Error('qatjs compress --lib:\n' + errors.join('\n'))
  const result = await bundle.write({ dir: outDir, format: 'esm', sourcemap: sourcemap === 'hidden' ? 'hidden' : !!sourcemap, entryFileNames: '[name].js', chunkFileNames: 'chunks/[name]-[hash].js' })
  await bundle.close()
  if (errors.length) throw new Error('qatjs compress --lib:\n' + errors.join('\n'))

  // declarations: every source's, under dist/types/, and dist/index.d.ts pointing at the entry's
  /** @type {string | null} */
  let types = null
  try {
    const { emitDeclarations } = await import('@qatjs/language')
    emitDeclarations(root, join(outDir, 'types'))
    const base = posix(relative(outDir, join(outDir, 'types', relative(root, entry)))).replace(/\.(m?[jt]sx?)$/, '')
    if (existsSync(join(outDir, base + '.d.ts'))) {
      const hasDefault = /\bexport\s+default\b|\bas\s+default\b/.test(readFileSync(entry, 'utf8'))
      writeFileSync(join(outDir, 'index.d.ts'), `export * from './${base}.js'\n${hasDefault ? `export { default } from './${base}.js'\n` : ''}`)
      types = 'index.d.ts'
    }
  } catch (e) {
    log?.(`  no declarations: ${/** @type {Error} */ (e).message.split('\n')[0]} (they need typescript)`)
  }

  // the Custom Elements Manifest
  const manifest = await customElementsManifest(root, compiled)
  mkdirSync(outDir, { recursive: true })
  writeFileSync(join(outDir, 'custom-elements.json'), JSON.stringify(manifest, null, 2) + '\n')
  const elements = manifest.modules.flatMap((m) => m.declarations.map((/** @type {any} */ d) => d.tagName))
  const chunks = result.output.filter((o) => o.type === 'chunk')
  const ms = performance.now() - t0
  log?.(`qatjs compress --lib → ${relative(root, outDir) || '.'}/ in ${(ms / 1000).toFixed(2)} s: ${chunks.length} chunk${chunks.length === 1 ? '' : 's'}${types ? ', declarations' : ''}, custom-elements.json (${elements.length} element${elements.length === 1 ? '' : 's'}: ${elements.join(', ') || 'no define() calls'})`)
  // (the package's own pointers are the author's to write: said, not changed)
  const want = { customElements: `${out}/custom-elements.json`, ...(types ? { types: `${out}/index.d.ts` } : {}) }
  const missing = Object.entries(want).filter(([k]) => !pkg[k])
  if (missing.length) log?.(`  package.json: add ${missing.map(([k, v]) => `"${k}": "${v}"`).join(', ')}`)
  return { outDir, ms, chunks: chunks.map((c) => c.fileName), types, elements, manifest }
}
