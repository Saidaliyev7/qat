/**
 * Script transforms (SPEC §2, §3): components and props, macros, reference rewriting (reads,
 * writes, `u()`), lints, and TypeScript erasure of the common constructs.
 */
import { type Node, walk } from './ast'
import { type ComponentMeta, Ctx, ENTRY, type MacroIR, NOT_AVAILABLE, RESERVED_SET } from './context'
import { hash } from './css'
import { type FixSpec, phrase } from './diagnostics'
import { type Code, type Printer, gen } from './printer'
import { type Binding, patternIds } from './scope'
import { keyTest, parseMods } from './events'
import { analyzeChain } from './incremental'
import { isVirtualCall } from './virtual'

/** globals an invariant may read: values, not the outside world (`document`, `localStorage` are not) */
const INVARIANT_GLOBALS = new Set(['undefined', 'NaN', 'Infinity', 'Math', 'Number', 'String', 'Boolean', 'Array', 'Object', 'JSON', 'Date', 'now'])
/** [line, col], 1-based */
const lineColOf = (src: string, at: number): [number, number] => {
  const before = src.slice(0, at)
  const nl = before.lastIndexOf('\n')
  return [before.split('\n').length, at - nl]
}

const FN = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression'])
const DECL_MACROS = new Set(['state', 'shallow', 'derived', 'load', 'emits'])
/** macros whose first argument is a reactive region (B1): signals read there are read as values */
const REACTIVE_ARG = new Set(['derived', 'effect', 'watch', 'load'])
const KNOWN_PURE_CALLEES = new Set(['String', 'Number', 'Boolean', 'structuredClone', 'encodeURIComponent', 'decodeURIComponent', 'parseInt', 'parseFloat', 'isNaN', 'isFinite'])
const KNOWN_PURE_OBJECTS = new Set(['console', 'JSON', 'Math', 'Array', 'Object', 'Number', 'String', 'Date', 'Intl'])
const IMPURE_CALLEES = new Set(['fetch', 'alert', 'confirm', 'prompt', 'setTimeout', 'setInterval', 'requestAnimationFrame', 'queueMicrotask'])
/** globals that exist only in a browser: a static() that reads one cannot run at build */
const RUNTIME_ONLY = new Set(['window', 'document', 'navigator', 'location', 'localStorage', 'sessionStorage', 'fetch', 'XMLHttpRequest', 'indexedDB', 'history', 'screen', 'alert', 'requestAnimationFrame', 'matchMedia'])
const IMPURE_OBJECTS = new Set(['console', 'localStorage', 'sessionStorage', 'document', 'window', 'navigator', 'history', 'location'])

export interface ComponentInfo {
  fn: Node
  meta: ComponentMeta
  /** name of the props parameter in the output (created on demand) */
  props: string | null
  /** statements to insert at the start of the body */
  prelude: string[]
}

export function transformScript(ctx: Ctx): Map<Node, ComponentInfo> {
  const { printer: p, info } = ctx
  const parent = (n: Node) => p.parentOf(n)
  /** the macro `id` names: an unbound reserved global in `.qx`, a compile-target import in `.tsx` */
  const macroName = (id: Node): string | null => {
    const t = id?.type === 'Identifier' ? ctx.target(id) : null
    return t && RESERVED_SET.has(t) ? t : null
  }
  const isMacro = (id: Node, name?: string) => {
    const m = macroName(id)
    return !!m && (!name || m === name)
  }
  const tsx = !!ctx.tsx
  /** `x`, or the `x!`, `x as T`, `(x)` it stands in: what an assignment has on its left for `x! += 1`, `(x as number) = 5` */
  const bare = (r: Node): Node => {
    let n = r
    for (let up = parent(n); up && (TS_EXPR.has(up.type) || up.type === 'ParenthesizedExpression') && up.expression === n; up = parent(n)) n = up
    return n
  }
  /** the assignment or the `++`/`--` that writes the name `r` */
  const writeOf = (r: Node): Node | null => {
    const t = bare(r)
    const up = parent(t)
    return up && ((up.type === 'AssignmentExpression' && up.left === t) || up.type === 'UpdateExpression') ? up : null
  }
  /**
   * `r` heads what `new` constructs — `new x()`, `new x.Foo()`: a read that is a call there would
   * be taken for the constructor (`new x().Foo()` constructs `x`), so it goes in parentheses
   */
  function newHead(r: Node): boolean {
    let n = r
    for (let up = parent(n); up; n = up, up = parent(n)) {
      if (up.type === 'NewExpression') return up.callee === n
      if (!((up.type === 'MemberExpression' && up.object === n) || (TS_EXPR.has(up.type) && up.expression === n))) return false
    }
    return false
  }
  const inCall = (r: Node, name: string) => {
    for (let x = parent(r); x; x = parent(x)) if (x.type === 'CallExpression' && (isMacro(x.callee, name) || (x.callee.type === 'Identifier' && x.callee.name === name && name === 'store'))) return true
    return false
  }
  /** `r` written, or handed on as the signal it is, by other than an assignment: a pattern, a loop's head, `bind:`, `ref`, `expose`, `store` */
  const writtenElsewhere = (r: Node, par: Node): boolean => {
    if (/^(ArrayPattern|ObjectPattern|RestElement)$/.test(par.type) || (par.type === 'AssignmentPattern' && par.left === r) || (par.type === 'Property' && parent(par)?.type === 'ObjectPattern')) return true
    if (/^For(Of|In)Statement$/.test(par.type) && par.left === r) return true
    if (par.type === 'JSXExpressionContainer') {
      const attr = parent(par)
      if (attr?.type === 'JSXAttribute' && ((attr.name.type === 'JSXNamespacedName' && attr.name.namespace.name === 'bind') || attr.name.name === 'ref')) return true
    }
    if (par.type === 'CallExpression' && par.arguments.includes(r) && isMacro(par.callee, 'ref')) return true
    return inCall(r, 'expose') || inCall(r, 'store')
  }
  /**
   * A state that only ever holds a number, seen from its module alone: it starts as one (a number
   * written there, or `state<number>`), it is not exported or handed on, and every write gives one —
   * `++`, `-=`, `*=`, …, or `=`/`+=` of what is a number by its shape. Then `x++` is `x + 1`;
   * for any other state it is JavaScript's `++` (a BigInt, a string from an input).
   */
  function onlyNumber(b: Binding): boolean {
    const d = b.decl as Node
    const call = b.init
    if (tsx || d?.type !== 'VariableDeclarator' || call?.type !== 'CallExpression') return false
    const stmt = parent(d)
    if (stmt && parent(stmt)?.type === 'ExportNamedDeclaration') return false
    const typed = (call.typeArguments?.params?.length === 1 && call.typeArguments.params[0].type === 'TSNumberKeyword') || d.id.typeAnnotation?.typeAnnotation?.type === 'TSNumberKeyword'
    const num = (e: Node): boolean => {
      switch (e.type) {
        case 'Literal':
          return typeof e.value === 'number'
        case 'ParenthesizedExpression':
          return num(e.expression)
        case 'Identifier':
          return info.refs.get(e) === b
        case 'UnaryExpression':
          return e.operator === '+' || ((e.operator === '-' || e.operator === '~') && num(e.argument))
        case 'BinaryExpression':
          return /^([-+*/%&|^]|\*\*|<<|>>>?)$/.test(e.operator) && num(e.left) && num(e.right)
        case 'ConditionalExpression':
          return num(e.consequent) && num(e.alternate)
      }
      return false
    }
    const init = call.arguments[0] as Node | undefined
    if (!typed && !(init && num(init))) return false
    for (const r of b.references) {
      const par = parent(r)
      if (!par) continue
      if (par.type === 'ExportSpecifier') return false
      const w = writeOf(r)
      if (w) {
        // (`-=`, `*=`, `**=`, `<<=`, …: a number stays one, or it throws)
        if (w.type === 'AssignmentExpression' && /^(=|\+=|\|\|=|&&=|\?\?=)$/.test(w.operator) && !typed && !num(w.right)) return false
        continue
      }
      if (writtenElsewhere(r, par)) return false
    }
    return true
  }
  /** `import { invariant } from '@qatjs/core/invariant'`: the macro itself (9c B6) */
  function isInvariantImport(b: Binding | null | undefined): boolean {
    if (!b || b.kind !== 'import' || b.decl.type !== 'ImportDeclaration' || b.decl.source.value !== '@qatjs/core/invariant') return false
    const sp = b.decl.specifiers.find((x: Node) => x.local === b.id)
    return sp?.type === 'ImportSpecifier' && (sp.imported.name ?? sp.imported.value) === 'invariant'
  }
  /** a call of `invariant`: the reserved name in .qx, or its import from @qatjs/core/invariant in either */
  const isInvariant = (callee: Node) => {
    if (callee.type !== 'Identifier') return false
    const b = info.refs.get(callee)
    return b === null ? !tsx && callee.name === 'invariant' : isInvariantImport(b)
  }
  /** (refTargets' cache) */
  let refsOf: Set<Binding> | null = null

  // ---------------------------------------------------------------- the macros as data (the IR, stage 4: D350)
  /**
   * What a macro's site becomes, as data: a declaration (`state`, `derived`, `load`, `emits`), a
   * call (`effect`, `watch`, `mount`, …), a read or a write of a reactive name. The passes below
   * decide — from the source alone, saying what is wrong — and hand each site here; `emitMacro` is
   * the one place a site becomes text. The data names no import and no variable of the output:
   * those are the emitter's.
   */
  type MacroOp =
    /** a state nobody writes: its initial value, a plain constant (10a (a)) */
    | { do: 'constState'; b: Binding; call: Node; init: Node | undefined }
    | { do: 'state'; b: Binding; call: Node; init: Node | undefined; deep: boolean; empty: boolean; tag: string; where: 'module' | 'component' | 'nested' }
    /**
     * `how`: a computed; its body where its one reader stands (D281); a collection chain in delta
     * mode (10b B6); nothing (its argument was refused). `explicit`: .tsx — the function is written.
     */
    | { do: 'derived'; b: Binding; call: Node; expr: Node | null; how: 'computed' | 'inline' | 'incremental' | 'none'; explicit: boolean; fn?: Node; options?: boolean; inline?: Inline; chain?: Chain }
    /** `named`: a dev or recording build names the load; `live`: the server keeps it current */
    | { do: 'load'; b: Binding; call: Node; args: Node[]; live: boolean; named: boolean }
    | { do: 'emits'; b: Binding; call: Node; comp: ComponentInfo }
    /** a macro that is a function of the runtime: `to`, from the core or from an entry of its own; `always`: under another name in .qx too */
    | { do: 'call'; macro: string; n: Node; to: string; from: 'core' | 'deep'; always: boolean }
    | { do: 'watch'; n: Node; args: Node[] }
    | { do: 'idle'; n: Node; arg: Node }
    | { do: 'ref'; n: Node; name: string }
    | { do: 'expose'; n: Node; arg: Node; comp: ComponentInfo }
    | { do: 'emit'; n: Node; b: Binding; event: Node | undefined; payload: Node[]; options: Node | undefined }
    /** a reactive name read: `shorthand`, the `{ x }` it stands in */
    | { do: 'read'; id: Node; b: Binding; shorthand: Node | null }
    /** a load's `loading`, `data` or `error`, read */
    | { do: 'loadField'; id: Node; member: Node }
    /** .tsx: a state nobody writes, read as `x()` */
    | { do: 'constRead'; id: Node; call: Node }
    /** `x++`, `x--`: `value` — what the expression gives: nothing (a statement), the new value, the old one */
    | { do: 'update'; id: Node; b: Binding; expr: Node; value: 'none' | 'new' | 'old'; number: boolean }
    /** `x = v`, `x += v`, `x ||= v`: `deep` — what is written goes through deep() */
    | { do: 'assign'; id: Node; b: Binding; expr: Node; deep: boolean }
    /** .tsx: `x.set(fn)` is `x.update(fn)` */
    | { do: 'updater'; id: Node; b: Binding; property: Node }
    /** .tsx: a deep state's written value goes through deep() */
    | { do: 'deepWrite'; id: Node; b: Binding; call: Node; arg: Node; updater: boolean }
    /** a name that may hold a signal someone else made, read through `u()` */
    | { do: 'unwrap'; id: Node; shorthand: Node | null }
  type Inline = { stmt: Node; read: Node }
  type Chain = { source: Node; stages: [number, Node][]; end: { kind: number; fn?: Node; init?: Node; inverse?: unknown } | null | undefined; line: number }
  const macro = (op: MacroOp) => {
    if (ctx.options.ir) ctx.macros.push(describeMacro(op))
    emitMacro(op)
  }

  /** a site as the IR shows it */
  function describeMacro(op: MacroOp): MacroIR {
    const at = (n: Node) => {
      const [line, col] = lineColOf(ctx.src, n.start)
      return { line, col }
    }
    switch (op.do) {
      case 'constState':
        return { kind: 'state', name: op.b.name, form: 'constant', ...at(op.call) }
      case 'state':
        return { kind: 'state', name: op.b.name, form: op.deep ? 'deep' : 'signal', ...at(op.call) }
      case 'derived':
        return { kind: 'derived', name: op.b.name, form: op.how, ...at(op.call) }
      case 'load':
        return { kind: 'load', name: op.b.name, form: op.live ? 'live' : 'load', ...at(op.call) }
      case 'emits':
        return { kind: 'emits', name: op.b.name, ...at(op.call) }
      case 'call':
        return { kind: op.macro, ...at(op.n) }
      case 'watch':
      case 'idle':
      case 'expose':
        return { kind: op.do, ...at(op.n) }
      case 'ref':
        return { kind: 'ref', name: op.name, ...at(op.n) }
      case 'emit':
        return { kind: 'emit', name: op.b.name, ...at(op.n) }
      case 'read':
        return { kind: 'read', name: op.b.name, ...at(op.id) }
      case 'loadField':
        return { kind: 'read', name: op.id.name, form: op.member.property.name, ...at(op.id) }
      case 'constRead':
        return { kind: 'read', name: op.id.name, form: 'constant', ...at(op.id) }
      case 'update':
      case 'assign':
      case 'updater':
      case 'deepWrite':
        return { kind: 'write', name: op.b.name, form: op.do === 'deepWrite' || (op.do === 'assign' && op.deep) ? 'deep' : op.do === 'assign' ? 'set' : 'update', ...at(op.id) }
      case 'unwrap':
        return { kind: 'unwrap', name: op.id.name, ...at(op.id) }
    }
  }

  /** the text of a macro's site, from its data alone */
  function emitMacro(op: MacroOp): void {
    switch (op.do) {
      case 'constState': {
        const { call, init } = op
        p.replace(call, (pr) => (init ? pr.print(init) : [gen('undefined', call.start)]))
        return
      }
      case 'state': {
        const { call, init, deep, empty, where, tag } = op
        const signal = ctx.core('signal')
        // dev (B10): state is kept across hot swaps by name and initializer kind
        const hot = ctx.instrumented && where !== 'nested' ? ctx.hot() : null
        p.replace(call, (pr) => {
          const make: Code = !init
            ? [gen(signal + '()', call.start)]
            : deep && !empty
              ? [gen(`${signal}(${ctx.use(ENTRY.deep, 'deep')}(`, call.start), ...pr.print(init), gen('))', call.end)]
              : [gen(signal + '(', call.start), ...pr.print(init), gen(')', call.end)]
          if (!hot) return make
          const key = where === 'module' ? `${ctx.fileRef}, ` : ''
          return [gen(`${hot}.${where === 'module' ? 'm' : 's'}(${key}${JSON.stringify(op.b.name)}, ${JSON.stringify(tag)}, () => `, call.start), ...make, gen(')', call.end)]
        })
        return
      }
      case 'derived': {
        const { call, b } = op
        const expr = op.expr!
        const computed = op.explicit ? '' : ctx.core('computed')
        if (op.how === 'none') return
        if (op.how === 'incremental') {
          const { source, stages, end, line } = op.chain!
          const fn = ctx.use(ENTRY.delta, 'incremental')
          const where = ctx.instrumented || ctx.options.dev ? `, ${JSON.stringify(`${ctx.options.record ?? ctx.file}:${line} ${b.name}`)}` : ''
          p.replace(call, (pr) => {
            const out: Code = [gen(`${fn}(() => `, call.start), ...pr.print(source), gen(', [', source.end)]
            stages.forEach(([kind, f], i) => out.push(gen(`${i ? ', ' : ''}[${kind}, `, f.start), ...pr.print(f), gen(']', f.end)))
            out.push(gen('], ', expr.end))
            if (!end) out.push(gen('null', expr.end))
            else {
              out.push(gen(`[${end.kind}`, expr.end))
              if (end.fn) out.push(gen(', ', end.fn.start), ...pr.print(end.fn))
              if (end.init) out.push(gen(', ', end.init.start), ...pr.print(end.init))
              if (end.kind === 1) out.push(gen(`, ${end.inverse}`, expr.end))
              out.push(gen(']', expr.end))
            }
            out.push(gen(`${where})`, call.end))
            return out
          })
          return
        }
        if (op.how === 'inline') {
          const { stmt, read } = op.inline!
          p.replace(stmt, '')
          p.replace(read, (pr) => [gen('(', read.start), ...pr.print(expr), gen(')', read.end)])
          return
        }
        if (!op.explicit) p.replace(call, (pr) => [gen(computed + '(() => ', call.start), ...body(pr.print(expr), expr.start), gen(')', call.end)])
        // (.tsx — its options, read: the computed takes the function alone, as .qx's)
        else if (op.options) p.replace(call, (pr) => [gen(ctx.core('computed') + '(', call.start), ...pr.print(op.fn!), gen(')', call.end)])
        else p.replace(call.callee, ctx.core('computed'))
        return
      }
      case 'load': {
        const { call, args } = op
        let createLoad = ctx.use(ENTRY.load, 'createLoad')
        // (12 B2, D313: `{ live: true }` — the server keeps it current: `live(createLoad, fn, options)`,
        // subscribed to its key, which names what the server pushes)
        if (op.live) createLoad = `${ctx.use('@qatjs/core/live', 'live')}.bind(null, ${createLoad})`
        // (D365: a value the server shares between requests is known by where its load is
        // written — `at`, this file and the call's place in it — not by its position among the
        // page's loads. A `key`, where there is one, comes before it on the server)
        const c = args[1]?.properties?.find((x: Node) => x.key?.name === 'cache')
        if (c && c.value.value !== 'user') p.replace(c, (pr) => [gen(`at: "${hash((ctx.options.scopeKey ?? ctx.file) + call.start)}", `, c.start), ...pr.slice(c.start, c.end, c)])
        // dev and recording builds (§6.3): the load is named, `hot.l("reviews", createLoad, fn, options)`
        if (op.named) p.replace(call, (pr) => [gen(`${ctx.hot()}.l(${JSON.stringify(op.b.name)}, ${createLoad}, `, call.start), ...args.flatMap((a, i) => [...(i ? [gen(', ', a.start)] : []), ...pr.print(a)]), gen(')', call.end)])
        else if (op.live) {
          const create = ctx.use(ENTRY.load, 'createLoad')
          p.replace(call.callee, ctx.use('@qatjs/core/live', 'live'))
          p.replace(args[0], (pr) => [gen(create + ', ', args[0].start), ...pr.slice(args[0].start, args[0].end, args[0])])
        } else p.replace(call.callee, createLoad)
        return
      }
      case 'emits': {
        const props = propsName(op.comp)
        p.replace(op.call, `(type, args, options) => ${props}['on:' + type]?.apply(options, args)`)
        return
      }
      case 'call': {
        const callee = op.n.callee as Node
        const local = op.from === 'deep' ? ctx.use(ENTRY.deep, op.to) : ctx.core(op.to)
        // (in .tsx the callee is the user's import, maybe aliased: pointed at the runtime name)
        if (op.always || (tsx && callee.name !== local)) p.replace(callee, local)
        return
      }
      case 'watch': {
        const { n, args } = op
        // with options ({ debounce, throttle }) the wrapper in @qatjs/core/schedule; the core's otherwise
        const w = args.length === 3 ? ctx.use(ENTRY.schedule, 'watch') : ctx.core('watch')
        if (tsx) {
          if (n.callee.name !== w) p.replace(n.callee, w)
          return
        }
        p.replace(n, (pr) => [
          gen(w + '(() => ', n.start),
          ...body(pr.print(args[0]), args[0].start),
          gen(', ', args[0].end),
          ...pr.print(args[1]),
          ...(args[2] ? [gen(', ', args[1].end), ...pr.print(args[2])] : []),
          gen(')', n.end),
        ])
        return
      }
      case 'idle': {
        const { n, arg } = op
        const onMount = ctx.core('onMount')
        // (Safari has no requestIdleCallback: a timeout there, as the runtime's scheduler does)
        p.replace(n, (pr) => [gen(onMount + '(() => (globalThis.requestIdleCallback ?? setTimeout)(', n.start), ...pr.print(arg), gen('))', n.end)])
        return
      }
      case 'ref':
        p.replace(op.n, op.name)
        return
      case 'expose': {
        const { n, arg } = op
        const props = propsName(op.comp)
        p.replace(n, (pr) => [gen(props + '.ref?.(', n.start), ...pr.print(arg), gen(')', n.end)])
        return
      }
      case 'emit': {
        const { n, b, event: ev, payload, options } = op
        p.replace(n, (pr) => {
          const out: Code = [gen(b.name + '(', n.start)]
          if (ev) out.push(...pr.print(ev))
          out.push(gen(', [', ev ? ev.end : n.start))
          payload.forEach((a, i) => {
            if (i) out.push(gen(', ', a.start))
            out.push(...pr.print(a))
          })
          out.push(gen(']', n.end))
          if (options) out.push(gen(', ', options.start), ...pr.print(options))
          out.push(gen(')', n.end))
          return out
        })
        return
      }
      case 'read': {
        const { id, b, shorthand } = op
        if (shorthand) p.replace(shorthand, () => [gen(`${id.name}: ${ctx.read(b)}`, shorthand.start)])
        else
          p.replace(id, () => {
            const read = ctx.read(b)
            return [gen(read.endsWith('()') && newHead(id) ? `(${read})` : read, id.start)]
          })
        return
      }
      case 'loadField':
        p.replace(op.member, `${op.id.name}.${op.member.property.name}()`)
        return
      case 'constRead':
        p.replace(op.call, op.id.name)
        return
      case 'update': {
        const { expr } = op
        const x = op.id.name
        const sign = expr.operator === '++' ? '+' : '-'
        // (the arrows' own names, never the state's: its `set` is called inside one)
        const [v, o] = x === 'v' || x === 'o' ? ['a', 'b'] : ['v', 'o']
        // a state that only ever holds a number: `+ 1` is what `++` does to it
        if (op.number) {
          const set = `${x}.set(${x}() ${sign} 1)`
          // (`x++` as a value is the number it held — read once: taking 1 back off the new one is another number for 0.1, for 2 ** 53)
          p.replace(expr, op.value === 'none' ? set : op.value === 'new' ? `(${set}, ${x}())` : `((${v}) => (${x}.set(${v} ${sign} 1), ${v}))(${x}())`)
          return
        }
        // any other: JavaScript's own `++` on what it holds — a BigInt stays one (`1n + 1` throws),
        // a string becomes a number (`'5' + 1` is '51'); as a value, `x++` is the number it was
        p.replace(expr, op.value === 'old' ? `((${v}, ${o} = ${v}${expr.operator}) => (${x}.set(${v}), ${o}))(${x}())` : `${x}.set(((${v}) => ${expr.operator}${v})(${x}()))`)
        return
      }
      case 'assign': {
        const { expr } = op
        const x = op.id.name
        const right = expr.right as Node
        const wrap = (v: Code): Code => (op.deep ? [gen(ctx.use(ENTRY.deep, 'deep') + '(', expr.start), ...v, gen(')', expr.end)] : v)
        const sign = expr.operator as string
        p.replace(expr, (pr) => {
          const v = pr.print(right)
          if (sign === '=') return [gen(`${x}.set(`, expr.start), ...wrap(v), gen(')', expr.end)]
          if (sign === '||=' || sign === '&&=' || sign === '??=') return [gen(`${x}() ${sign.slice(0, -1)} ${x}.set(`, expr.start), ...wrap(v), gen(')', expr.end)]
          return [gen(`${x}.set(${x}() ${sign.slice(0, -1)} (`, expr.start), ...v, gen('))', expr.end)]
        })
        return
      }
      case 'updater':
        p.replace(op.property, 'update')
        return
      case 'deepWrite': {
        const { call, arg, updater } = op
        const deep = ctx.use(ENTRY.deep, 'deep')
        // the call is replaced (not the argument, which may carry its own rewrite, e.g. a prop read)
        const [open, close] = updater ? [`((${updater && ctx.uid('v')}) => ${deep}((`, ''] : [`(${deep}(`, '))']
        const v = open.slice(2, open.indexOf(')'))
        p.replace(call, (pr) => [...pr.print(call.callee), gen(open, arg.start), ...pr.print(arg), gen(updater ? `)(${v})))` : close, arg.end)])
        return
      }
      case 'unwrap': {
        const { id, shorthand } = op
        const u = ctx.core('u')
        if (shorthand) p.replace(shorthand, `${id.name}: ${u}(${id.name})`)
        else p.replace(id, newHead(id) ? `(${u}(${id.name}))` : `${u}(${id.name})`)
        return
      }
    }
  }

  // ---------------------------------------------------------------- reserved names (B5)
  for (const b of info.bindings) {
    // .tsx files are plain TypeScript: the names are ordinary there
    if (tsx || !RESERVED_SET.has(b.name)) continue
    if (b.name === 'emit' && b.init?.type === 'CallExpression' && isMacro(b.init.callee, 'emits')) continue
    if (isInvariantImport(b)) continue
    const how = b.kind === 'import' ? 'imported' : b.kind === 'param' || b.kind === 'catch' || b.kind === 'catch-param' ? 'used as a parameter name' : 'declared'
    const fixes: FixSpec[] = []
    if (b.kind === 'import') {
      const spec = b.decl.specifiers.find((s: Node) => s.local === b.id)
      const source = String(b.decl.source.value)
      const alias = b.name + source.replace(/^.*\//, '').replace(/(^|[^a-zA-Z0-9]+)([a-zA-Z0-9])/g, (_: string, __: string, c: string) => c.toUpperCase())
      if (spec?.type === 'ImportSpecifier' && spec.imported.start === spec.local.start)
        fixes.push({ message: `import it as \`${alias}\``, edits: [{ start: spec.local.start, end: spec.local.end, text: `${b.name} as ${alias}` }] })
    } else {
      const alias = 'my' + b.name[0].toUpperCase() + b.name.slice(1)
      fixes.push({ message: `rename to \`${alias}\``, edits: [b.id, ...b.references].map((r) => ({ start: r.start, end: r.end, text: alias })) })
    }
    ctx.error('QX-RESERVED', b.id, { name: b.name, how }, fixes)
  }

  // a name declared twice in one scope: the output would not load (a SyntaxError in the browser)
  for (const id of ctx.info.redeclared) ctx.error('QX-REDECLARED', id, { name: id.name })

  // ---------------------------------------------------------------- secondary entry points (D2)
  const AUTO = new Set<string>([ENTRY.deep, ENTRY.collections, ENTRY.boundary, ENTRY.transition, ENTRY.element, ENTRY.props, ENTRY.portal, ENTRY.dynamic, ENTRY.style, ENTRY.schedule])
  for (const s of ctx.program.body as Node[])
    if (s.type === 'ImportDeclaration' && AUTO.has(String(s.source.value)))
      ctx.error('QX-ENTRY-IMPORT', s, { entry: String(s.source.value) }, [{ message: 'remove the import', edits: [{ start: s.start, end: s.end, text: '' }] }])
  // define() is a compiler global in .qx: it imports @qatjs/core/element
  for (const [id] of info.refs)
    if (id.type === 'Identifier' && ctx.target(id) === 'define') {
      p.replace(id, ctx.use(ENTRY.element, 'define'))
      // (a resumable build: an element's declarative shadow root is claimed when it upgrades)
      if (ctx.options.resume) ctx.sideEffectImports.add('@qatjs/resume/element')
    }
  // scheduling (B8): defer(), transition(), transition.pending, chunked() come from @qatjs/core/schedule
  for (const [id] of info.refs) {
    const t = id.type === 'Identifier' ? ctx.target(id) : null
    if (t !== 'defer' && t !== 'transition' && t !== 'chunked') continue
    const local = ctx.use(ENTRY.schedule, t)
    const par = parent(id)
    // .qx reads transition.pending as its value (it is a signal)
    if (!tsx && t === 'transition' && par?.type === 'MemberExpression' && par.object === id && !par.computed && par.property.name === 'pending' && !(parent(par)?.type === 'CallExpression' && parent(par)!.callee === par))
      p.replace(par, `${local}.pending()`)
    else if (local !== id.name) p.replace(id, local)
  }

  // ---------------------------------------------------------------- components
  const components = new Map<Node, ComponentInfo>()
  const exportsOf = exportedNames(ctx)
  walk(ctx.program, (n, par) => {
    if (!FN.has(n.type)) return
    const name = componentName(n, par)
    if (!name || !(name === 'default' ? returnsJSX(n) : /^[A-Z]/.test(name) && returnsJSX(n))) return
    const binding = n.id ? info.decls.get(n.id) : par?.type === 'VariableDeclarator' ? info.decls.get(par.id) : null
    const exported = par?.type === 'ExportDefaultDeclaration' ? 'default' : binding ? (exportsOf.get(binding) ?? null) : null
    // (forwarding, `on:*={props}` — `on:_` in .tsx: every event the component receives goes to an element)
    const meta: ComponentMeta = { name, exported, props: [], emits: null, hasEmits: false, hasExpose: false, forwards: /\bon:[*_]\s*=\s*\{/.test(ctx.src.slice(n.start, n.end)) }
    components.set(n, { fn: n, meta, props: null, prelude: [] })
    ctx.components.set(n, meta)
    // (its children are created in its scope, as `{children}` in its markup would be: what it
    // provides reaches them — returned as they came, they were made in the parent's)
    for (const r of childrenReturns(n)) {
      const dyn = ctx.core('dynamic')
      const a = r.argument as Node
      p.replace(r, (pr) => [gen(`return ${dyn}(() => `, r.start), ...pr.print(a), gen(')', a.end)])
    }
    if (n.async) ctx.error('QX-ASYNC-SETUP', { start: n.start, end: n.start + 5 })
  })

  const enclosingFn = (n: Node): Node | null => {
    for (let x = parent(n); x; x = parent(x)) if (FN.has(x.type)) return x
    return null
  }
  /**
   * A function named `use…` (D345) is one a component's setup calls — `function useMouse() { … }`,
   * what React calls a custom hook: an `effect` or a `watch` in it belongs to the component that
   * called it, as one written in the body does. (Anywhere else in a nested function — a handler —
   * it would have no owner: refused.)
   */
  const inComposable = (n: Node): boolean => {
    const f = enclosingFn(n)
    const par = f && parent(f)
    const name = f?.id?.name ?? (par?.type === 'VariableDeclarator' && par.id.type === 'Identifier' ? par.id.name : '')
    return /^use[A-Z]/.test(name)
  }
  const componentOf = (n: Node): ComponentInfo | null => {
    const f = enclosingFn(n)
    return f ? (components.get(f) ?? null) : null
  }
  const propsName = (c: ComponentInfo): string => {
    if (c.props) return c.props
    c.props = ctx.local('props')
    const fn = c.fn
    // add the parameter
    const open = ctx.src.indexOf('(', fn.type === 'ArrowFunctionExpression' ? fn.start : (fn.id?.end ?? fn.start))
    if (fn.type === 'ArrowFunctionExpression' && ctx.src[fn.start] !== '(' && !fn.params.length) {
      // `async x =>` is impossible here; plain arrows always have parens when they have no params
    }
    const name = c.props
    p.replace(fn, (pr) => {
      const out: Code = pr.slice(fn.start, open + 1, fn)
      out.push(gen(name, open))
      out.push(...pr.slice(open + 1, fn.end, fn))
      return out
    })
    return name
  }

  // ---------------------------------------------------------------- props (SPEC §2)
  for (const c of components.values()) {
    const param = c.fn.params[0] as Node | undefined
    if (!param) continue
    if (param.type === 'Identifier') {
      c.props = param.name
      const b = info.decls.get(param)
      if (b) b.role = undefined
      for (const r of b?.references ?? []) checkPropMutation(r)
      continue
    }
    const pattern = param.type === 'AssignmentPattern' ? param.left : param
    if (pattern.type !== 'ObjectPattern') {
      ctx.error('QX-MACRO-ARGS', param, { name: c.meta.name, expected: phrase('a props object (destructure it with { … })') })
      continue
    }
    const name = (c.props = ctx.local('props'))
    p.replace(param, name)
    const top: string[] = []
    const visitPattern = (pat: Node, path: { key: string; fallback: Node | null }[]) => {
      for (const prop of pat.properties) {
        if (prop.type === 'RestElement') {
          if (path.length) {
            ctx.error('QX-MACRO-ARGS', prop, { name: '...rest', expected: phrase('only at the top level of the props pattern') })
            continue
          }
          const restId = prop.argument
          const keys = pat.properties.filter((x: Node) => x.type === 'Property').map((x: Node) => JSON.stringify(keyName(x)))
          c.prelude.push(`const ${restId.name} = ${ctx.use(ENTRY.props, 'splitProps')}(${name}, [${keys.join(', ')}])[1]`)
          continue
        }
        if (prop.computed) {
          ctx.error('QX-MACRO-ARGS', prop.key, { name: 'props', expected: phrase('plain property names in the destructuring pattern') })
          continue
        }
        const key = keyName(prop)
        if (!path.length) top.push(key)
        let value = prop.value as Node
        let fallback: Node | null = null
        if (value.type === 'AssignmentPattern') {
          fallback = value.right
          value = value.left
        }
        const seg = [...path, { key, fallback }]
        if (value.type === 'Identifier') {
          const b = info.decls.get(value)
          if (b) {
            b.role = { type: 'prop', path: seg.map((s) => s.key), fallback, props: name }
            ;(b as any).segments = seg
          }
        } else if (value.type === 'ObjectPattern') visitPattern(value, seg)
        else ctx.error('QX-MACRO-ARGS', value, { name: 'props', expected: phrase('object destructuring (array patterns are not supported)') })
      }
    }
    visitPattern(pattern, [])
    c.meta.props = top
  }

  function checkPropMutation(r: Node) {
    const par = parent(r)
    if (par?.type === 'MemberExpression' && par.object === r) {
      const gp = parent(par)
      if ((gp?.type === 'AssignmentExpression' && gp.left === par) || (gp?.type === 'UpdateExpression' && gp.argument === par))
        ctx.error('QX-PROP-ASSIGN', par, { name: ctx.src.slice(par.start, par.end) })
    }
  }

  // ---------------------------------------------------------------- declaration macros
  const statementOf = (n: Node): Node => {
    let x = n
    while (parent(x) && !/Statement$|Declaration$/.test(x.type)) x = parent(x)!
    return x
  }
  /** "top" placement: a direct statement of the program (possibly exported) or of a component body */
  const placement = (n: Node): 'module' | 'component' | 'nested' => {
    const stmt = statementOf(n)
    let holder = parent(stmt)
    if (holder?.type === 'ExportNamedDeclaration') holder = parent(holder)
    if (holder?.type === 'Program') return 'module'
    if (holder?.type === 'BlockStatement' && components.has(parent(holder)!)) return 'component'
    return 'nested'
  }
  const insideComponent = (n: Node): ComponentInfo | null => componentOf(n)
  /** shorthand `{ key }` options this file rewrote to `key: () => …` (their reads must not expand the shorthand again) */
  const rekeyed = new Set<Node>()

  /** `form` imported from @qatjs/form, called directly */
  const isForm = (call: Node) => {
    const b = call.callee.type === 'Identifier' ? info.refs.get(call.callee) : null
    if (!b || b.kind !== 'import' || b.decl.type !== 'ImportDeclaration' || b.decl.source.value !== '@qatjs/form') return false
    const sp = b.decl.specifiers.find((x: Node) => x.local === b.id)
    return sp?.type === 'ImportSpecifier' && (sp.imported.name ?? sp.imported.value) === 'form'
  }
  /** `query` imported from @qatjs/tanstack-query, or `pages` from @qatjs/load/pages, called directly */
  const LOAD_LIKE: Record<string, string> = { '@qatjs/tanstack-query': 'query', '@qatjs/load/pages': 'pages' }
  const loadLike = (call: Node) => {
    const b = call.callee.type === 'Identifier' ? info.refs.get(call.callee) : null
    if (!b || b.kind !== 'import' || b.decl.type !== 'ImportDeclaration' || !(b.decl.source.value in LOAD_LIKE)) return false
    const sp = b.decl.specifiers.find((x: Node) => x.local === b.id)
    return sp?.type === 'ImportSpecifier' && (sp.imported.name ?? sp.imported.value) === LOAD_LIKE[b.decl.source.value]
  }
  walk(ctx.program, (n) => {
    if (n.type !== 'VariableDeclaration') return
    // dev and recording builds (§6.3): a component's form is named, `hot.n("f", "form", form(…))`
    if (ctx.instrumented)
      for (const d of n.declarations as Node[])
        if (d.id.type === 'Identifier' && d.init?.type === 'CallExpression' && isForm(d.init) && placement(d) === 'component') {
          const init = d.init
          p.replace(init, (pr) => [gen(`${ctx.hot()}.n(${JSON.stringify(d.id.name)}, "form", `, init.start), ...pr.slice(init.start, init.end, init), gen(")", init.end)])
        }
    // an event as a signal (`let pos = on:pointermove(el, map)`): read like a derived value
    for (const d of n.declarations as Node[]) if (d.id.type === 'Identifier' && d.init && eventSignal(d.init)) info.decls.get(d.id)!.role = { type: 'derived' }
    // a load by another name — `query()` (@qatjs/tanstack-query), `pages()` (@qatjs/load/pages): its
    // `loading`, `data`, `error` read as a load's are (11b, D298); the call itself is left as it is
    if (!tsx) for (const d of n.declarations as Node[]) if (d.id.type === 'Identifier' && d.init?.type === 'CallExpression' && loadLike(d.init)) (info.decls.get(d.id)!.role = { type: 'load' }), ctx.loadLike.add(d.init)
    const macroDecls = n.declarations.filter((d: Node) => d.init?.type === 'CallExpression' && DECL_MACROS.has(macroName(d.init.callee) ?? ''))
    if (!macroDecls.length) return
    for (const d of macroDecls) declarationMacro(d)
    // (a derived inlined into its reader takes its statement with it: 10a (b))
    if (macroDecls.length === n.declarations.length && n.kind !== 'const' && !n.declarations.some((d: Node) => ctx.inlined.has(info.decls.get(d.id)!))) {
      const kindLen = n.kind.length
      p.replace(n, (pr) => [gen('const', n.start), ...pr.slice(n.start + kindLen, n.end, n)])
    }
  })

  // ---------------------------------------------------------------- 10a (a): a never-written state
  /**
   * What writes a `state` (or a `shallow`) from anywhere in its module: the first reference that
   * does, or a reason; null when nothing can (D279). Only a state whose value is never an object
   * the program could change in place qualifies: a primitive one (by its initializer or its type)
   * or a `shallow`. A deep state's value can be changed through any alias of it.
   */
  function writePath(b: Binding, d: Node, call: Node, deep: boolean): Node | 'deep' | 'export' | null {
    if (deep) return 'deep'
    const stmt = parent(d)
    if (stmt && parent(stmt)?.type === 'ExportNamedDeclaration') return 'export'
    for (const r of b.references) {
      const par = parent(r)
      if (!par) continue
      if (par.type === 'ExportSpecifier') return 'export'
      if (tsx) {
        // (.tsx reads explicitly: anything but `x()` hands the signal on)
        if (!(par.type === 'CallExpression' && par.callee === r && !par.arguments.length)) return r
        continue
      }
      if (writeOf(r) || writtenElsewhere(r, par)) return r
    }
    return null
  }
  /** `QX-STATE-NEVER-WRITTEN`, with its fix-its: make it a `const` (reads unchanged in .qx; `x()` → `x` in .tsx), or remove it when nothing reads it */
  function neverWritten(b: Binding, d: Node, call: Node) {
    if (!ctx.options.unused || ctx.ignored(d.start, 'QX-STATE-NEVER-WRITTEN')) return
    const stmt = parent(d)
    const one = stmt?.type === 'VariableDeclaration' && stmt.declarations.length === 1
    const init = call.arguments[0] as Node | undefined
    const type = call.typeArguments?.params?.length === 1 && !d.id.typeAnnotation ? ctx.src.slice(call.typeArguments.params[0].start, call.typeArguments.params[0].end) : null
    const edits = [
      ...(one && stmt.kind !== 'const' ? [{ start: stmt.start, end: stmt.start + stmt.kind.length, text: 'const' }] : []),
      ...(type ? [{ start: d.id.end, end: d.id.end, text: `: ${type}` }] : []),
      { start: call.start, end: call.end, text: init ? ctx.src.slice(init.start, init.end) : 'undefined' },
      ...(tsx ? b.references.map((r) => ({ start: r.end, end: parent(r)!.end, text: '' })) : []),
    ]
    const fixes = [{ message: `make it \`const ${b.name}\``, edits }]
    if (!b.references.length && one) fixes.push({ message: 'remove it', edits: [{ start: stmt.start, end: stmt.end, text: '' }] })
    ctx.error('QX-STATE-NEVER-WRITTEN', d.id, { name: b.name }, fixes)
  }

  // ---------------------------------------------------------------- 10a (b): a derived with one reader
  /**
   * A derived read in exactly one place, where a binder compares what it gets (an element's
   * attribute or child, an `{if}` or `{switch}` test, not inside a function), whose body only reads
   * and computes (no call but .tsx's explicit reads), is that body, there: one node instead of two
   * (D281). The memo's only other effect, fewer evaluations, cannot be seen there. Its statement
   * goes; the reader prints the body in parentheses.
   */
  function inlineDerived(b: Binding, d: Node, body: Node): Inline | null {
    return inlinable(b, d, body) ? { stmt: parent(d)!, read: tsx ? parent(b.references[0])! : b.references[0] } : null
  }
  function inlinable(b: Binding, d: Node, body: Node): boolean {
    if (!ctx.optimizing('inlineDerived') || b.references.length !== 1) return false
    const stmt = parent(d)
    if (stmt?.type !== 'VariableDeclaration' || stmt.declarations.length !== 1 || parent(stmt)?.type === 'ExportNamedDeclaration') return false
    // (cheap and pure: reads, operators, conditions, templates)
    let cheap = true
    walk(body, (x: Node) => {
      if (!cheap) return false
      if (x.type === 'Identifier') return
      if (x.type === 'CallExpression' && tsx && !x.arguments.length && !x.optional && x.callee.type === 'Identifier') return
      if (x.type === 'MemberExpression') return x.computed && x.property.type !== 'Literal' ? void (cheap = false) : undefined
      if (/^(Literal|BinaryExpression|LogicalExpression|ConditionalExpression|TemplateLiteral|TemplateElement|ParenthesizedExpression|TSAsExpression|TSNonNullExpression|ChainExpression)$/.test(x.type)) return
      if (x.type === 'UnaryExpression' && x.operator !== 'delete') return
      cheap = false
    })
    if (!cheap) return false
    // (the body's names mean the same at the reader: no other binding of the file shares one)
    const own = new Map<string, Binding | null>()
    walk(body, (x: Node) => void (x.type === 'Identifier' && info.refs.has(x) && own.set(x.name, info.refs.get(x) ?? null)))
    for (const other of info.bindings) if (own.has(other.name) && own.get(other.name) !== other) return false
    // (the reader: in a template position, no function between)
    const r = b.references[0]
    let at: Node = tsx ? parent(r)! : r
    if (tsx && !(at?.type === 'CallExpression' && at.callee === r && !at.arguments.length)) return false
    for (let x = parent(at); ; at = x, x = parent(x)) {
      if (!x || FN.has(x.type)) return false
      if (x.type === 'JSXExpressionContainer') {
        const up = parent(x)
        if (up?.type === 'JSXElement') break
        if (up?.type !== 'JSXAttribute') return false
        const ns = up.name.type === 'JSXNamespacedName' ? up.name.namespace.name : null
        const nm = ns ? up.name.name.name : up.name.name
        if ((ns && ns !== 'class' && ns !== 'style') || /^(ref|key)$/.test(nm) || /^on[A-Z]/.test(nm)) return false
        // (a component's prop is a getter its child may read anywhere: an element's only)
        const opening = parent(up)
        const el = opening && parent(opening)
        const tag = el?.openingElement?.name
        if (tag?.type !== 'JSXIdentifier' || !/^[a-z]/.test(tag.name)) return false
        break
      }
      if (x.type === 'QxBranch' && x.test === at && parent(x)?.type === 'QxIf') break
      if (x.type === 'QxSwitch' && x.discriminant === at) break
      if (/^(JSXElement|JSXAttribute|Qx\w+|Program|BlockStatement|ReturnStatement)$/.test(x.type)) return false
    }
    ctx.optimized.add('inlineDerived')
    ctx.inlined.set(b, body)
    return true
  }

  // ---------------------------------------------------------------- 10b B2: static()
  /** a string's FNV-1a hash, base 36: the id of a static() (its code and its imports) */
  function hashOf(text: string) {
    let h = 0x811c9dc5
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193)
    return (h >>> 0).toString(36)
  }
  /** a static() call's function, what it imports, and what it may not read (or null: not one function) */
  function staticPlan(args: Node[]) {
    const fn = args[0] && unparenNode(args[0])
    if (args.length !== 1 || !fn || !FN.has(fn.type) || fn.params.length) return null
    const imports: { local: string; imported: string; source: string }[] = []
    let bad: Node | null = null
    let why = ''
    walk(fn.body, (x: Node) => {
      if (bad || x.type !== 'Identifier' || !info.refs.has(x)) return
      const b = info.refs.get(x)
      if (b === null) {
        if (RUNTIME_ONLY.has(x.name)) (bad = x), (why = 'runtime')
        return
      }
      if (!b || (b.id.start >= fn.start && b.id.end <= fn.end)) return
      if (b.kind === 'import' && b.decl.type === 'ImportDeclaration') {
        const sp = (b.decl.specifiers as Node[]).find((s) => s.local === b.id)!
        const imported = sp.type === 'ImportDefaultSpecifier' ? 'default' : sp.type === 'ImportNamespaceSpecifier' ? '*' : (sp.imported.name ?? sp.imported.value)
        if (!imports.some((i) => i.local === b.name)) imports.push({ local: b.name, imported, source: String(b.decl.source.value) })
        return
      }
      ;(bad = x), (why = 'local')
    })
    const code = ctx.src.slice(fn.start, fn.end)
    return { fn, imports, bad: bad as Node | null, why, code, id: hashOf(code + '\0' + JSON.stringify(imports)) }
  }
  /** 10b B6: the length of a static() call's array result, when the toolchain gave it */
  function staticSize(n: Node): number | undefined {
    if (ctx.staticSizes.has(n)) return ctx.staticSizes.get(n)
    if (n.type !== 'CallExpression' || n.callee.type !== 'Identifier' || macroName(n.callee) !== 'static') return undefined
    const plan = staticPlan(n.arguments as Node[])
    const v = plan && !plan.bad && ctx.optimizing('static') ? ctx.options.statics?.[plan.id]?.value : undefined
    return Array.isArray(v) ? v.length : undefined
  }
  /**
   * `static(() => expr)` (D287): run at build by the toolchain, in Node, with the file's imports — and
   * replaced by its result, a literal. What it reads must exist there: imports, its own locals, the
   * language's globals. Until the toolchain gives the result (`statics`), it is the call itself, run
   * in the browser: the same value, without the saving.
   */
  function staticCall(n: Node, args: Node[]) {
    const plan = staticPlan(args)
    if (!plan) return ctx.error('QX-MACRO-ARGS', n, { name: 'static', expected: phrase('one function without parameters: static(() => buildMenu(routes))') })
    const { fn, imports, bad, why, code, id } = plan
    const at = bad as Node | null
    if (at) return ctx.error(why === 'runtime' ? 'QX-STATIC-RUNTIME' : 'QX-STATIC-FREE', at, { name: at.name })
    ctx.statics.push({ id, code, imports, line: lineColOf(ctx.src, n.start)[0] })
    const done = ctx.optimizing('static') ? ctx.options.statics?.[id] : undefined
    if (!done) return p.replace(n, (pr) => [gen('(', n.start), ...pr.print(fn), gen(')()', n.end)])
    resolvedStatics.push(fn)
    ctx.optimized.add('static')
    if (Array.isArray(done.value)) ctx.staticSizes.set(n, done.value.length)
    p.replace(n, `(${done.code})`)
    // (its binding: a const holding that literal — static where it is read; a string, number,
    // boolean or null folds the branches it chooses)
    const par = parent(n)
    const b = par?.type === 'VariableDeclarator' && par.init === n && par.id.type === 'Identifier' ? info.decls.get(par.id) : undefined
    const stmt = par && parent(par)
    if (b && stmt?.type === 'VariableDeclaration' && stmt.declarations.length === 1) {
      if (stmt.kind !== 'const' && !b.references.some((r) => (parent(r)?.type === 'AssignmentExpression' && parent(r)!.left === r) || parent(r)?.type === 'UpdateExpression')) {
        p.replace(stmt, (pr) => [gen('const', stmt.start), ...pr.slice(stmt.start + stmt.kind.length, stmt.end, stmt)])
        b.kind = 'const'
      }
      const primitive = done.value === null || ['string', 'number', 'boolean'].includes(typeof done.value)
      const shape = primitive ? 'Literal' : /^\s*\[/.test(done.code) ? 'ArrayExpression' : /^\s*\{/.test(done.code) ? 'ObjectExpression' : 'NewExpression'
      b.init = { type: shape, value: primitive ? done.value : undefined, raw: done.code, start: n.start, end: n.end, elements: [], properties: [] } as Node
    }
  }
  /** the functions of the static() calls replaced by their results: what they import alone goes */
  const resolvedStatics = ctx.staticFns

  function declarationMacro(d: Node) {
    const call = d.init as Node
    const name = macroName(call.callee)!
    if (d.id.type !== 'Identifier') return ctx.error('QX-MACRO-DECL', d.id, { name })
    const where = placement(d)
    const comp = insideComponent(d)
    if (name === 'emits' ? where !== 'component' : where === 'nested')
      return ctx.error('QX-MACRO-PLACEMENT', call.callee, { name, where: name === 'emits' ? 'directly in a component body' : 'at module top level or directly in a component body' })
    const b = info.decls.get(d.id)!
    const args = call.arguments as Node[]
    stripTypeArgs(call)
    if (name === 'state' || name === 'shallow') {
      if (args.length > 1) ctx.error('QX-MACRO-ARGS', call, { name, expected: phrase('one initial value') })
      const init = args[0]
      // D13 (revised): an empty initializer (none, null, undefined) is deep-capable — the signal
      // starts plain and every write goes through deep(); other primitive literals are plain
      // A type argument made only of primitives (`state<number | null>(null)`) needs no proxy at all
      const empty = !init || isEmptyLiteral(init)
      const primitive = !!call.typeArguments?.params?.length && call.typeArguments.params.every(isPrimitiveType)
      const deep = name === 'state' && !primitive && (empty || !isPrimitiveLiteral(init))
      if (!writePath(b, d, call, deep)) {
        neverWritten(b, d, call)
        // 10a (a): what the fix-it makes of it — `const x = init`, a plain value read as it is
        if (ctx.optimizing('constState')) {
          ctx.optimized.add('constState')
          b.kind = 'const'
          b.init = init ?? null
          ctx.constants.add(b)
          macro({ do: 'constState', b, call, init })
          return
        }
      }
      b.role = { type: 'state', deep, collections: !!init && isCollection(init) }
      macro({ do: 'state', b, call, init, deep, empty, tag: !init ? 'none' : init.type === 'Literal' ? typeof init.value : init.type, where })
      if (b.role.collections) ctx.sideEffectImports.add(ENTRY.collections)
    } else if (name === 'derived' && tsx) {
      // .tsx: derived(() => a() + b()) is computed(() => a() + b())
      const fn = args[0] && unparenNode(args[0])
      const incremental = incrementalOption(args[1])
      if (args.length < 1 || args.length > 2 || (args.length === 2 && incremental === null) || !fn || !FN.has(fn.type)) return ctx.error('QX-MACRO-ARGS', call, { name, expected: phrase('one function: derived(() => a() + b())') })
      b.role = { type: 'derived' }
      checkPure(fn.body)
      const one = fn.body.type !== 'BlockStatement'
      const chain = one ? incrementalDerived(b, call, fn.body, incremental) : null
      const inline = one && !chain ? inlineDerived(b, d, fn.body) : null
      macro({ do: 'derived', b, call, expr: fn.body, how: chain ? 'incremental' : inline ? 'inline' : 'computed', explicit: true, fn: args[0], options: !!args[1], ...(chain ? { chain } : {}), ...(inline ? { inline } : {}) })
    } else if (name === 'derived') {
      // (10b B6: a second argument, `{ incremental: true }`, asks a collection chain to run in delta mode)
      const incremental = incrementalOption(args[1])
      if (args.length < 1 || args.length > 2 || (args.length === 2 && incremental === null)) ctx.error('QX-MACRO-ARGS', call, { name, expected: phrase('one expression: derived(a + b), or a chain and `{ incremental: true }`') })
      b.role = { type: 'derived' }
      const expr = args[0] && !arrowSource(name, args[0]) ? args[0] : null
      if (expr) checkPure(expr)
      const chain = expr ? incrementalDerived(b, call, expr, incremental) : null
      const inline = expr && !chain ? inlineDerived(b, d, expr) : null
      macro({ do: 'derived', b, call, expr, how: !expr ? 'none' : chain ? 'incremental' : inline ? 'inline' : 'computed', explicit: false, ...(chain ? { chain } : {}), ...(inline ? { inline } : {}) })
    } else if (name === 'load') {
      b.role = { type: 'load' }
      const isLive = liveOption(args[1])
      if (isLive && !loadKey(call) && !operationPath(args[0])) ctx.error('QX-LIVE-KEY', isLive)
      macro({ do: 'load', b, call, args, live: !!isLive, named: ctx.instrumented && where === 'component' && args.length > 0 })
      if (!tsx) reactiveKey(loadKey(call))
      if (!loadKey(call)) operationKey(call)
    } else if (name === 'emits') {
      const events = emitsType(call)
      b.role = { type: 'emit', events }
      if (comp) {
        comp.meta.hasEmits = true
        comp.meta.emits = events
        macro({ do: 'emits', b, call, comp })
      }
    }
  }

  /**
   * `load(() => api.users.get({ id }))` with no `key` (`qatjs api`'s client, `api.<tag>.<operation>`
   * imported from the app): the load is keyed by the operation and its params, `key: () =>
   * ['users.get', { id }]`, so loads of one operation and params share a cache entry. Compile-time
   * only; a written `key` wins.
   */
  /** a load function that is one `api.<tag>.<operation>(params)` call: the operation's path and params */
  function operationOf(arg: Node | undefined): { path: string[]; param: Node | undefined } | null {
    const fn = arg && unparenNode(arg)
    if (!fn || !FN.has(fn.type) || fn.params.length > 1 || fn.async) return null
    const body = fn.body as Node
    const expr = body.type === 'BlockStatement' ? (body.body.length === 1 && body.body[0].type === 'ReturnStatement' ? body.body[0].argument : null) : body
    const c = expr && unparenNode(expr)
    if (c?.type !== 'CallExpression' || c.arguments.length > 2) return null
    const path = apiOperation(c.callee)?.path
    const param = c.arguments[0] as Node | undefined
    return path && param?.type !== 'SpreadElement' ? { path, param } : null
  }
  function operationPath(arg: Node | undefined) {
    return operationOf(arg)?.path ?? null
  }

  function operationKey(call: Node) {
    const args = call.arguments as Node[]
    const op = operationOf(args[0])
    if (!op) return
    const { path, param } = op
    const key = (pr: Printer): Code => [gen(`key: () => [${JSON.stringify(path.join('.'))}`, call.start), ...(param ? [gen(', ', param.start), ...pr.print(param)] : []), gen(']', call.end)]
    if (!args[1]) p.replace(args[0], (pr) => [...pr.slice(args[0].start, args[0].end, args[0]), gen(', { ', args[0].end), ...key(pr), gen(' }', args[0].end)])
    else if (args[1].type === 'ObjectExpression') {
      const o = args[1]
      p.replace(o, (pr) => [gen('{ ', o.start), ...key(pr), gen(o.properties.length ? ',' : ' ', o.start), ...pr.slice(o.start + 1, o.end, o)])
    }
  }

  /** `api.<tag>.<operation>` with `api` imported from the app (`qatjs api`'s client): its spec and path */
  function apiOperation(n: Node): { spec: string; path: string[] } | null {
    const path: string[] = []
    let x = unparenNode(n)
    while (x.type === 'MemberExpression' && !x.computed && x.property.type === 'Identifier') path.unshift(x.property.name), (x = unparenNode(x.object))
    if (x.type !== 'Identifier' || path.length !== 2) return null
    const b = info.refs.get(x)
    if (b?.kind !== 'import' || b.decl.type !== 'ImportDeclaration') return null
    const sp = b.decl.specifiers.find((sp: Node) => sp.local === b.id)
    const spec = String(b.decl.source.value)
    return sp?.type === 'ImportSpecifier' && (sp.imported.name ?? sp.imported.value) === 'api' && /^[.#/]/.test(spec) ? { spec, path } : null
  }

  /**
   * Forms from a contract or a Standard Schema validator (Phase 9a B2): `form(api.users.create, o?)`
   * → `formFor(api.users.create, UsersCreateForm, o?)` (the generated client's form of that
   * operation), `form({ schema })` → `formFor(null, null, { schema })`, both from
   * `@qatjs/form/contract`; any other `form(…)` is `@qatjs/form`'s, untouched.
   */
  /**
   * @qatjs/core/i18n's `t()` calls (Phase 9a B4): a default text, `t('checkout.title', 'Ödəniş')`, is for the
   * catalogs (`qatjs i18n extract`) and the checks (QX-I18N-DEFAULT-DRIFT), never the output; in
   * `qatjs dev` each call is told to the dev client with its key and place (`hot.tk`), for the
   * devtools' key overlay — a build has neither.
   */
  function tCalls() {
    const dev = !!ctx.options.dev && ctx.instrumented && !ctx.options.record
    walk(ctx.program, (n) => {
      if (n.type !== 'CallExpression' || !n.arguments.length) return
      const callee = unparenNode(n.callee)
      const b = callee.type === 'Identifier' ? info.refs.get(callee) : null
      if (b?.kind !== 'import' || b.decl.type !== 'ImportDeclaration' || String(b.decl.source.value) !== '@qatjs/core/i18n') return
      const sp = b.decl.specifiers.find((x: Node) => x.local === b.id)
      if (sp?.type !== 'ImportSpecifier' || (sp.imported.name ?? sp.imported.value) !== 't') return
      const [key, d, params] = n.arguments as Node[]
      const fallback = d?.type === 'Literal' && typeof d.value === 'string'
      if (!fallback && !dev) return
      const rest = fallback ? params : d
      const before = ctx.src.slice(0, n.start)
      const at = `${ctx.options.filename ?? ''}:${before.split('\n').length}:${n.start - before.lastIndexOf('\n')}`
      const k = key.type === 'Literal' && typeof key.value === 'string' ? JSON.stringify(key.value) : 'null'
      p.replace(n, (pr) => [
        ...(dev ? [gen(`${ctx.hot()}.tk(${JSON.stringify(at)}, ${k}, `, n.start)] : []),
        ...pr.print(n.callee),
        gen('(', key.start),
        ...pr.print(key),
        ...(rest ? [gen(', ', rest.start), ...pr.print(rest)] : []),
        gen(dev ? '))' : ')', n.end),
      ])
    })
  }

  function contractForms() {
    walk(ctx.program, (n) => {
      if (n.type !== 'CallExpression' || !n.arguments.length) return
      const callee = unparenNode(n.callee)
      const b = callee.type === 'Identifier' ? info.refs.get(callee) : null
      if (b?.kind !== 'import' || b.decl.type !== 'ImportDeclaration' || String(b.decl.source.value) !== '@qatjs/form') return
      const sp = b.decl.specifiers.find((x: Node) => x.local === b.id)
      if (sp?.type !== 'ImportSpecifier' || (sp.imported.name ?? sp.imported.value) !== 'form') return
      const a = n.arguments[0] as Node
      const op = apiOperation(a)
      const std = !op && a.type === 'ObjectExpression' && a.properties.some((x: Node) => x.type === 'Property' && keyName(x) === 'schema' && unparenNode(x.value).type !== 'ObjectExpression') && a.properties.every((x: Node) => x.type === 'Property' && ['schema', 'messages', 'initial', 'params'].includes(keyName(x)))
      if (!op && !std) return
      p.replace(callee, ctx.use('@qatjs/form/contract', 'formFor'))
      if (op) {
        const words = op.path.join(' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').split(/[^A-Za-z0-9]+/).filter(Boolean)
        const contract = ctx.use(op.spec, words.map((w) => w[0].toUpperCase() + w.slice(1)).join('') + 'Form')
        p.replace(a, (pr) => [...pr.slice(a.start, a.end, a), gen(`, ${contract}`, a.end)])
      } else p.replace(a, (pr) => [gen('null, null, ', a.start), ...pr.slice(a.start, a.end, a)])
    })
  }

  /**
   * `.qx` (D161): `load`'s `key` is a derived value. A function key is a reactive region as it is
   * written; any other expression but a literal becomes a getter (`key: ['user', id]` →
   * `key: () => ['user', props.id]`), which the load reads in its effect: a change re-keys and refetches.
   */
  function reactiveKey(prop: Node | null) {
    if (!prop) return
    const v = prop.value as Node
    const e = unparenNode(v)
    if (FN.has(e.type) || isPrimitiveLiteral(e)) return
    const wrap = v.type === 'ObjectExpression' || v.type === 'SequenceExpression'
    if (prop.shorthand) rekeyed.add(prop)
    p.replace(prop, (pr) => [
      ...(prop.shorthand ? [gen('key: ', prop.start)] : pr.slice(prop.start, v.start, prop)),
      gen(wrap ? '() => (' : '() => ', v.start),
      ...pr.print(v),
      ...(wrap ? [gen(')', v.end)] : []),
    ])
  }

  /**
   * `.qx`: `derived` and `watch` take the expression itself and the compiler wraps it in a getter, so
   * an arrow there (`watch(() => x, fn)`) would be a function value, which never changes:
   * QX-ARROW-SOURCE, with the expression as the fix-it (one way to write a source).
   */
  function arrowSource(name: string, arg: Node): boolean {
    const fn = unparenNode(arg)
    if (tsx || !FN.has(fn.type)) return false
    const body = fn.body as Node
    const only = body.type === 'BlockStatement' && body.body.length === 1 && body.body[0].type === 'ReturnStatement' ? body.body[0].argument : null
    const expr = fn.params.length || fn.async || fn.generator ? null : body.type === 'BlockStatement' ? only : body
    const text = (n: Node) => ctx.src.slice(n.start, n.end)
    // (a sequence keeps its parentheses: it is one argument; anything else runs as written, called once)
    const fixed = !expr ? `(${text(arg)})()` : unparenNode(expr).type === 'SequenceExpression' && expr.type !== 'ParenthesizedExpression' ? `(${text(expr)})` : text(expr)
    const what = name === 'watch' ? 'watches the function itself, which never changes, so the callback never runs' : 'holds the function itself, not the value it returns'
    const example = name === 'watch' ? 'watch(x, (now, before) => …)' : 'derived(a + b)'
    ctx.error('QX-ARROW-SOURCE', arg, { name, what, example }, [{ message: `pass the expression itself: ${fixed.length > 40 ? fixed.slice(0, 39) + '…' : fixed}`, edits: [{ start: arg.start, end: arg.end, text: fixed }] }])
    return true
  }

  function emitsType(call: Node): Map<string, boolean> | null {
    const t = call.typeArguments?.params?.[0]
    if (!t || t.type !== 'TSTypeLiteral') return null
    const m = new Map<string, boolean>()
    for (const member of t.members) {
      if (member.type !== 'TSPropertySignature') return null
      const k = member.key.type === 'Identifier' ? member.key.name : String(member.key.value)
      m.set(k, member.typeAnnotation?.typeAnnotation?.type === 'TSTupleType')
    }
    return m
  }

  /**
   * 10b B6, D291: a `derived` collection chain in delta mode — when the chain is proved (incremental.ts)
   * and its collection known large: `{ incremental: true }`, or a `state(static(…))` of ≥ 500. It
   * compiles to `incremental(() => source, [[stage, callback], …], end)` from @qatjs/core/collections/delta;
   * the callbacks are printed as written. Whatever is not applied is listed with its reason
   * (meta.incremental: `qatjs check --suggest`); asked for and not proved, it is QX-INCREMENTAL-UNPROVED.
   */
  /** a derived's second argument, `{ incremental: true | false }` (null: none, or anything else) */
  function incrementalOption(opt: Node | undefined): boolean | null {
    const prop = opt?.type === 'ObjectExpression' && opt.properties.length === 1 ? opt.properties[0] : null
    return prop?.type === 'Property' && !prop.computed && (prop.key.name ?? prop.key.value) === 'incremental' && prop.value.type === 'Literal' && typeof prop.value.value === 'boolean' ? prop.value.value : null
  }
  function incrementalDerived(b: Binding, call: Node, body: Node, asked: boolean | null): Chain | null {
    if (asked === false) return null
    const constant = (x: Binding) => x.kind === 'const' && (ctx.constants.has(x) || (x.init?.type === 'Literal' && x.init.value !== undefined) || (x.init?.type === 'UnaryExpression' && x.init.argument.type === 'Literal'))
    const a = analyzeChain(body, info, ctx.src, constant, tsx)
    if (!a) return null
    const [line, col] = lineColOf(ctx.src, call.start)
    const note = (applied: boolean, reason: string) => ctx.incremental.push({ name: b.name, line, col, applied, reason })
    if ('reason' in a) {
      note(false, a.reason)
      if (asked) ctx.error('QX-INCREMENTAL-UNPROVED', call, { name: b.name, reason: a.reason })
      return null
    }
    const { source, stages, end } = a.chain
    // (known large: asked for, or a static() collection of ≥ 500 — its length at build)
    let root = source
    while (root.type === 'MemberExpression') root = root.object
    if (root.type === 'CallExpression') root = root.callee
    const init = info.refs.get(root)?.init
    const size = init?.type === 'CallExpression' && init.arguments[0] ? staticSize(unparenNode(init.arguments[0])) : undefined
    if (!asked && !((source === root || (source.type === 'CallExpression' && source.callee === root)) && size !== undefined && size >= 500)) {
      note(false, `not known large: \`{ incremental: true }\` runs it in delta mode once it holds 500 elements${size !== undefined ? ` (its static() size is ${size})` : ''}`)
      return null
    }
    if (!ctx.optimizing('incremental')) return note(false, 'turned off (optimize.incremental: false)'), null
    note(true, asked ? 'asked for: { incremental: true }' : `its static() collection holds ${size}`)
    ctx.optimized.add('incremental')
    return { source, stages, end, line }
  }

  function checkPure(e: Node) {
    // a write to a binding declared inside the expression itself (a local of its own function, or a
    // property of an object it created there) changes nothing outside: not a side effect
    const own = (target: Node): boolean => {
      const member = target?.type === 'MemberExpression'
      while (target?.type === 'MemberExpression') target = target.object
      const b = target?.type === 'Identifier' ? info.refs.get(target) : null
      if (!b || b.id.start < e.start || b.id.end > e.end) return false
      // (a property: only of an object made here, not of an alias of one from outside)
      const i = b.init
      const fresh = /^(ObjectExpression|ArrayExpression|NewExpression)$/.test(i?.type ?? '') || (i?.type === 'CallExpression' && ctx.src.slice(i.callee.start, i.callee.end) === 'Object.assign' && i.arguments[0]?.type === 'ObjectExpression')
      return !member || fresh
    }
    walk(e, (n) => {
      let what = ''
      if (n.type === 'AssignmentExpression') what = own(n.left) ? '' : 'an assignment'
      else if (n.type === 'UpdateExpression') what = own(n.argument) ? '' : `\`${n.operator}\``
      else if (n.type === 'UnaryExpression' && n.operator === 'delete') what = '`delete`'
      else if (n.type === 'CallExpression') {
        const c = n.callee
        if (c.type === 'Identifier' && IMPURE_CALLEES.has(c.name) && info.refs.get(c) === null) what = `a call to ${c.name}()`
        else if (c.type === 'MemberExpression' && c.object.type === 'Identifier' && IMPURE_OBJECTS.has(c.object.name) && info.refs.get(c.object) === null)
          what = `a call to ${ctx.src.slice(c.start, c.end)}()`
        else if (c.type === 'MemberExpression' && !c.computed && c.property.name === 'set' && c.object.type === 'Identifier') what = 'a state write'
      }
      if (what) ctx.error('QX-DERIVED-IMPURE', n, { what })
    })
  }

  // ---------------------------------------------------------------- invariant (9c B6)
  /**
   * `invariant(cond, message)`, a statement in a component body or at module scope (a store's rule).
   * Kept (dev, tests, --explore): `invariant(() => cond, message, 'file:line Component')` from
   * @qatjs/core/invariant, `now()` in it read as `Date.now()` (which the explorer's clock controls). Not kept
   * (a build): the statement is removed, and the import with it. What the condition reads that the
   * explorer does not model is QX-INVARIANT-UNMODELED.
   */
  function invariantCall(n: Node, callee: Node) {
    const par = parent(n)
    const comp = insideComponent(n)
    const host = par && parent(par)
    const placed = par?.type === 'ExpressionStatement' && (host?.type === 'Program' || (host?.type === 'BlockStatement' && comp && parent(host) === comp.fn))
    if (!placed) return ctx.error('QX-MACRO-PLACEMENT', callee, { name: 'invariant', where: phrase('as a statement in a component body or at module scope') })
    const args = n.arguments as Node[]
    if (args.length < 1 || args.length > 2 || args[0].type === 'SpreadElement') return ctx.error('QX-MACRO-ARGS', n, { name: 'invariant', expected: phrase("a condition and a message: invariant(!saving || save.pending, 'why it must hold')") })
    const [cond, msg] = args
    const message = msg?.type === 'Literal' && typeof msg.value === 'string' ? msg.value : msg ? ctx.src.slice(msg.start, msg.end) : ctx.src.slice(cond.start, cond.end)
    // what the condition reads: signals, loads, forms, props, stores and imports are modeled (the
    // explorer drives them through events); a plain variable, a global object or a call of the
    // component's own function is not — it runs, but no event changes it
    const unmodeled: string[] = []
    const inside = (b: Binding) => b.id.start >= cond.start && b.id.end <= cond.end
    // (what a package makes — `form(…)`, `store(…)`, `query(…)` — is reactive: its fields are signals)
    const madeByImport = (b: Binding) => {
      let c = b.init?.type === 'CallExpression' ? b.init.callee : null
      while (c?.type === 'MemberExpression') c = c.object
      return c?.type === 'Identifier' && info.refs.get(c)?.kind === 'import'
    }
    walk(cond, (x) => {
      if (x.type === 'CallExpression') {
        const c = x.callee as Node
        if (c.type === 'Identifier') {
          const b = info.refs.get(c)
          if (b === null && c.name === 'now') return void p.replace(c, 'Date.now')
          if (b === null ? !INVARIANT_GLOBALS.has(c.name) : b && !b.role && b.kind !== 'import' && !inside(b) && !ctx.constants.has(b)) unmodeled.push(`${c.name}()`)
        }
        return
      }
      // (a load's `pending`, as rules say it, is its `loading`; `startedAt` it does not keep)
      if (x.type === 'MemberExpression' && !x.computed && x.object.type === 'Identifier' && info.refs.get(x.object)?.role?.type === 'load') {
        if (x.property.name === 'pending') p.replace(x.property, 'loading')
        else if (x.property.name === 'startedAt') unmodeled.push(ctx.src.slice(x.start, x.end))
      }
      if (x.type !== 'Identifier') return
      const b = info.refs.get(x)
      if (b === undefined) return
      const up = parent(x)
      const call = up?.type === 'CallExpression' && up.callee === x
      if (call) return
      if (b === null) {
        if (!INVARIANT_GLOBALS.has(x.name)) unmodeled.push(x.name)
      } else if (!b.role && b.kind !== 'import' && !inside(b) && !(b.init?.type === 'Literal' && b.decl?.kind === 'const') && !ctx.constants.has(b) && !madeByImport(b)) unmodeled.push(x.name)
    })
    const [line, col] = lineColOf(ctx.src, n.start)
    const name = comp?.meta.name ?? null
    const uniq = [...new Set(unmodeled)]
    ctx.invariants.push({ component: name, message, expr: ctx.src.slice(cond.start, cond.end), line, col, unmodeled: uniq })
    if (uniq.length) ctx.error('QX-INVARIANT-UNMODELED', cond, { message, reads: uniq.map((u) => `\`${u}\``).join(', ') })
    if (!(ctx.options.invariant ?? ctx.options.dev)) {
      p.replace(par, '')
      const b = info.refs.get(callee)
      if (b && b.decl.type === 'ImportDeclaration' && b.decl.specifiers.length === 1) p.replace(b.decl, '')
      return
    }
    const fn = isInvariantImport(info.refs.get(callee)) ? callee.name : ctx.use('@qatjs/core/invariant', 'invariant')
    const where = `${ctx.options.record ?? ctx.file}:${line}${name ? ' ' + name : ''}`
    p.replace(n, (pr) => [gen(fn + '(() => ', n.start), ...body(pr.print(cond), cond.start), gen(', ', cond.end), ...(msg ? pr.print(msg) : [gen(JSON.stringify(message), cond.end)]), gen(`, ${JSON.stringify(where)})`, n.end)])
  }

  // ---------------------------------------------------------------- statement macros
  walk(ctx.program, (n) => {
    if (n.type !== 'CallExpression') return
    const callee = n.callee as Node
    // (Phase 11a: `virtual(rows, …)` in .qx follows the list — its items passed as a function)
    if (!tsx && isVirtualCall(n, info) && n.arguments[0] && !FN.has(unparenNode(n.arguments[0]).type)) {
      const [a, ...rest] = n.arguments as Node[]
      p.replace(n, (pr) => [...pr.print(n.callee), gen('(() => (', a.start), ...pr.print(a), gen(')', a.end), ...rest.flatMap((r) => [gen(', ', r.start), ...pr.print(r)]), gen(')', n.end)])
    }
    // emit('x', …) calls
    if (callee.type === 'Identifier') {
      const b = info.refs.get(callee)
      if (b?.role?.type === 'emit') return void emitCall(n, b)
    }
    if (isInvariant(callee)) return void invariantCall(n, callee)
    const name = macroName(callee)
    if (!name) return
    const par = parent(n)
    /** a macro that is a function of the runtime, under its own name (`always`: under another) */
    const callTo = (to: string, from: 'core' | 'deep' = 'core', always = false) => macro({ do: 'call', macro: name, n, to, from, always })
    if (DECL_MACROS.has(name)) {
      if (!(par?.type === 'VariableDeclarator' && par.init === n)) ctx.error('QX-MACRO-DECL', n, { name })
      return
    }
    if (NOT_AVAILABLE.has(name)) return ctx.error('QX-NOT-AVAILABLE', callee, { name: name + '()' })
    if (name === 'defer' || name === 'transition') return // @qatjs/core/schedule, above
    const args = n.arguments as Node[]
    const comp = insideComponent(n)
    const nestedFn = enclosingFn(n) && !comp
    const needComponent = (what: string) => {
      if (!comp) ctx.error('QX-MACRO-PLACEMENT', callee, { name, where: what })
      return !!comp
    }
    switch (name) {
      case 'static': {
        staticCall(n, args)
        return
      }
      case 'effect':
      case 'watch':
        if (nestedFn && !inComposable(n)) return ctx.error('QX-MACRO-PLACEMENT', callee, { name, where: phrase('in a component body, in a function named use… that one calls, or at module top level') })
        if (name === 'effect') {
          if (args.length !== 1) return ctx.error('QX-MACRO-ARGS', n, { name, expected: phrase('one function: effect(() => …)') })
          callTo('effect')
        } else {
          if (args.length !== 2 && args.length !== 3)
            return ctx.error('QX-MACRO-ARGS', n, { name, expected: tsx ? 'a getter and a callback: watch(() => x(), (now, before) => …)' : 'a source and a callback: watch(x, (now, before) => …)' })
          if (arrowSource(name, args[0])) return
          macro({ do: 'watch', n, args })
        }
        return
      case 'mount':
      case 'unmount':
      case 'idle': {
        if (!needComponent('in a component body')) return
        if (args.length !== 1) return ctx.error('QX-MACRO-ARGS', n, { name, expected: phrase('one function: {name}(() => …)', { name }) })
        if (name === 'idle') macro({ do: 'idle', n, arg: args[0] })
        else callTo(name === 'mount' ? 'onMount' : 'onCleanup', 'core', true)
        return
      }
      case 'provide':
        if (!needComponent('in a component body')) return
        callTo('provide')
        return
      case 'inject':
      case 'untrack':
      case 'batch':
        callTo(name)
        return
      case 'raw':
        callTo('raw', 'deep')
        return
      case 'ref': {
        const a = args[0]
        const b = a?.type === 'Identifier' ? info.refs.get(a) : null
        // (a state, a derived, a load — or a plain name that may hold a signal someone made, a
        // `query()` or an imported one: the signal itself, where the bare name is its value)
        if (args.length !== 1 || !b || (b.role && !['state', 'derived', 'load'].includes(b.role.type))) return ctx.error('QX-REF-TARGET', n, { name: a ? ctx.src.slice(a.start, a.end) : '' })
        macro({ do: 'ref', n, name: a.name })
        return
      }
      case 'expose': {
        // (in the component's body — or in its mount(), where an element is there to give:
        // `mount(() => expose(el))`, what React's forwardRef to an element is, D350)
        const f = enclosingFn(n)
        const up = !comp && f ? parent(f) : null
        const owner = comp ?? (up?.type === 'CallExpression' && up.arguments[0] === f && macroName(up.callee) === 'mount' ? insideComponent(up) : null)
        if (!owner) return ctx.error('QX-MACRO-PLACEMENT', callee, { name, where: phrase('in a component body, or in its mount()') })
        if (args.length !== 1) return ctx.error('QX-MACRO-ARGS', n, { name, expected: phrase('one object: expose({ focus })') })
        owner.meta.hasExpose = true
        macro({ do: 'expose', n, arg: args[0], comp: owner })
        return
      }
      case 'emit':
        return ctx.error('QX-EMIT-NO-EMITS', callee)
      case 'emits':
        return
    }
  })

  function emitCall(n: Node, b: Binding) {
    const role = b.role as { type: 'emit'; events: Map<string, boolean> | null }
    const args = n.arguments as Node[]
    const ev = args[0]
    const evName = ev?.type === 'Literal' && typeof ev.value === 'string' ? ev.value : null
    if (role.events && evName !== null && !role.events.has(evName)) ctx.error('QX-EMIT-UNDECLARED', ev, { name: evName })
    const tuple = evName !== null && role.events ? role.events.get(evName) : undefined
    // payload args: tuple events take all; single-payload events take one, then an optional options object
    const payload = tuple === false ? args.slice(1, 2) : args.slice(1)
    const options = tuple === false ? args[2] : undefined
    macro({ do: 'emit', n, b, event: ev, payload, options })
  }

  // ---------------------------------------------------------------- await in setup (§5.8)
  walk(ctx.program, (n) => {
    if (n.type === 'AwaitExpression' && components.has(enclosingFn(n)!)) ctx.error('QX-ASYNC-SETUP', n)
  })
  // dev and recording builds (§6.3): an `await` carries the event that started it, so the action
  // log attributes what its continuation writes — `hot.w(hot.k(), await x)` (the attribution is
  // taken before it suspends and made current again when it resumes; elsewhere `await x` as it is)
  if (ctx.instrumented)
    walk(ctx.program, (n) => {
      if (n.type !== 'AwaitExpression') return
      const f = enclosingFn(n)
      if (!f || components.has(f)) return
      const hot = ctx.hot()
      p.replace(n, (pr) => [gen(`${hot}.w(${hot}.k(), await `, n.start), ...pr.print(n.argument), gen(')', n.end)])
    })

  // ---------------------------------------------------------------- reactive regions (B1)
  const regions: [number, number][] = []
  walk(ctx.program, (n) => {
    if (n.type === 'JSXExpressionContainer' && n.expression.type !== 'JSXEmptyExpression') regions.push([n.expression.start, n.expression.end])
    else if (n.type === 'JSXSpreadAttribute' || n.type === 'JSXSpreadChild') regions.push([n.start, n.end])
    else if (n.type === 'ParenthesizedExpression' && ctx.scanned.rootExprs?.has(n.start)) regions.push([n.expression.start, n.expression.end])
    else if (n.type === 'QxBranch' && n.test) regions.push([n.test.start, n.test.end])
    else if (n.type === 'QxFor') regions.push([n.iterable.start, n.iterable.end])
    else if (n.type === 'QxSwitch') regions.push([n.discriminant.start, n.discriminant.end])
    // (the first argument: derived's expression, effect's function, watch's source, load's function —
    // a load refetches when what its function reads changes, so `page` there is read as its value)
    else if (n.type === 'CallExpression' && n.arguments[0] && REACTIVE_ARG.has(macroName(n.callee) ?? '')) {
      regions.push([n.arguments[0].start, n.arguments[0].end])
      // (load's `key`, a function or the getter the compiler makes of it, D161)
      const key = macroName(n.callee) === 'load' ? loadKey(n) : null
      if (key) regions.push([key.value.start, key.value.end])
    }
  })
  // A function written in a component's body (D329): a handler reads the same whether it is
  // written in the JSX or beside it — what may be a signal or a store there, a name imported or a
  // constant a call gave (`const { cart } = useStores()`, `const q = query('q', '')`), is its
  // value, and `ref(x)` the signal. A plain `let` beside it is a variable, read as it is.
  const closures: [number, number][] = []
  if (!tsx)
    for (const c of components.keys())
      walk(c.body, (n) => {
        if (!FN.has(n.type)) return
        closures.push([n.start, n.end])
        return false
      })
  const beside = (id: Node, b: Binding) => (b.kind === 'import' || fromCall(b)) && closures.some(([a, z]) => id.start >= a && id.end <= z && !(b.id.start >= a && b.id.end <= z))
  const regionOf = (id: Node) => regions.find(([a, b]) => id.start >= a && id.end <= b)
  const reactive = (id: Node) => !!regionOf(id)
  /** bound inside the same reactive expression (a callback parameter, a local, a loop binding): a plain value */
  const localTo = (id: Node, b: Binding) => {
    const r = regionOf(id)
    return !!r && b.id.start >= r[0] && b.id.end <= r[1]
  }

  // ---------------------------------------------------------------- references
  for (const [id, b] of info.refs) {
    if (id.type !== 'Identifier') continue
    const par = parent(id)
    if (par?.type === 'ExportSpecifier') continue
    if (tsx) {
      // reads and writes are explicit (n(), n.set(v)); props and deep writes still compile
      const called = par?.type === 'CallExpression' && par.callee === id
      if (b && ctx.constants.has(b)) {
        if (called) macro({ do: 'constRead', id, call: par! })
        continue
      }
      const member = par?.type === 'MemberExpression' && par.object === id && ctx.tsx!.get(b!) === 'transition' // transition.pending()
      if (b && ctx.tsx!.has(b) && !called && !member) ctx.error('QX-TSX-TARGET', id, { name: ctx.tsx!.get(b)! })
      else if (b?.role?.type === 'prop') rewrite(id, b, par)
      else if (b?.role?.type === 'state') explicitWrite(id, b, par)
      continue
    }
    if (b?.role) rewrite(id, b, par)
    else if (b && ((reactive(id) && !localTo(id, b)) || beside(id, b)) && mayBeSignal(b) && !isCalleeOrTarget(id, par)) {
      wrapU(id, par)
      // (`x.field()` there, no argument: what `qatjs upgrade` looks at — a field called as the signal it was)
      const call = par?.type === 'MemberExpression' && par.object === id && !par.computed ? parent(par) : null
      if (call?.type === 'CallExpression' && call.callee === par && !call.arguments.length && !reactive(id))
        ctx.besideCalls.push({ name: id.name, member: par!.property.name, source: b.kind === 'import' ? String((b.decl as Node).source?.value ?? '') || null : null, start: par!.end, end: call.end })
    }
    // (Phase 12 A, D307: an imported store's field in an object or array given to a call at setup —
    // `form(op, { initial: { email: draft.email } })` — is its value, as the closure rule passes a
    // state's; `u()` leaves anything that is not a signal as it is)
    else if (b && b.kind === 'import' && mayBeSignal(b) && setupLevel(id) && argLiteralMember(id, par)) wrapU(id, par)
    // (D328: a write through an imported name, or a constant's — a store injected, `const { cart } =
    // useStores()` — `cart.open = true`, `cart.n++` — goes to its value
    // wherever it is written. In a handler beside the JSX it was the store's own field that was
    // assigned, read-only: a TypeError, where the same line inside the JSX wrote the value)
    else if (b && (b.kind === 'import' || fromCall(b)) && mayBeSignal(b) && memberWrite(id, par)) wrapU(id, par)
    // lints on call arguments
    // the closure rule only bites in plain setup code: reactive positions and closures re-read anyway
    if (par?.type === 'CallExpression' && par.arguments.includes(id) && b?.role && ['state', 'derived', 'load'].includes(b.role.type) && !reactive(id) && setupLevel(par))
      lintArg(id, b, par)
  }

  // ---------------------------------------------------------------- QX-SNAPSHOT (B6, D249)
  // `const x = <an expression that reads state, derived, a load or a prop>` in a component's setup,
  // shown in the template or read in an effect: its value was taken once, at setup, and never
  // changes there — the closure lint's missing case. Fix-it: `let x = derived(…)`.
  if (!tsx)
    for (const b of info.bindings) {
      if (b.kind !== 'const' || b.role || !b.init || b.id.type !== 'Identifier' || FN.has(b.init.type)) continue
      // (a virtual's items are read as a function: it follows them, Phase 11a)
      if (isVirtualCall(b.init, info)) continue
      const f = enclosingFn(b.id)
      if (!f || !components.has(f)) continue
      /** the reactive names its expression reads at setup (not inside a function of its own) */
      const reads: string[] = []
      walk(b.init, (n) => {
        if (FN.has(n.type)) return false
        const r = n.type === 'Identifier' ? info.refs.get(n) : null
        if (r?.role && ['state', 'derived', 'load', 'prop'].includes(r.role.type) && !reads.includes(n.name)) reads.push(n.name)
      })
      if (!reads.length || !b.references.some((r) => reactive(r) && !localTo(r, b)) || ctx.ignored(b.id.start, 'QX-SNAPSHOT')) continue
      // (b.decl is the declarator; the statement holds `const`)
      const decl = parent(b.decl)
      const one = decl?.type === 'VariableDeclaration' && decl.declarations.length === 1
      ctx.error('QX-SNAPSHOT', b.id, { name: b.name, reads: reads.map((r) => '`' + r + '`').join(', ') }, one && decl ? [{ message: `convert to \`let ${b.name} = derived(…)\``, edits: [{ start: decl.start, end: decl.start + 5, text: 'let' }, { start: b.init.start, end: b.init.start, text: 'derived(' }, { start: b.init.end, end: b.init.end, text: ')' }] }] : [])
    }

  /**
   * `x.field` (not called, not written) inside an object or array literal that is (through others) a
   * call's argument: `f({ a: x.field })`, `f([x.field])` — not `f(x.field)`, given as it is
   */
  function argLiteralMember(id: Node, par: Node | null) {
    if (par?.type !== 'MemberExpression' || par.object !== id || par.computed) return false
    const up = parent(par)
    if ((up?.type === 'CallExpression' && up.callee === par) || (up?.type === 'AssignmentExpression' && up.left === par)) return false
    let node: Node = par
    let literal = false
    for (let at = parent(node); at; node = at, at = parent(at)) {
      if (at.type === 'Property' && at.value === node && parent(at)?.type === 'ObjectExpression') at = parent(at)!
      else if (at.type !== 'ArrayExpression') return literal && (at.type === 'CallExpression' || at.type === 'NewExpression') && (at.arguments as Node[]).includes(node)
      literal = true
    }
    return false
  }

  /** a constant a call gave — `const cart = inject(Cart)`, `const { cart } = useStores()` — may be a store; one read from a member or made in place is an object */
  function fromCall(b: Binding) {
    const init = b.kind === 'const' && (b.decl as Node | undefined)?.type === 'VariableDeclarator' ? (b.decl as Node).init : null
    return !!init && unparenNode(init).type === 'CallExpression'
  }

  /** `x.field = v`, `x.field += v`, `x.field++` (and deeper: `x.a.b = v`): `x` the root of what is written */
  function memberWrite(id: Node, par: Node | null) {
    // (a named field: `x[i] = v` writes an array's element, never a store's field)
    if (par?.type !== 'MemberExpression' || par.object !== id || par.computed) return false
    let node: Node = par
    for (let up = parent(node); up; node = up, up = parent(up)) {
      if (up.type === 'MemberExpression' && up.object === node) continue
      return (up.type === 'AssignmentExpression' && up.left === node) || (up.type === 'UpdateExpression' && up.argument === node)
    }
    return false
  }

  /** is `n` evaluated directly by setup (component body or module top), not inside a nested closure? */
  function setupLevel(n: Node) {
    const f = enclosingFn(n)
    return !f || components.has(f)
  }

  function isCalleeOrTarget(id: Node, par: Node | null) {
    if (!par) return false
    // ref={x} and bind:value={x} assign to x; they do not read it
    if (par.type === 'JSXExpressionContainer') {
      const attr = p.parentOf(par)
      const n = attr?.type === 'JSXAttribute' ? attr.name : null
      if (n && ((n.type === 'JSXIdentifier' && n.name === 'ref') || (n.type === 'JSXNamespacedName' && n.namespace.name === 'bind'))) return true
    }
    if ((par.type === 'CallExpression' || par.type === 'NewExpression') && par.callee === id) return true
    // x.set(v), x.update(fn): a call on the signal itself, not a read of its value
    if (par.type === 'MemberExpression' && par.object === id && !par.computed && (par.property.name === 'set' || par.property.name === 'update') && p.parentOf(par)?.type === 'CallExpression' && p.parentOf(par)!.callee === par)
      return true
    if (par.type === 'TaggedTemplateExpression' && par.tag === id) return true
    if (par.type === 'AssignmentExpression' && par.left === id) return true
    if (par.type === 'UpdateExpression') return true
    if (par.type === 'UnaryExpression' && par.operator === 'delete') return true
    return false
  }

  function mayBeSignal(b: Binding): boolean {
    if (ctx.staticBinding(b)) return false
    // (`let el` given by `ref={el}` holds an element: never a signal)
    if (refTargets().has(b)) return false
    // (a `virtual(…)` is an object of getters, never a signal: Phase 11a)
    if (b.kind === 'const' && isVirtualCall(b.init, info)) return false
    if (b.kind === 'param' && components.has(b.decl)) return false
    // {for} items/indices and {catch} errors compile by role (accessors) or are plain values (SPEC §3)
    if (b.kind === 'for-index' || b.kind === 'catch-param') return false
    return true
  }

  /** the bindings some `ref={x}` assigns */
  function refTargets(): Set<Binding> {
    if (refsOf) return refsOf
    refsOf = new Set()
    walk(ctx.program, (n) => {
      if (n.type !== 'JSXAttribute' || n.name.type !== 'JSXIdentifier' || n.name.name !== 'ref' || n.value?.type !== 'JSXExpressionContainer') return
      const x = n.value.expression
      const b = x.type === 'Identifier' ? info.refs.get(x) : null
      if (b) refsOf!.add(b)
    })
    return refsOf
  }

  function wrapU(id: Node, par: Node | null) {
    ctx.wrapped.add(id)
    macro({ do: 'unwrap', id, shorthand: par?.type === 'Property' && par.shorthand && !rekeyed.has(par) && p.parentOf(par)?.type === 'ObjectExpression' ? par : null })
  }

  function lintArg(id: Node, b: Binding, call: Node) {
    const callee = call.callee as Node
    const calleeText = ctx.src.slice(callee.start, callee.end)
    const root = callee.type === 'MemberExpression' ? rootObject(callee) : callee
    if (root.type === 'Identifier' && (isMacro(root) || (info.refs.get(root) === null && (KNOWN_PURE_CALLEES.has(root.name) || KNOWN_PURE_OBJECTS.has(root.name))))) return
    if (suppressed(id.start, 'reactive-arg')) return
    // (`virtual(rows, …)`: the compiler passes its items as a function, Phase 11a)
    if (isVirtualCall(call, info) && call.arguments[0] === id) return
    const rb = root.type === 'Identifier' ? info.refs.get(root) : null
    if (b.role?.type === 'state' && b.role.deep && rb?.kind === 'import') {
      const src = String(rb.decl.source.value)
      if (!src.startsWith('.') && !src.startsWith('/') && !src.startsWith('@qatjs/')) {
        if (!suppressed(id.start, 'proxy-escape'))
          ctx.error('QX-PROXY-ESCAPE', id, { name: id.name, callee: calleeText, source: src }, [{ message: `pass raw(${id.name})`, edits: [{ start: id.start, end: id.end, text: `raw(${id.name})` }] }])
        return
      }
    }
    ctx.error('QX-REACTIVE-ARG', id, { name: id.name, callee: calleeText }, [
      { message: `pass the signal: ref(${id.name})`, edits: [{ start: id.start, end: id.end, text: `ref(${id.name})` }] },
      { message: `pass a getter: () => ${id.name}`, edits: [{ start: id.start, end: id.end, text: `() => ${id.name}` }] },
    ])
  }

  /** `// qat-ignore reactive-arg` (or the code, `QX-REACTIVE-ARG`) on the line or the line above */
  function suppressed(at: number, rule: string): boolean {
    return ctx.ignored(at, 'QX-' + rule)
  }

  /** directly in the markup's own expression: a child, an attribute's value, a block's head — not in a function written there */
  function inMarkup(id: Node): boolean {
    for (let n = p.parentOf(id); n; n = p.parentOf(n)) {
      if (FN.has(n.type)) return false
      if (n.type === 'JSXExpressionContainer' || n.type === 'QxFor' || n.type === 'QxSwitch') return true
      if (n.type === 'QxBranch') return !!n.test && id.start >= n.test.start && id.end <= n.test.end
    }
    return false
  }

  function rewrite(id: Node, b: Binding, par: Node | null) {
    if (ctx.inlined.has(b)) return
    const role = b.role!
    // (`x!++`, `x! += 1`, `(x as number) = 5`: the write is of `x`)
    const write = writeOf(id)
    const isWrite = !!write
    // (a computed key — `const { [x]: v } = o` — is read, not assigned)
    if (par && (par.type === 'ArrayPattern' || par.type === 'ObjectPattern' || (par.type === 'Property' && p.parentOf(par)?.type === 'ObjectPattern' && !(par.computed && par.key === id && par.value !== id)) || par.type === 'AssignmentPattern' && par.left === id)) {
      if (role.type !== 'prop') ctx.error('QX-MACRO-ARGS', id, { name: id.name, expected: phrase('direct assignment: destructuring assignment to state is not supported') })
      return
    }
    if (isWrite) {
      // a state changed where it is shown — `{n++}`, `title={(n += 1)}`: the expression is read
      // again when the state changes, which it does by being read. It ran a million times, and
      // then the page said so (D355). In a handler written there it is what everyone writes.
      if (role.type === 'state' && (write.type === 'UpdateExpression' || write.operator !== '=') && inMarkup(id)) return void ctx.error('QX-MARKUP-WRITE', write, { name: id.name })
      if (role.type === 'state') return writeState(id, b, write)
      if (role.type === 'prop') return ctx.error('QX-PROP-ASSIGN', write, { name: id.name })
      return ctx.error('QX-DERIVED-ASSIGN', write, { name: id.name })
    }
    if (role.type === 'emit') return
    if (role.type === 'load') {
      // (called already, `r.data()`, it stays as written)
      const up = par && parent(par)
      if (par?.type === 'MemberExpression' && par.object === id && !par.computed && ['loading', 'data', 'error'].includes(par.property.name) && !(up?.type === 'CallExpression' && up.callee === par))
        macro({ do: 'loadField', id, member: par })
      return
    }
    macro({ do: 'read', id, b, shorthand: par?.type === 'Property' && par.shorthand && !rekeyed.has(par) && p.parentOf(par)?.type === 'ObjectExpression' ? par : null })
  }

  /**
   * `.tsx` writes: `x.set(fn)` with a function literal is an updater (`x.update(fn)`), and a deep
   * state's written values go through `deep()`, exactly as `x = v` does in `.qx`.
   */
  function explicitWrite(id: Node, b: Binding, par: Node | null) {
    if (par?.type !== 'MemberExpression' || par.object !== id || par.computed) return
    const call = parent(par)
    if (call?.type !== 'CallExpression' || call.callee !== par || call.arguments.length !== 1) return
    const method = par.property.name
    if (method !== 'set' && method !== 'update') return
    const role = b.role as { type: 'state'; deep: boolean }
    const arg = call.arguments[0] as Node
    const updater = method === 'update' || FN.has(unparenNode(arg).type)
    if (method === 'set' && updater) macro({ do: 'updater', id, b, property: par.property })
    if (!role.deep || (!updater && primitiveExpr(arg))) return
    if (isCollection(arg)) ctx.sideEffectImports.add(ENTRY.collections)
    macro({ do: 'deepWrite', id, b, call, arg, updater })
  }

  /**
   * an expression as the body of an arrow the compiler writes: an object literal in parentheses —
   * `derived({ a, b })` was `computed(() => { a, b })`, a block: no value with one property, no
   * program with two
   */
  function body(code: Code, at: number): Code {
    return code.map((c) => c.text).join('').trimStart().startsWith('{') ? [gen('(', at), ...code, gen(')', at)] : code
  }

  function writeState(id: Node, b: Binding, par: Node) {
    const role = b.role as { type: 'state'; deep: boolean }
    if (par.type === 'UpdateExpression') {
      // statement position, or the body of an on: handler (its return value is ignored)
      const holder = p.parentOf(par)
      const holderAttr = holder?.type === 'ArrowFunctionExpression' && holder.body === par ? p.parentOf(p.parentOf(holder)!) : null
      // (or where nothing takes its value: a `for`'s head, an operand of a comma that is not its value, `void`)
      const unused = (e: Node): boolean => {
        const up = p.parentOf(e)
        if (!up) return false
        if (up.type === 'ExpressionStatement' || (up.type === 'UnaryExpression' && up.operator === 'void')) return true
        if (up.type === 'ForStatement') return up.update === e || up.init === e
        if (up.type === 'SequenceExpression') return up.expressions[up.expressions.length - 1] !== e || unused(up)
        return false
      }
      const statement = unused(par) || (holderAttr?.type === 'JSXAttribute' && holderAttr.name.type === 'JSXNamespacedName' && holderAttr.name.namespace.name === 'on')
      macro({ do: 'update', id, b, expr: par, value: statement ? 'none' : par.prefix ? 'new' : 'old', number: onlyNumber(b) })
      return
    }
    const right = par.right as Node
    if (role.deep === false && isCollection(right)) {
      /* shallow: nothing */
    } else if (isCollection(right)) ctx.sideEffectImports.add(ENTRY.collections)
    macro({ do: 'assign', id, b, expr: par, deep: role.deep && !primitiveExpr(right) })
  }

  // ---------------------------------------------------------------- props: preludes, Comp.props
  for (const c of components.values()) {
    const body = c.fn.body as Node
    if (c.prelude.length) {
      const lines = c.prelude.join('\n')
      if (body.type === 'BlockStatement')
        p.replace(body, (pr) => [gen('{\n' + lines + '\n', body.start), ...pr.slice(body.start + 1, body.end, body)])
      // (an arrow that is its expression: a body around it — around whatever that expression becomes)
      else p.wrap(body, (inner) => [gen(`{\n${lines}\nreturn `, body.start), ...inner, gen('\n}', body.end)])
    }
    const after: string[] = []
    if (c.meta.props.length && c.meta.name !== 'default') after.push(`${c.meta.name}.props = ${JSON.stringify(c.meta.props)}`)
    // a pure component (Phase 7) — no state, handlers, effects, loads, context or children, and no
    // reactive reads but its props: island mode never runs it in the browser (a resumable build
    // marks it `qp`; `qatjs check` tells a server route what 'island' would save)
    if (c.meta.name !== 'default') {
      const text = ctx.src.slice(c.fn.start, c.fn.end)
      const impure =
        /\b(state|derived|load|effect|watch|mount|unmount|idle|provide|inject|emit|expose|static|query|params)\s*[(<]|\b(on|bind|class|style|transition):|\bref=|\bchildren\b|\bslots\b/.test(text) ||
        [...ctx.wrapped].some((id) => id.start >= c.fn.start && id.end <= c.fn.end && !/^[A-Z]/.test(id.name))
      if (!impure) {
        ctx.pure.add(c.fn)
        if (ctx.options.resume === 'later') after.push(`${c.meta.name}.qp = 1`)
      }
    }
    // dev (HMR, additions §2): the component behind a hot wrapper that swaps its implementation
    const decl = parent(c.fn)
    const named = c.meta.name !== 'default' && (c.fn.type === 'FunctionDeclaration' || decl?.type === 'VariableDeclarator')
    if (ctx.instrumented && named) {
      const sig = JSON.stringify([c.meta.props, c.meta.emits && [...c.meta.emits.keys()], c.meta.hasExpose])
      // (the line: `__qat.explain()` in the page says where the component is)
      const line = ctx.src.slice(0, c.fn.start).split('\n').length
      after.push(`${c.meta.name} = ${ctx.hot()}.c(${ctx.fileRef}, ${JSON.stringify(c.meta.name)}, ${c.meta.name}, ${JSON.stringify(sig)}, ${line})`)
    }
    if (after.length) {
      const stmt = statementOf(c.fn)
      // a `const` component is reassigned by the hot wrapper: `let` in dev output
      const relet = ctx.instrumented && stmt.type === 'VariableDeclaration' && stmt.kind === 'const'
      if (!p.hasReplacement(stmt))
        p.replace(stmt, (pr) => [...(relet ? [gen('let', stmt.start), ...pr.slice(stmt.start + 5, stmt.end, stmt)] : pr.slice(stmt.start, stmt.end, stmt)), gen('\n' + after.join('\n'), stmt.end)])
    }
  }

  contractForms()
  tCalls()
  eventSignals()
  stripTypes(ctx, p)
  return components

  /** the scanner's `$o$<event>(…)` for `on:<event>[|modifiers](…)`, or null */
  function eventSignal(n: Node) {
    const c = unparenNode(n)
    return c.type === 'CallExpression' && c.callee.type === 'Identifier' && c.callee.name.startsWith('$o$') ? (ctx.scanned.eventSignals?.get(c.callee.start) ?? null) : null
  }

  /**
   * Events as signals (9b B3): `on:scroll|throttle:100(window, () => scrollY > 100)` is
   * `_on$(() => window, 'scroll', () => scrollY > 100, undefined, (h) => debounce(h, 100, 1))` — a
   * signal the listener writes, the listener (`listen`) set in the mount phase and going with the
   * owner. A third argument is another such signal
   * to write (`on:online(window, () => true, on:offline(window, () => false))`).
   */
  function eventSignals() {
    walk(ctx.program, (n) => {
      const sig = n.type === 'CallExpression' ? eventSignal(n) : null
      if (!sig) return
      const args = n.arguments as Node[]
      if (args.length < 2 || args.length > 3 || args.some((x) => x.type === 'SpreadElement'))
        return ctx.error('QX-EVENT-SIGNAL', n, { why: phrase('on:{event}(target, map) takes the target, a function of the event, and optionally another on:…() signal to write', { event: sig.event }) })
      const mods = parseMods(sig.mods, sig.start + 3 + sig.event.length, sig.event, (code, at, a, fixes) => ctx.error(code, at, a, fixes))
      if (!mods) return
      if (mods.plain.length || mods.long !== undefined) return ctx.error('QX-EVENT-SIGNAL', n.callee, { why: phrase('an event as a signal takes |debounce, |throttle or |key: it does not handle the event, it reads it') })
      const ev = (name: string) => ctx.use(ENTRY.events, name)
      const wrap = mods.debounce !== undefined ? `(h) => ${ev('debounce')}(h, ${mods.debounce})` : mods.throttle !== undefined ? `(h) => ${ev('debounce')}(h, ${mods.throttle}, /* throttle */ 1)` : mods.key ? `(h) => (e) => ${keyTest(mods.key)} && h(e)` : null
      // the signal at once, the listener in the mount phase (9c B1): a server render runs no mount,
      // so it never reaches for `window` or `document`; the target is read when the listener is set
      const S = ctx.core('signal')
      const later = ctx.helper('_on$', `const _on$ = (t, n, m, s, w) => ((s ||= ${S}()), ${ctx.core('onMount')}(() => void ${ev('listen')}(t(), n, m, s, w)), s)`)
      p.replace(n, (pr) => [
        gen(`${later}(() => `, n.start),
        ...pr.print(args[0]),
        gen(`, ${JSON.stringify(sig.event)}, `, args[0].end),
        ...pr.print(args[1]),
        ...(args[2] ? [gen(', ', args[2].start), ...pr.print(args[2])] : wrap ? [gen(', undefined', args[1].end)] : []),
        gen(wrap ? `, ${wrap})` : ')', n.end),
      ])
    })
  }

  // ---------------------------------------------------------------- helpers
  function stripTypeArgs(call: Node) {
    if (call.typeArguments) p.replace(call.typeArguments, '')
  }
}

/** the `key` property of a `load(fn, { key })` call written as an object literal */
/** a load's `live: true` property (12 B2), or null */
const liveOption = (o: Node | undefined): Node | null =>
  o?.type === 'ObjectExpression' ? (o.properties.find((x: Node) => x.type === 'Property' && !x.computed && keyName(x) === 'live' && x.value.type === 'Literal' && x.value.value === true) ?? null) : null

const loadKey = (call: Node): Node | null => {
  const o = call.arguments[1] as Node | undefined
  return o?.type === 'ObjectExpression' ? (o.properties.find((x: Node) => x.type === 'Property' && !x.computed && keyName(x) === 'key') ?? null) : null
}

const unparenNode = (e: Node): Node => (e.type === 'ParenthesizedExpression' || e.type === 'TSAsExpression' || e.type === 'TSSatisfiesExpression' ? unparenNode(e.expression) : e)

function keyName(prop: Node): string {
  return prop.key.type === 'Identifier' ? prop.key.name : String(prop.key.value)
}

function rootObject(m: Node): Node {
  let x = m
  while (x.type === 'MemberExpression') x = x.object
  return x
}

const PRIMITIVE_TYPES = new Set(['TSNumberKeyword', 'TSStringKeyword', 'TSBooleanKeyword', 'TSNullKeyword', 'TSUndefinedKeyword', 'TSBigIntKeyword', 'TSSymbolKeyword', 'TSVoidKeyword', 'TSNeverKeyword', 'TSLiteralType', 'TSTemplateLiteralType'])

/** a type that can only hold primitives: `number`, `'a' | 'b'`, `string | null`, … */
export function isPrimitiveType(t: Node): boolean {
  if (t.type === 'TSUnionType') return t.types.every(isPrimitiveType)
  if (t.type === 'TSParenthesizedType') return isPrimitiveType(t.typeAnnotation)
  return PRIMITIVE_TYPES.has(t.type)
}

/** `null` / `undefined`: `state()` of these is deep-capable (D13 revised) */
export function isEmptyLiteral(n: Node): boolean {
  if (n.type === 'TSAsExpression' || n.type === 'TSSatisfiesExpression') return isEmptyLiteral(n.expression)
  return (n.type === 'Literal' && n.value === null && !n.regex) || (n.type === 'Identifier' && n.name === 'undefined')
}

/** primitive literals (and null/undefined): their `state(v)` does not proxy the initial value */
export function isPrimitiveLiteral(n: Node): boolean {
  if (n.type === 'Literal') return !n.regex
  if (n.type === 'TemplateLiteral') return n.expressions.length === 0
  if (n.type === 'UnaryExpression' && (n.operator === '-' || n.operator === '+')) return n.argument.type === 'Literal' && typeof n.argument.value === 'number'
  if (n.type === 'Identifier') return n.name === 'undefined'
  if (n.type === 'TSAsExpression' || n.type === 'TSSatisfiesExpression') return isPrimitiveLiteral(n.expression)
  return false
}

/** an expression whose value is always a primitive (no proxy needed when it is stored) */
function primitiveExpr(n: Node): boolean {
  switch (n.type) {
    case 'Literal':
      return !n.regex
    case 'TemplateLiteral':
    case 'BinaryExpression':
    case 'UnaryExpression':
    case 'UpdateExpression':
      return true
    case 'ParenthesizedExpression':
    case 'TSAsExpression':
    case 'TSSatisfiesExpression':
    case 'TSNonNullExpression':
      return primitiveExpr(n.expression)
    case 'ConditionalExpression':
      return primitiveExpr(n.consequent) && primitiveExpr(n.alternate)
  }
  return false
}

function isCollection(n: Node): boolean {
  if (n.type === 'TSAsExpression' || n.type === 'TSSatisfiesExpression') return isCollection(n.expression)
  return n.type === 'NewExpression' && n.callee.type === 'Identifier' && (n.callee.name === 'Map' || n.callee.name === 'Set')
}

function componentName(fn: Node, par: Node | null): string | null {
  if (fn.id) return fn.id.name
  if (par?.type === 'VariableDeclarator' && par.id.type === 'Identifier') return par.id.name
  if (par?.type === 'ExportDefaultDeclaration') return 'default'
  return null
}

/** does the function (not nested functions) return JSX or null? */
/** a function's children prop: `({ children })`, or `(props)` with `props.children` or `const { children } = props` */
function kidsOf(fn: Node): (e: Node) => boolean {
  const p0 = fn.params?.[0]?.type === 'AssignmentPattern' ? fn.params[0].left : fn.params?.[0]
  const named = (pat: Node) => pat.properties.find((q: Node) => q.type === 'Property' && !q.computed && q.key.name === 'children' && q.value.type === 'Identifier')?.value.name as string | undefined
  let kid = p0?.type === 'ObjectPattern' ? named(p0) : undefined
  const props = p0?.type === 'Identifier' ? p0.name : null
  if (props && !kid && fn.body.type === 'BlockStatement')
    for (const st of fn.body.body as Node[])
      if (st.type === 'VariableDeclaration')
        for (const d of st.declarations as Node[]) if (d.id.type === 'ObjectPattern' && d.init?.type === 'Identifier' && d.init.name === props) kid ??= named(d.id)
  const is = (e: Node): boolean =>
    e.type === 'ParenthesizedExpression' ? is(e.expression) : (e.type === 'Identifier' && !!kid && e.name === kid) || (e.type === 'MemberExpression' && !!props && !e.computed && e.object.type === 'Identifier' && e.object.name === props && e.property.name === 'children')
  return is
}

/** a component's `return children` statements (its result is its children: a provider) */
export function childrenReturns(fn: Node): Node[] {
  const is = kidsOf(fn)
  const out: Node[] = []
  if (fn.body.type !== 'BlockStatement') return []
  walk(fn.body, (n) => {
    if (n !== fn.body && FN.has(n.type)) return false
    if (n.type === 'ReturnStatement' && n.argument && is(n.argument)) out.push(n)
  })
  return out
}

export function returnsJSX(fn: Node): boolean {
  // (a provider: `function TitleProvider({ children }) { provide(…); return children }` — what
  // migrate makes of a React context provider; no JSX of its own, still a component, 14 D)
  const kids = kidsOf(fn)
  const isJSX = (e: Node | null): boolean => {
    if (!e) return false
    switch (e.type) {
      case 'Identifier':
      case 'MemberExpression':
        return kids(e)
      case 'JSXElement':
      case 'JSXFragment':
      // (.tsx: <If>/<For>/<Switch>/<Try> as the result, lowered to blocks)
      case 'QxIf':
      case 'QxFor':
      case 'QxSwitch':
      case 'QxTry':
        return true
      // a function that produces JSX: reactive content, re-run when what it reads changes
      // (`return () => (user ? <Profile /> : <Login />)`; what migrate makes of a React render
      // that returns a computed expression)
      // (no parameters: content, not a component factory — a HOC returns `(props) => …`)
      case 'ArrowFunctionExpression':
      case 'FunctionExpression':
        return e.params.length === 0
      case 'ParenthesizedExpression':
        return isJSX(e.expression)
      case 'SequenceExpression':
        return e.expressions.some(isJSX)
      // .tsx: several roots are an array (`return [<h1 />, <p />]`)
      case 'ArrayExpression':
        return e.elements.some(isJSX)
      case 'ConditionalExpression':
        return isJSX(e.consequent) || isJSX(e.alternate)
      case 'LogicalExpression':
        return isJSX(e.right) || isJSX(e.left)
      case 'Literal':
        return e.value === null
    }
    return false
  }
  if (fn.body.type !== 'BlockStatement') return isJSX(fn.body) && fn.body.type !== 'Literal'
  let found = false
  let any = false
  walk(fn.body, (n) => {
    if (n !== fn.body && FN.has(n.type)) return false
    if (n.type === 'ReturnStatement' && n.argument) {
      if (isJSX(n.argument)) {
        if (n.argument.type !== 'Literal') any = true
        found = true
      }
    }
  })
  return found && any
}

function exportedNames(ctx: Ctx): Map<Binding, string> {
  const m = new Map<Binding, string>()
  for (const s of ctx.program.body as Node[]) {
    if (s.type === 'ExportNamedDeclaration') {
      if (s.declaration) {
        const d = s.declaration
        const ids: Node[] = d.type === 'VariableDeclaration' ? d.declarations.flatMap((x: Node) => patternIds(x.id)) : d.id ? [d.id] : []
        for (const id of ids) {
          const b = ctx.info.decls.get(id)
          if (b) m.set(b, id.name)
        }
      } else if (!s.source)
        for (const sp of s.specifiers) {
          const b = ctx.info.refs.get(sp.local)
          if (b) m.set(b, sp.exported.name ?? sp.exported.value)
        }
    } else if (s.type === 'ExportDefaultDeclaration' && s.declaration.type === 'Identifier') {
      const b = ctx.info.refs.get(s.declaration)
      if (b) m.set(b, 'default')
    }
  }
  return m
}

// ------------------------------------------------------------------ TypeScript erasure

const TS_EXPR = new Set(['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression', 'TSTypeAssertion', 'TSInstantiationExpression'])
const TS_DECL = new Set(['TSInterfaceDeclaration', 'TSTypeAliasDeclaration', 'TSDeclareFunction'])

function stripTypes(ctx: Ctx, p: Printer) {
  // (a file written in TypeScript: not .jsx, not .qx.js)
  const ts = !/\.(jsx|qx\.js)$/.test(ctx.file)
  walk(ctx.program, (n, par) => {
    if (TS_EXPR.has(n.type)) {
      if (!p.hasReplacement(n)) p.replace(n, (pr) => pr.print(n.expression))
      return
    }
    if (TS_DECL.has(n.type) || (n.type === 'VariableDeclaration' && n.declare) || (n.type === 'ClassDeclaration' && n.declare) || (n.type === 'TSModuleDeclaration' && n.declare)) {
      p.replace(par?.type === 'ExportNamedDeclaration' ? par : n, '')
      return false
    }
    if (n.type === 'TSEnumDeclaration') return void ctx.error('QX-TS-UNSUPPORTED', n, { what: '`enum`' })
    if (n.type === 'TSModuleDeclaration') return void ctx.error('QX-TS-UNSUPPORTED', n, { what: '`namespace`' })
    if (n.type === 'TSParameterProperty') return void ctx.error('QX-TS-UNSUPPORTED', n, { what: phrase('a constructor parameter property') })
    if (n.type === 'ImportDeclaration') {
      if (n.importKind === 'type') return void p.replace(n, '')
      // .tsx compile targets (state, If, …) have no runtime export
      const target = (s: Node) => !!ctx.tsx && ctx.tsx.has(ctx.info.decls.get(s.local)!)
      // TypeScript's own rule (without verbatimModuleSyntax): an import never used as a value is a
      // type import, and goes — `import { Props } from './types'` has no runtime export to bind
      const typeOnly = (s: Node) => ts && (ctx.info.decls.get(s.local)?.references.length ?? 1) === 0
      const kept = n.specifiers.filter((s: Node) => s.importKind !== 'type' && !target(s) && !typeOnly(s))
      // (qat's own entries join the auto-imports, in their fixed order before the templates: the same
      // program imports the same way written in .qx — where the compiler adds them — or in .tsx)
      const entry = String(n.source.value)
      if ((entry === '@qatjs/core' || entry.startsWith('@qatjs/core/')) && kept.every((s: Node) => s.type === 'ImportSpecifier')) {
        let m = ctx.imports.get(entry)
        const name = (s: Node) => s.imported.name ?? s.imported.value
        if (kept.every((s: Node) => !m?.has(name(s)) || m.get(name(s)) === s.local.name)) {
          if (!m) ctx.imports.set(entry, (m = new Map()))
          for (const s of kept) m.set(name(s), s.local.name)
          return void p.replace(n, '')
        }
      }
      if (kept.length !== n.specifiers.length) {
        if (!kept.length) return void p.replace(n, '')
        p.replace(n, () => [gen(importText(ctx, n, kept), n.start)])
      }
      return false
    }
    if (n.type === 'ExportNamedDeclaration' && !n.declaration) {
      if (n.exportKind === 'type') return void p.replace(n, '')
      const kept = n.specifiers.filter((s: Node) => s.exportKind !== 'type')
      if (kept.length !== n.specifiers.length)
        p.replace(n, kept.length ? `export { ${kept.map((s: Node) => ctx.src.slice(s.start, s.end)).join(', ')} }${n.source ? ' from ' + ctx.src.slice(n.source.start, n.source.end) : ''}` : '')
      return false
    }
    if (n.type === 'ExportAllDeclaration' && n.exportKind === 'type') return void p.replace(n, '')
    // a `this` parameter (`function f(this: Window, e)`) is a type only: it goes, with its comma
    // (the printer resumes copying at a replaced node's end), so the output needs no stripper (Node 22.12)
    if (n.type === 'Identifier' && n.name === 'this' && par?.params?.[0] === n) {
      if (par.params[1]) n.end = par.params[1].start
      p.replace(n, '')
      return false
    }
    if (n.type === 'Identifier' && (n.typeAnnotation || n.optional) && par && !(par.type === 'MemberExpression' || par.type === 'Property' && par.key === n)) {
      if (!p.hasReplacement(n) && ctx.info.decls.has(n)) p.replace(n, n.name)
      else if (n.typeAnnotation && !p.hasReplacement(n)) p.replace(n.typeAnnotation, '')
      return false
    }
    for (const k of ['typeAnnotation', 'returnType', 'typeParameters', 'typeArguments', 'superTypeArguments']) {
      const t = n[k]
      if (t && typeof t === 'object' && t.type && !p.hasReplacement(t)) p.replace(t, '')
    }
  })
}

function importText(ctx: Ctx, n: Node, kept: Node[]): string {
  const def = kept.find((s) => s.type === 'ImportDefaultSpecifier')
  const ns = kept.find((s) => s.type === 'ImportNamespaceSpecifier')
  const named = kept.filter((s) => s.type === 'ImportSpecifier').map((s) => ctx.src.slice(s.start, s.end).replace(/^type\s+/, ''))
  const parts = [def && def.local.name, ns && ctx.src.slice(ns.start, ns.end), named.length && `{ ${named.join(', ')} }`].filter(Boolean)
  return `import ${parts.join(', ')} from ${ctx.src.slice(n.source.start, n.source.end)}`
}
