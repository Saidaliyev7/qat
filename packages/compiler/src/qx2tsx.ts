/**
 * qx2tsx (fix prompt B2): a `.qx` file as an in-memory `.tsx` "shadow" for type checking, editor
 * features and `.d.ts` output. Nothing from it ships to the browser.
 *
 * The shadow is the source copied verbatim, except:
 *   - macros are typed globals (`types/qx-env.d.ts`), so `let x = state(0)` is a `number` and
 *     `x = 'a'` is an ordinary TS error;
 *   - blocks become real statements, so narrowing works:
 *       `{if (u.data)}…{/if}` → `{(() => { if (u.data) { <>…</>; } return __qx_block })()}`;
 *   - identifiers the compiler reads through `u()` are wrapped in `__qx_u()` (typed unwrap, B1);
 *   - a component's returns carry its `expose()` handle and `emits()` events (`__qx_ret`), which
 *     the `JSX` namespace turns into `ref`, `on:x` and `bind:x` prop types (A2, A3, A7);
 *   - `<style>` and `|modifiers` are removed; adjacent roots become an array;
 *   - the event layer's names TSX cannot spell are its `.tsx` names (`on:swipe:left` →
 *     `on:swipe-left`, `on:*` → `on:_`), and an event as a signal (`on:scroll(window, map)`) is
 *     `__qx_on.scroll(window, map)`, typed from the event maps (9b B3).
 * Copied text is mapped 1:1 (Volar code mappings), so diagnostics, completion and navigation land
 * on the `.qx` source.
 */
import { type Node, parse, walk } from './ast'
import { Ctx } from './context'
import type { Diagnostic } from './diagnostics'
import { assignBlockRoles } from './jsx'
import { transformScript } from './macros'
import { Printer } from './printer'
import { type BlockTag, scan } from './scan'
import { analyze } from './scope'

/** Volar's mapping shape */
export interface CodeMapping {
  sourceOffsets: number[]
  generatedOffsets: number[]
  lengths: number[]
  data: { verification: boolean; completion: boolean; semantic: boolean; navigation: boolean; structure: boolean; format: boolean }
}

export interface Shadow {
  code: string
  mappings: CodeMapping[]
  /** the compiler's own diagnostics for the file */
  diagnostics: Diagnostic[]
}

/** path of the environment declarations every shadow references */
// (string paths, not `new URL`: DOM test environments replace the global URL class)
import { QX_ENV } from './platform'
export { QX_ENV }

const FULL = { verification: true, completion: true, semantic: true, navigation: true, structure: true, format: false }

/**
 * text the shadow adds, a range copied from the source, or a mark: the place in the source that the
 * text after it stands for — a diagnostic that begins in added text (`__qx_u(` before a name) is
 * reported there, where it had no place at all when no copied text came right before it
 */
type Part = string | { from: number; to: number } | { mark: number }
interface Edit {
  start: number
  end: number
  parts: Part[]
  /** wrapping edits at the same offset: outer (longer) first */
  order: number
}

export function qx2tsx(source: string, options: { filename?: string; env?: string } = {}): Shadow {
  const file = options.filename ?? 'input.qx'
  const scanned = scan(source, file)
  const parsed = parse(source, scanned, file)
  const edits: Edit[] = []
  const replace = (start: number, end: number, parts: Part[], order = 0) => edits.push({ start, end, parts, order })
  const insert = (at: number, text: string, order: number) => edits.push({ start: at, end: at, parts: [text], order })

  // removed: <style>, |modifiers
  for (const st of scanned.styles) replace(st.start, st.end, [])
  for (const m of scanned.modifiers.values()) replace(m.modsStart, m.modsStart + 1 + m.mods.join('|').length, [])
  for (const [at, name] of scanned.eventNames ?? []) {
    const k = name === 'on:*' ? 3 : name.indexOf(':', 3)
    replace(at + k, at + k + 1, [name === 'on:*' ? '_' : '-'])
  }
  for (const s of scanned.eventSignals?.values() ?? []) replace(s.start, s.end, [`__qx_on.${s.event}`])
  // `static(() => …)` (10b B2): the scanner's `_qstat`, the same length — `static` is a strict-mode reserved word
  for (const m of scanned.code.matchAll(/_qstat/g)) if (source.slice(m.index!, m.index! + 6) === 'static') replace(m.index!, m.index! + 6, ['_qstat'])

  let diagnostics: Diagnostic[] = [...scanned.diagnostics, ...parsed.diagnostics]
  if (!parsed.diagnostics.length) {
    const program = parsed.program
    const info = analyze(program)
    const ctx = new Ctx(source, file, program, info, new Printer(source, program), {}, scanned)
    assignBlockRoles(ctx)
    const components = transformScript(ctx)
    diagnostics = [...diagnostics, ...ctx.diagnostics]
    const parentOf = (n: Node) => ctx.printer.parentOf(n)

    // u(): mirror the compiler's typed unwrap
    for (const id of ctx.wrapped) {
      const par = parentOf(id)
      if (par?.type === 'Property' && par.shorthand) insert(id.start, `${id.name}: __qx_u(`, -id.start)
      // (marked: `{if (routes.pending)}` — a signal not called, always true — is TS2774 at the
      // wrapper, which follows the block's own `if (`: it was reported nowhere)
      else edits.push({ start: id.start, end: id.start, parts: [{ mark: id.start }, '__qx_u('], order: -1e9 })
      insert(id.end, ')', 1e9)
    }

    // a load by another name (`query()`, `pages()`): its loading, data, error typed as values
    for (const call of ctx.loadLike) insert(call.start, '__qx_load(', -1e9), insert(call.end, ')', 1e9)

    // components: returns carry the handle and the events
    for (const c of components.values()) {
      const fn = c.fn
      let emit = 'undefined'
      let hasExpose = false
      walk(fn.body, (n) => {
        if (n !== fn.body && /Function/.test(n.type)) return false
        if (n.type === 'VariableDeclarator' && n.init?.type === 'CallExpression' && n.init.callee.type === 'Identifier' && n.init.callee.name === 'emits' && n.id.type === 'Identifier')
          emit = n.id.name
        if (n.type === 'ExpressionStatement' && n.expression.type === 'CallExpression' && n.expression.callee.type === 'Identifier' && n.expression.callee.name === 'expose' && !hasExpose) {
          hasExpose = true
          insert(n.start, 'const __qx_h = ', -1e9)
        }
      })
      const wrap = (arg: Node) => {
        const len = arg.end - arg.start
        insert(arg.start, '__qx_ret(', -len)
        insert(arg.end, `, ${hasExpose ? '__qx_h' : 'undefined as never'}, ${emit})`, len)
      }
      if (fn.body.type !== 'BlockStatement') wrap(fn.body)
      else
        walk(fn.body, (n) => {
          if (n !== fn.body && /Function/.test(n.type)) return false
          if (n.type === 'ReturnStatement' && n.argument) wrap(n.argument)
        })
    }

    // `let el` + `ref={el}`: the compiler assigns the node to the variable, and TypeScript saw a
    // read of it — "used before being assigned" for `let el: HTMLDivElement`, and `el` narrowed to
    // its initializer in every closure (`let el: HTMLElement | null = null`, then `el?.focus()` in
    // mount: "focus does not exist on never"). Said to TypeScript as what it is, an assignment by
    // the element (D375); a mismatch of the variable's type and the element's is still an error.
    const lets = new Set<string>()
    walk(program, (n) => {
      if (n.type === 'VariableDeclaration' && n.kind !== 'const') for (const d of n.declarations) if (d.id.type === 'Identifier') lets.add(d.id.name)
    })
    walk(program, (n) => {
      if (n.type !== 'JSXAttribute' || n.name.type !== 'JSXIdentifier' || n.name.name !== 'ref' || n.value?.type !== 'JSXExpressionContainer') return
      const id = n.value.expression
      if (id.type !== 'Identifier' || !lets.has(id.name)) return
      insert(id.start, '(__qx_r) => { ', -1e9)
      insert(id.end, ' = __qx_r }', 1e9)
    })

    // (e, el, value) on a field (9b B3): `value` typed exactly from the field's literal `type`
    walk(program, (n) => {
      if (n.type !== 'JSXAttribute' || n.value?.type !== 'JSXExpressionContainer') return
      const name = n.name.type === 'JSXNamespacedName' && n.name.namespace.name === 'on' ? n.name.name.name : n.name.type === 'JSXIdentifier' && /^on(Input|Change)$/.test(n.name.name) ? n.name.name.slice(2).toLowerCase() : null
      if (name !== 'input' && name !== 'change') return
      const fn = n.value.expression
      const v = /Function/.test(fn.type) ? fn.params[2] : null
      if (!v || v.type !== 'Identifier' || v.typeAnnotation) return
      const opening = parentOf(n)
      if (!opening) return
      const tag = opening?.name?.type === 'JSXIdentifier' ? opening.name.name : ''
      const attr = (k: string) => opening.attributes.find((x: Node) => x.type === 'JSXAttribute' && x.name.type === 'JSXIdentifier' && x.name.name === k)
      const type = attr('type')?.value?.type === 'Literal' ? String(attr('type').value.value) : 'text'
      const t = tag === 'textarea' ? 'string' : tag === 'select' ? (attr('multiple') ? 'string[]' : 'string') : tag !== 'input' ? null : type === 'checkbox' || type === 'radio' ? 'boolean' : type === 'number' || type === 'range' ? 'number' : type === 'file' ? 'FileList | null' : 'string'
      if (t) insert(v.end, `: ${t}`, 0)
    })

    // blocks as statements
    const tag = (n: { start: number }) => scanned.blocks.get(n.start) as BlockTag
    // a tag becomes `pre` + its head + `post`: two edits around the head, so the head's own edits
    // (`__qx_u(…)` around an imported signal) still apply
    const around = (t: BlockTag, pre: string, post: string) => (replace(t.start, t.headStart, [pre]), replace(t.headEnd, t.end, [post]))
    // a block that is a component's result sits in a synthetic fragment (scan.ts rootBlock): `<>` over
    // its first two characters, `</>` after the closing tag's text
    const rootEnds = new Set<number>()
    walk(program, (n) => {
      if (n.type === 'JSXFragment' && scanned.rootBlocks?.has(n.start)) {
        replace(n.start, n.start + 2, ['<>'])
        rootEnds.add(n.end)
      }
    })
    const close = (t: BlockTag | undefined, text: string) => t && replace(t.start, t.end, [text + (rootEnds.has(t.end) ? '</>' : '')])
    walk(program, (n) => {
      if (n.type === 'QxIf') {
        n.branches.forEach((b: Node, i: number) => {
          const t = tag(b)
          if (i === 0) around(t, '{(() => { if (', ') { <>')
          else if (b.test) around(t, '</>; } else if (', ') { <>')
          else replace(t.start, t.end, ['</>; } else { <>'])
        })
        close(closingTag(scanned.blocks, n), '</>; } return __qx_block })()}')
      } else if (n.type === 'QxFor') {
        const t = scanned.blocks.get(n.start)!
        around(t, '{(() => { for (', ') { <>')
        close(closingTag(scanned.blocks, n), '</>; } return __qx_block })()}')
      } else if (n.type === 'QxSwitch') {
        const t = scanned.blocks.get(n.start)!
        around(t, '{(() => { switch (', ') {')
        n.cases.forEach((c: Node, i: number) => {
          const ct = tag(c)
          const prev = i ? '</>; break } ' : ''
          if (c.test) around(ct, prev + 'case ', ': { <>')
          else replace(ct.start, ct.end, [prev + 'default: { <>'])
        })
        close(closingTag(scanned.blocks, n), (n.cases.length ? '</>; break } ' : '') + '} return __qx_block })()}')
      } else if (n.type === 'QxTry') {
        const t = scanned.blocks.get(n.start)!
        replace(t.start, t.end, ['{(() => { try { <>'])
        const ct = scanned.blocks.get(n.catchStart)
        if (ct?.kind === 'catch') {
          const [err, retry] = n.params as Node[]
          const parts: Part[] = ['</>; } catch ']
          if (err) parts.push('(', { from: err.start, to: err.end }, ': any) { ')
          else parts.push('{ ')
          if (retry) parts.push('const ', { from: retry.start, to: retry.end }, ' = __qx_retry; ')
          parts.push('<>')
          replace(ct.start, ct.end, parts)
          close(closingTag(scanned.blocks, n), '</>; } return __qx_block })()}')
        } else close(closingTag(scanned.blocks, n), '</>; } catch {} return __qx_block })()}')
      } else if (n.type === 'SequenceExpression' && n.expressions.every((e: Node) => e.type === 'JSXElement' || (e.type === 'JSXFragment' && scanned.rootBlocks?.has(e.start)))) {
        // adjacent roots: an array (the scanner turned one whitespace char between roots into ',')
        insert(n.start, '[', -(n.end - n.start))
        insert(n.end, ']', n.end - n.start)
        for (let k = n.start; k < n.end; k++) if (scanned.code[k] === ',' && source[k] !== ',') replace(k, k + 1, [source[k] === '\n' ? ',\n' : ','])
      }
    })
  }

  // assemble
  const header = `/// <reference path=${JSON.stringify(options.env ?? QX_ENV)} />\n/** @jsxImportSource @qatjs/core */\n`
  let code = header
  const mappings: CodeMapping[] = []
  const copy = (from: number, to: number) => {
    if (to <= from) return
    const last = mappings[mappings.length - 1]
    if (last && last.sourceOffsets[0] + last.lengths[0] === from && last.generatedOffsets[0] + last.lengths[0] === code.length) last.lengths[0] += to - from
    else mappings.push({ sourceOffsets: [from], generatedOffsets: [code.length], lengths: [to - from], data: FULL })
    code += source.slice(from, to)
  }
  edits.sort((a, b) => a.start - b.start || (a.start === a.end && b.start === b.end ? a.order - b.order : a.end - a.start - (b.end - b.start)))
  let at = 0
  for (const e of edits) {
    if (e.start < at) continue // overlapping (malformed input): keep the first
    copy(at, e.start)
    for (const p of e.parts)
      if (typeof p === 'string') code += p
      else if ('mark' in p) mappings.push({ sourceOffsets: [p.mark], generatedOffsets: [code.length], lengths: [0], data: FULL })
      else copy(p.from, p.to)
    at = e.end
  }
  copy(at, source.length)
  return { code, mappings, diagnostics }
}

/** the closing tag of a block node: the block tag that ends at the node's end */
function closingTag(blocks: Map<number, BlockTag>, n: Node): BlockTag | undefined {
  for (const t of blocks.values()) if (t.end === n.end && t.kind.startsWith('/')) return t
}
