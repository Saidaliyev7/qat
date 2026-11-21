/**
 * Compile-time class and token checks (additions §5.1–5.2).
 *
 * - `QX-CLASS-UNKNOWN`: a static class token (`class="a b"`, `class:name`) matched by no rule in
 *   the file's `<style>`, the project's global stylesheets, or Tailwind (when the project uses it).
 *   Needs the project's styles (`CompileOptions.styles`, supplied by `check`).
 * - `QX-CSS-UNUSED`: a `<style>` rule no element of the file can match (by the classes and tag of
 *   its last compound, which is what scoping targets). `:global(…)` and `/* keep *\/` rules are
 *   exempt; a dynamic `class={…}` that is not made of string literals turns the class part off.
 * - `QX-TOKEN-UNKNOWN`: `var(--x)` with `--x` declared nowhere in the file or the project.
 * - `QX-VARIANT-UNSTYLED`: `class:size={value}` whose value has a string-literal union type (a
 *   `state<'s' | 'l'>`, a typed prop or variable) with a member that no `.size-<member>` rule styles.
 */
import { type Node, walk } from './ast'
import type { Ctx } from './context'
import { type Diagnostic, diag } from './diagnostics'

export interface ProjectStyles {
  /** class names defined by the project's global stylesheets */
  classes: Set<string>
  /** custom properties declared by them */
  vars: Set<string>
  /** Tailwind (when detected): is this a utility class? */
  tailwind?: (name: string) => boolean
  /**
   * a module no page loads (an entry's imports do not reach it — a copy nothing imports yet): the
   * classes of the stylesheets it imports itself, which it brings once something imports it (11b)
   */
  own?: (file: string) => Set<string> | undefined
}

export interface CssRule {
  selectors: string[]
  /** offset of the rule's prelude in the CSS */
  start: number
  end: number
  global: boolean
  keep: boolean
}

export interface CssIndex {
  classes: Set<string>
  vars: Set<string>
  /** `var(--x)` uses: name and offset */
  uses: [string, number][]
  /** top-level (and at-rule-nested) style rules, not CSS-nesting children */
  rules: CssRule[]
}

const CLASS_RE = /\.(-?[_a-zA-Z][\w-]*)/g

/** index a stylesheet: classes, declared custom properties, var() uses, rules */
export function indexCSS(css: string): CssIndex {
  const ix: CssIndex = { classes: new Set(), vars: new Set(), uses: [], rules: [] }
  // (comments and what strings hold are blanked: a brace in `content: "}{"` opened a rule with no selector, D344)
  const clean = css.replace(/\/\*[^]*?\*\//g, (m) => ' '.repeat(m.length)).replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, (m) => m[0] + ' '.repeat(m.length - 2) + m[0])
  for (const m of clean.matchAll(/(^|[;{\s])(--[\w-]+)\s*:/g)) ix.vars.add(m[2])
  for (const m of clean.matchAll(/var\(\s*(--[\w-]+)/g)) ix.uses.push([m[1], m.index! + m[0].indexOf('--')])
  const visit = (from: number, to: number, nested: boolean) => {
    let i = from
    while (i < to) {
      const open = clean.indexOf('{', i)
      if (open < 0 || open >= to) return
      const semi = clean.lastIndexOf(';', open)
      const close = clean.lastIndexOf('}', open)
      const start = Math.max(semi, close, i - 1) + 1
      const prelude = clean.slice(start, open).trim()
      const end = matchBrace(clean, open)
      if (/^@(media|supports|container|layer|document|starting-style)\b/i.test(prelude)) visit(open + 1, end, nested)
      else if (!prelude.startsWith('@')) {
        for (const m of prelude.matchAll(CLASS_RE)) ix.classes.add(m[1])
        if (!nested)
          ix.rules.push({
            selectors: splitList(prelude),
            start: start + (clean.slice(start, open).length - clean.slice(start, open).trimStart().length),
            end,
            global: prelude.includes(':global('),
            keep: /\/\*\s*keep\s*\*\/\s*$/.test(css.slice(Math.max(0, start - 40), start + (clean.slice(start, open).length - clean.slice(start, open).trimStart().length))),
          })
        // nested rules (CSS nesting) define classes too, but are not checked for use
        visit(open + 1, end, true)
      }
      i = end + 1
    }
  }
  visit(0, clean.length, false)
  return ix
}

function matchBrace(s: string, open: number): number {
  let d = 0
  for (let i = open; i < s.length; i++) {
    if (s[i] === '{') d++
    else if (s[i] === '}' && --d === 0) return i
  }
  return s.length
}

function splitList(s: string): string[] {
  const out: string[] = []
  let depth = 0
  let last = 0
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '(' || s[i] === '[') depth++
    else if (s[i] === ')' || s[i] === ']') depth--
    else if (s[i] === ',' && !depth) out.push(s.slice(last, i).trim()), (last = i + 1)
  }
  out.push(s.slice(last).trim())
  return out.filter(Boolean)
}

/** the last compound of a complex selector (what scoping targets) */
function lastCompound(sel: string): string {
  let depth = 0
  let start = 0
  for (let i = 0; i < sel.length; i++) {
    const c = sel[i]
    if (c === '(' || c === '[') depth++
    else if (c === ')' || c === ']') depth--
    else if (!depth && (c === ' ' || c === '>' || c === '+' || c === '~')) start = i + 1
  }
  return sel.slice(start).replace(/:(?:not|is|where|has)\([^)]*\)/g, '').replace(/::?[\w-]+(\([^)]*\))?/g, '')
}

/** edit distance, for the nearest-name fix-it */
function distance(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]
    d[0] = i
    for (let j = 1; j <= b.length; j++) {
      const t = d[j]
      d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1))
      prev = t
    }
  }
  return d[b.length]
}

/** string-literal members of a type node: `'s' | 'l'` → ['s', 'l']; null for anything else */
function literalUnion(t: Node | null | undefined): { names: string[]; bool: boolean } | null {
  if (!t) return null
  const parts = t.type === 'TSUnionType' ? t.types : [t]
  const names: string[] = []
  let bool = false
  for (const p of parts) {
    if (p.type === 'TSLiteralType' && typeof p.literal.value === 'string') names.push(p.literal.value)
    else if (p.type === 'TSLiteralType' && p.literal.value === true) bool = true
    else if (p.type === 'TSBooleanKeyword') bool = true
    else if (p.type !== 'TSNullKeyword' && p.type !== 'TSUndefinedKeyword' && !(p.type === 'TSLiteralType' && p.literal.value === false)) return null
  }
  return names.length ? { names, bool } : null
}

/** `at(offset, length)`: where in the source a CSS offset is reported (the <style> content, or the .tsx import) */
export function checkStyles(ctx: Ctx, local: CssIndex | null, at: (offset: number, length: number) => { start: number; end: number }, project: ProjectStyles | undefined) {
  const mine = project?.own?.(ctx.file)
  const known = (c: string) => local?.classes.has(c) || project?.classes.has(c) || project?.tailwind?.(c) || mine?.has(c) || false
  const statics: [string, number][] = [] // class tokens with their source offset
  const directives: [string, Node | null, Node][] = [] // class:name, its expression, the attribute
  const tags = new Set<string>()
  let dynamic = false // some class={…} could be anything
  const literals = new Set<string>()

  walk(ctx.program, (n) => {
    if (n.type !== 'JSXOpeningElement') return
    if (n.name.type === 'JSXIdentifier' && /^[a-z]/.test(n.name.name)) tags.add(n.name.name.toLowerCase())
    const isElement = n.name.type === 'JSXIdentifier' && /^[a-z]/.test(n.name.name) && !n.name.name.includes('-')
    for (const a of n.attributes as Node[]) {
      if (a.type !== 'JSXAttribute') continue
      const v = a.value
      if (a.name.type === 'JSXIdentifier' && a.name.name === 'class') {
        if (v?.type === 'Literal') {
          if (!isElement) continue
          const raw = String(v.value)
          for (const m of raw.matchAll(/\S+/g)) statics.push([m[0], v.start + 1 + m.index!])
        } else if (v?.type === 'JSXExpressionContainer') {
          // the class strings the expression can produce; anything not made of literals is unknown
          const values = classValues(v.expression)
          if (values) values.forEach((c) => literals.add(c))
          else dynamic = true
        }
      } else if (a.name.type === 'JSXNamespacedName' && a.name.namespace.name === 'class' && isElement)
        directives.push([a.name.name.name, v?.type === 'JSXExpressionContainer' ? v.expression : null, a])
    }
  })

  // QX-CLASS-UNKNOWN: only with the project's styles (otherwise globals are unknown)
  if (project) {
    const all = [...(local?.classes ?? []), ...project.classes]
    const report = (name: string, start: number) => {
      if (known(name)) return
      const near = all.filter((c) => distance(c, name) <= Math.max(1, Math.floor(name.length / 4))).sort((x, y) => distance(x, name) - distance(y, name))[0]
      ctx.error('QX-CLASS-UNKNOWN', { start, end: start + name.length }, { name }, near ? [{ message: `use ${near}`, edits: [{ start, end: start + name.length, text: near }] }] : [])
    }
    for (const [name, at] of statics) report(name, at)
    for (const [name, expr, a] of directives) {
      // a variant directive is styled by name-* rules; a boolean one by the bare class
      const styled = known(name) || all.some((c) => c.startsWith(name + '-')) || !!project.tailwind?.(name)
      if (!styled && !(expr && literalOf(expr) !== null)) report(name, a.name.name.start)
    }
  }

  // QX-VARIANT-UNSTYLED
  for (const [name, expr, a] of directives) {
    const lit = expr ? literalOf(expr) : null
    const union = lit !== null ? { names: [lit], bool: false } : expr ? literalUnion(typeOfExpr(ctx, expr)) : null
    if (!union) continue
    const missing = union.names.filter((m) => !known(`${name}-${m}`))
    if (union.bool && !known(name)) missing.push('(true)')
    if (missing.length) ctx.error('QX-VARIANT-UNSTYLED', a, { name, missing: missing.map((m) => (m === '(true)' ? '.' + name : `.${name}-${m}`)).join(', ') })
  }

  // QX-CSS-UNUSED: rules of this file's <style> no element here can match
  if (local) {
    const classes = new Set([...statics.map(([c]) => c), ...literals])
    const variants = directives.map(([n]) => n)
    for (const r of local.rules) {
      if (r.global || r.keep) continue
      const usable = r.selectors.some((sel) => {
        const last = lastCompound(sel)
        const tag = /^[a-zA-Z][\w-]*/.exec(last)?.[0]?.toLowerCase()
        if (tag && !tags.has(tag)) return false
        if (dynamic) return true
        return [...last.matchAll(CLASS_RE)].every(([, c]) => classes.has(c) || variants.some((v) => c === v || c.startsWith(v + '-')))
      })
      if (!usable) ctx.error('QX-CSS-UNUSED', at(r.start, r.selectors.join(', ').length), { selector: r.selectors.join(', ') })
    }
  }

  // QX-TOKEN-UNKNOWN: only with the project's styles
  if (project && local)
    for (const [name, off] of local.uses) if (!local.vars.has(name) && !project.vars.has(name)) ctx.error('QX-TOKEN-UNKNOWN', at(off, name.length), { name })
}

/** the class tokens an expression can evaluate to (`c ? 'a' : 'b'`, `on && 'x'`), or null if unknown */
function classValues(e: Node): string[] | null {
  switch (e.type) {
    case 'Literal':
      return typeof e.value === 'string' ? e.value.split(/\s+/).filter(Boolean) : e.value == null || e.value === false ? [] : null
    case 'TemplateLiteral':
      return e.expressions.length ? null : e.quasis[0].value.cooked.split(/\s+/).filter(Boolean)
    case 'ParenthesizedExpression':
      return classValues(e.expression)
    case 'ConditionalExpression': {
      const a = classValues(e.consequent)
      const b = classValues(e.alternate)
      return a && b ? [...a, ...b] : null
    }
    case 'LogicalExpression': {
      const r = classValues(e.right)
      if (e.operator === '&&') return r
      const l = classValues(e.left)
      return l && r ? [...l, ...r] : null
    }
  }
  return null
}

const literalOf = (e: Node): string | null => (e.type === 'Literal' && typeof e.value === 'string' ? e.value : null)

/** the declared type of an identifier: a `state<T>` type argument, a variable or prop annotation */
function typeOfExpr(ctx: Ctx, e: Node): Node | null {
  if (e.type !== 'Identifier') return null
  const b = ctx.binding(e)
  if (!b) return null
  const init = b.init
  if (init?.type === 'CallExpression' && init.typeArguments?.params?.length === 1) return init.typeArguments.params[0]
  if (b.id.typeAnnotation) return b.id.typeAnnotation.typeAnnotation
  // a destructured prop: look the key up in the props parameter's type literal
  for (let x: Node | null = b.id; x; x = ctx.printer.parentOf(x)) {
    if (x.type === 'ObjectPattern' && x.typeAnnotation?.typeAnnotation?.type === 'TSTypeLiteral') {
      const member = x.typeAnnotation.typeAnnotation.members.find((m: Node) => m.type === 'TSPropertySignature' && (m.key.name ?? m.key.value) === b.name)
      return member?.typeAnnotation?.typeAnnotation ?? null
    }
  }
  return null
}

/**
 * QX-UI-FOCUS-REMOVED (9b B2): a rule of a stylesheet takes the focus outline away (`outline:
 * none | 0 | transparent`, `outline-style: none`, `outline-width: 0`) and nothing puts a ring back —
 * neither the rule itself (`box-shadow`, a new `outline`) nor another rule of the sheet for that
 * selector on `:focus`, `:focus-visible` or `:focus-within`, nor one for an ancestor in its selector
 * on `:focus-within` (`.editor:focus-within` rings `.editor textarea`); a ring on its `::before` or
 * `::after` counts. A `:hover`/`:active`-only
 * selector removes nothing. A ring drawn where the selector cannot show it (an input whose control
 * rings on `:focus-within`) says so: `/* qat-ignore QX-UI-FOCUS-REMOVED — why *\/` in the rule.
 */
export function focusRingRemoved(css: string, file: string): Diagnostic[] {
  const rules: { selector: string; body: string; start: number }[] = []
  const text = css.replace(/\/\*(?!\s*qat-ignore)[\s\S]*?\*\//g, (c) => ' '.repeat(c.length))
  for (const m of text.matchAll(/([^{}@;]+)\{([^{}]*)\}/g)) rules.push({ selector: m[1].trim(), body: m[2], start: m.index! + m[1].length - m[1].trimStart().length })
  const removes = (b: string) => /(^|;)\s*outline\s*:\s*(none|0|transparent)\b/.test(b) || /(^|;)\s*outline-style\s*:\s*none\b/.test(b) || /(^|;)\s*outline-width\s*:\s*0\b/.test(b)
  const rings = (b: string) => /(^|;)\s*box-shadow\s*:(?!\s*none)/.test(b) || /(^|;)\s*outline\s*:\s*(?!none|0\b|transparent)\S/.test(b)
  // (a ring on the element's ::before or ::after is its ring: a link stretched over a card)
  const base = (s: string) => s.replace(/:(focus-visible|focus-within|focus)\b|::?(before|after)\b/g, '').trim()
  // (a selector that applies only while hovered or pressed leaves the keyboard's ring alone)
  const pointerOnly = (s: string) => /:(hover|active)\b/.test(s) && !/:focus/.test(s)
  // the ring for `p`: a rule for p itself on :focus…, or for an ancestor in p's selector on :focus-within
  const ancestor = (s: string, p: string) => /:focus-within\b/.test(s) && p.startsWith(base(s)) && /^\s*[\s>]/.test(p.slice(base(s).length))
  const ringFor = (p: string) => rules.some((o) => rings(o.body) && /:focus/.test(o.selector) && o.selector.split(',').some((s) => base(s) === p || ancestor(s, p)))
  const out: Diagnostic[] = []
  for (const r of rules) {
    if (!removes(r.body) || rings(r.body) || /qat-ignore\s+QX-UI-FOCUS-REMOVED/.test(r.body)) continue
    const ringed = r.selector.split(',').filter((s) => !pointerOnly(s)).map(base).every(ringFor)
    if (!ringed) out.push(diag('QX-UI-FOCUS-REMOVED', css, file, r.start, r.start + r.selector.length, { selector: r.selector }))
  }
  return out
}

/**
 * QX-TOKEN-UNKNOWN over a stylesheet (9b B4): a `var(--name)` with no fallback whose custom property
 * no stylesheet of the project declares (`declared`: the global sheets' and every project sheet's
 * `--name:`). A theme's own CSS passes with none.
 */
export function tokensUnknown(css: string, file: string, declared: Set<string>): Diagnostic[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, (c) => ' '.repeat(c.length))
  const own = new Set([...text.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]))
  const out: Diagnostic[] = []
  for (const m of text.matchAll(/var\(\s*(--[\w-]+)\s*([,)])/g))
    if (m[2] === ')' && !own.has(m[1]) && !declared.has(m[1])) {
      const at = m.index! + m[0].indexOf(m[1])
      out.push(diag('QX-TOKEN-UNKNOWN', css, file, at, at + m[1].length, { name: m[1] }))
    }
  return out
}

/** the custom properties a stylesheet declares (`--name:`) */
export const declaredTokens = (css: string) => new Set([...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]))
