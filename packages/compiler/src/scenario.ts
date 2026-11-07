/**
 * QX-SCENARIO-UNTRACKED (Phase 12 B3, D314): a scenario records the writes made to its branch —
 * `s.of(x)`'s views, `s.mutate`'s `apply` — and nothing else. What `s.run(fn)` and a mutate's
 * `apply` call that acts on the world (a request, storage, a cookie, a socket) runs for real, at
 * once, whatever the scenario becomes: a warning at the call (an error with `qatjs check --strict`),
 * followed through the functions of this file they call (their call sets). A mutate's third
 * argument, its `commit`, is where a request belongs: it runs when the scenario is committed.
 */
import type { Ctx } from './context'
import { type Node, childNodes } from './ast'

/** what acts on the world: requests, sockets, storage writes */
const CALLS = /^(fetch|navigator\.sendBeacon|(localStorage|sessionStorage)\.(setItem|removeItem|clear)|indexedDB\.open)$/
const NEWS = /^(XMLHttpRequest|WebSocket|EventSource)$/

const nameOf = (n: Node | null | undefined): string | null =>
  !n ? null : n.type === 'Identifier' ? n.name : n.type === 'MemberExpression' && !n.computed ? ((o) => (o ? `${o}.${n.property.name}` : null))(nameOf(n.object)) : n.type === 'TSNonNullExpression' ? nameOf(n.expression) : null

export function checkScenarios(ctx: Ctx) {
  const body = ctx.program.body as Node[]
  const imp = body.find((x) => x.type === 'ImportDeclaration' && x.source.value === '@qatjs/core/scenario')
  const local = (imp?.specifiers as Node[] | undefined)?.find((x) => x.type === 'ImportSpecifier' && (x.imported.name ?? x.imported.value) === 'scenario')?.local.name
  if (!local) return
  // the scenarios of this file: what `scenario(…)` is given to, by name
  const named = new Set<string>()
  const fns = new Map<string, Node>()
  const visit = (n: Node, f: (n: Node) => void) => {
    f(n)
    for (const c of childNodes(n)) visit(c, f)
  }
  const isScenario = (e: Node | null | undefined) => e?.type === 'CallExpression' && e.callee.type === 'Identifier' && e.callee.name === local
  visit(ctx.program, (n) => {
    if (n.type === 'VariableDeclarator' && n.id.type === 'Identifier') {
      if (isScenario(n.init)) named.add(n.id.name)
      if (n.init && (n.init.type === 'ArrowFunctionExpression' || n.init.type === 'FunctionExpression')) fns.set(n.id.name, n.init)
    }
    if (n.type === 'AssignmentExpression' && n.left.type === 'Identifier' && isScenario(n.right)) named.add(n.left.name)
    if (n.type === 'FunctionDeclaration' && n.id) fns.set(n.id.name, n)
  })
  if (!named.size) return
  /** the call as the message names it: `fetch(…)`, `new WebSocket(…)`, `document.cookie = …` */
  const said = (at: Node) => (at.type === 'AssignmentExpression' ? 'document.cookie = …' : `${at.type === 'NewExpression' ? 'new ' : ''}${ctx.src.slice(at.callee.start, at.callee.end)}(…)`)
  const report = (at: Node, scenario: string) => ctx.ignored(at.start, 'QX-SCENARIO-UNTRACKED') || ctx.error('QX-SCENARIO-UNTRACKED', at, { call: said(at), scenario })
  /** what a function body does to the world, through this file's functions it calls */
  const scan = (fn: Node, scenario: string, seen: Set<Node>) => {
    if (seen.has(fn)) return
    seen.add(fn)
    visit(fn.body ?? fn, (n) => {
      if (n.type === 'CallExpression') {
        const name = nameOf(n.callee)
        if (name && CALLS.test(name.replace(/^(window|globalThis)\./, ''))) report(n, scenario)
        else if (name && fns.has(name)) scan(fns.get(name)!, scenario, seen)
      } else if (n.type === 'NewExpression' && n.callee.type === 'Identifier' && NEWS.test(n.callee.name)) report(n, scenario)
      else if (n.type === 'AssignmentExpression' && nameOf(n.left) === 'document.cookie') report(n, scenario)
    })
  }
  visit(ctx.program, (n) => {
    if (n.type !== 'CallExpression' || n.callee.type !== 'MemberExpression' || n.callee.computed) return
    const s = nameOf(n.callee.object)
    const m = n.callee.property.name
    if (!s || !named.has(s) || (m !== 'run' && m !== 'mutate')) return
    const fn = (n.arguments as Node[])[m === 'run' ? 0 : 1]
    if (fn && (fn.type === 'ArrowFunctionExpression' || fn.type === 'FunctionExpression')) scan(fn, s, new Set())
    else if (fn?.type === 'Identifier' && fns.has(fn.name)) scan(fns.get(fn.name)!, s, new Set())
  })
}
