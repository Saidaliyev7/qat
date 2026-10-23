/**
 * Bundle facts (additions §6.2.1): what a module tells `qat compress` beyond its imports, read from
 * the source tree the compiler already has (a `.qx`/`.tsx` file's own, or a plain module's).
 *
 * - `calls`: every use of a function imported from a package (a bare specifier other than qat and
 *   @qat/*), with its constant arguments: what semantic shaking reads (`qat.shake.json`). A use
 *   that is not a call (passed as a value, a namespace used as an object, a spread) has
 *   `args: null`: the reader cannot follow it, so the library keeps everything it could reach;
 * - `messages`: each `t()`-shaped call (an imported `t`): its literal key, the static prefix of a
 *   template key, or neither (any key): what locale-split chunks read;
 * - `links`: each internal link — `href` with a literal or template value, `navigate`/`redirect`
 *   with one, and `to.<name>…()` from a route table: what audience builds check;
 * - `dynamic`: the specifiers of `import('…')` with a literal (edges the static imports miss).
 *
 * Positions are offsets in the source.
 */
import { parseSync } from 'oxc-parser'
import { type Node, type OxcOptions, RAW, walk } from './ast'
import { isTsx } from './tsx'
import { parse } from './ast'
import { scan } from './scan'

/** a constant argument (`undefined` stands for one not written) */
export type Constant = { value: string | number | boolean | null | undefined }

export interface CallFact {
  /** the package specifier, as imported ('tiny-date', 'tiny-date/sub') */
  spec: string
  /** the export used ('default', a name, or '*' for a namespace used as a value) */
  name: string
  /** per argument: its constant value, or null when it is not a constant; null: not a call */
  args: (Constant | null)[] | null
  start: number
  end: number
}

export interface MessageFact {
  /** the literal key (null: not a literal) */
  key: string | null
  /** a template key's static prefix (`t(\`nav.${x}\`)` → 'nav.'); absent: none */
  prefix?: string
  /** the default text, `t('checkout.title', 'Ödəniş')` (qat i18n extract writes it) */
  fallback?: string
  start: number
  end: number
}

export interface LinkFact {
  /** the URL, with each dynamic part as `\u0000` (null for `to.…()` links) */
  url: string | null
  /** `to.users.detail(…)`: ['users', 'detail'] */
  to?: string[]
  start: number
  end: number
}

export interface BundleFacts {
  calls: CallFact[]
  messages: MessageFact[]
  links: LinkFact[]
  dynamic: string[]
}

const isPackage = (s: string) => !/^[./]/.test(s) && !/^[a-z]+:/i.test(s) && s !== 'qat' && !s.startsWith('qat/') && !s.startsWith('@qat/')
const isRoutes = (s: string) => /(^|\/)routes(\.[jt]s)?$/.test(s)
const ROUTER_LINKS = new Set(['navigate', 'redirect'])

function constant(n: Node | undefined): Constant | null {
  if (!n) return { value: undefined }
  if (n.type === 'Literal') return n.value instanceof RegExp || typeof n.value === 'bigint' ? null : { value: n.value }
  if (n.type === 'TemplateLiteral' && !n.expressions.length) return { value: n.quasis.map((q: Node) => q.value.cooked).join('') }
  if (n.type === 'UnaryExpression' && n.operator === '-' && n.argument.type === 'Literal' && typeof n.argument.value === 'number') return { value: -n.argument.value }
  if (n.type === 'Identifier' && n.name === 'undefined') return { value: undefined }
  return null
}

/** a string or template: the URL with `\u0000` for each dynamic part (null: neither) */
function urlOf(n: Node | undefined): string | null {
  while (n?.type === 'JSXExpressionContainer' || n?.type === 'ParenthesizedExpression' || n?.type === 'TSAsExpression') n = n.expression
  if (n?.type === 'Literal' && typeof n.value === 'string') return n.value
  if (n?.type === 'TemplateLiteral') return n.quasis.map((q: Node) => q.value.cooked ?? q.value.raw).join('\u0000')
  return null
}

/** the facts of a parsed program (a compile's, or a plain module's) */
export function bundleFacts(program: Node): BundleFacts {
  const calls: CallFact[] = []
  const messages: MessageFact[] = []
  const links: LinkFact[] = []
  const dynamic: string[] = []
  /** local name → what it is bound to */
  const bound = new Map<string, { spec: string; name: string }>()
  for (const s of program.body as Node[]) {
    if (s.type !== 'ImportDeclaration' || s.importKind === 'type') continue
    for (const x of s.specifiers as Node[]) {
      if (x.importKind === 'type') continue
      const name = x.type === 'ImportDefaultSpecifier' ? 'default' : x.type === 'ImportNamespaceSpecifier' ? '*' : (x.imported.name ?? x.imported.value)
      bound.set(x.local.name, { spec: String(s.source.value), name })
    }
  }
  // re-exports of a package: the reader cannot see what the importer does with them
  for (const s of program.body as Node[])
    if ((s.type === 'ExportAllDeclaration' || (s.type === 'ExportNamedDeclaration' && s.source)) && s.exportKind !== 'type' && isPackage(String(s.source.value)))
      calls.push({ spec: String(s.source.value), name: '*', args: null, start: s.start, end: s.end })

  const argsOf = (call: Node) => (call.arguments.some((a: Node) => a.type === 'SpreadElement') ? null : call.arguments.map((a: Node) => constant(a)))
  /** `to.a.b(…)` → ['a', 'b'] when `to` comes from a route table */
  const toChain = (callee: Node): string[] | null => {
    const names: string[] = []
    let n = callee
    while (n.type === 'MemberExpression' && !n.computed) names.unshift(n.property.name), (n = n.object)
    // (compiled code reads an import as u(to); the source as `to`)
    if (n.type === 'CallExpression' && n.callee.type === 'Identifier' && n.callee.name === 'u' && n.arguments.length === 1) n = n.arguments[0]
    const b = n.type === 'Identifier' ? bound.get(n.name) : undefined
    return b && b.name === 'to' && isRoutes(b.spec) && names.length ? names : null
  }

  walk(program, (n, parent) => {
    if (n.type === 'ImportDeclaration' || (n.type === 'ExportNamedDeclaration' && n.source) || n.type === 'ExportAllDeclaration') return false
    if (n.type === 'ImportExpression') {
      const s = urlOf(n.source)
      if (s !== null && !s.includes('\u0000')) {
        if (isPackage(s)) calls.push({ spec: s, name: '*', args: null, start: n.start, end: n.end })
        else dynamic.push(s)
      }
    }
    if (n.type === 'CallExpression') {
      const c = n.callee
      // require('pkg') in a module the bundle converts: a use the reader cannot follow
      if (c.type === 'Identifier' && c.name === 'require' && !bound.has('require')) {
        const s = urlOf(n.arguments[0])
        if (s !== null && isPackage(s)) calls.push({ spec: s, name: '*', args: null, start: n.start, end: n.end })
      }
      if (c.type === 'Identifier' && c.name === 't' && bound.has('t')) {
        const k = n.arguments[0]
        const url = urlOf(k)
        const d = n.arguments[1]
        const fallback = d?.type === 'Literal' && typeof d.value === 'string' ? { fallback: d.value } : {}
        if (url !== null && !url.includes('\u0000')) messages.push({ key: url, ...fallback, start: n.start, end: n.end })
        else if (url !== null) messages.push({ key: null, prefix: url.slice(0, url.indexOf('\u0000')), start: n.start, end: n.end })
        else messages.push({ key: null, start: n.start, end: n.end })
      }
      if (c.type === 'Identifier' && ROUTER_LINKS.has(c.name) && bound.get(c.name)?.spec === '@qat/router') {
        const url = urlOf(n.arguments[0])
        if (url !== null && url.startsWith('/')) links.push({ url, start: n.arguments[0].start, end: n.arguments[0].end })
      }
      const chain = c.type === 'MemberExpression' ? toChain(c) : null
      if (chain) links.push({ url: null, to: chain, start: n.start, end: n.end })
    }
    if (n.type === 'JSXAttribute' && n.name.type === 'JSXIdentifier' && n.name.name === 'href') {
      const url = urlOf(n.value)
      if (url !== null && url.startsWith('/') && !url.startsWith('//')) links.push({ url, start: n.value.start, end: n.value.end })
    }
    if (n.type === 'Identifier' && bound.has(n.name)) {
      const b = bound.get(n.name)!
      if (!isPackage(b.spec)) return
      const p = parent
      if (p?.type === 'MemberExpression' && p.property === n && !p.computed) return
      if (p?.type === 'Property' && p.key === n && !p.computed && !p.shorthand) return
      if (p?.type === 'CallExpression' && p.callee === n) return void calls.push({ spec: b.spec, name: b.name, args: argsOf(p), start: p.start, end: p.end })
      // a namespace's member: `d.format(…)` is a call of `format`
      if (b.name === '*' && p?.type === 'MemberExpression' && p.object === n && !p.computed) return
      calls.push({ spec: b.spec, name: b.name, args: null, start: n.start, end: n.end })
    }
    if (n.type === 'MemberExpression' && !n.computed && n.object.type === 'Identifier' && bound.get(n.object.name)?.name === '*' && isPackage(bound.get(n.object.name)!.spec)) {
      const b = bound.get(n.object.name)!
      const call = parent?.type === 'CallExpression' && parent.callee === n ? parent : null
      calls.push({ spec: b.spec, name: n.property.name, args: call ? argsOf(call) : null, start: (call ?? n).start, end: (call ?? n).end })
    }
  })
  return { calls, messages, links, dynamic }
}

/** the facts of any module by its file name (`.qx`, `.tsx`, `.js`, `.ts`); null if it does not parse */
export function moduleBundleFacts(file: string, source: string): BundleFacts | null {
  let program: Node | null = null
  if (/\.(qx|[jt]sx)$/.test(file) || /\.qx\.[jt]s$/.test(file)) {
    const tsx = isTsx(file)
    const scanned = tsx ? { code: source, blocks: new Map(), styles: [], modifiers: new Map(), diagnostics: [], rootBlocks: new Set<Node>() } : scan(source, file)
    if (scanned.diagnostics.some((d) => d.severity === 'error')) return null
    const parsed = parse(source, scanned as any, file)
    program = parsed.diagnostics.length ? null : parsed.program
  } else {
    const r = parseSync(file, source, { lang: /\.tsx?$/.test(file) ? 'ts' : 'js', experimentalRawTransfer: RAW } as OxcOptions)
    program = r.errors.length ? null : (r.program as unknown as Node)
  }
  return program ? bundleFacts(program) : null
}
